import { z } from "zod";
import type { ColumnSchema, TableSchema } from "@/types/studio";
import { hashValue } from "@/lib/crypto/hash-engine";
import { isPlainObject, slugify } from "@/lib/utils";

export type MutationMode = "create" | "replace" | "patch";

export interface FieldIssue {
  field: string;
  code: string;
  message: string;
}

export interface PrepareResult {
  values: Record<string, unknown>;
  issues: FieldIssue[];
  transformed: string[];
  hashed: string[];
  provided: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;

function issue(field: string, code: string, message: string): FieldIssue {
  return { field, code, message };
}

function isAutoFilled(column: ColumnSchema): boolean {
  return column.transform === "uuid" || column.transform === "now";
}

function requiredFor(column: ColumnSchema, mode: MutationMode): boolean {
  if (column.primaryKey && column.autoIncrement) return false;
  if (isAutoFilled(column)) return false;
  if (mode === "patch") return false;
  if (mode === "create") {
    if (column.primaryKey) return true;
    if (column.default !== null) return false;
    return column.notNull || Boolean(column.validation.required);
  }
  return column.notNull || Boolean(column.validation.required);
}

function applyTransform(value: unknown, column: ColumnSchema, mode: MutationMode): unknown {
  const transform = column.transform;
  if (transform === "now") {
    if (mode === "patch") return value;
    return new Date().toISOString();
  }
  if (transform === "uuid") {
    if (mode === "create") return crypto.randomUUID();
    if (value === undefined || value === null || value === "") return crypto.randomUUID();
    return value;
  }
  if (value === null || value === undefined) return value;
  if (typeof value !== "string") return value;
  switch (transform) {
    case "trim":
      return value.trim();
    case "lowercase":
      return value.toLowerCase();
    case "uppercase":
      return value.toUpperCase();
    case "slugify":
      return slugify(value);
    default:
      return value;
  }
}

function stringSchema(column: ColumnSchema): z.ZodType<string> {
  let schema = z.string();
  const v = column.validation;
  if (typeof v.minLength === "number") {
    schema = schema.min(v.minLength, `${column.name} must be at least ${v.minLength} characters`);
  }
  if (typeof v.maxLength === "number") {
    schema = schema.max(v.maxLength, `${column.name} must be at most ${v.maxLength} characters`);
  }
  if (v.email) schema = schema.regex(EMAIL_RE, `${column.name} must be a valid email address`);
  if (v.url) schema = schema.regex(URL_RE, `${column.name} must be a valid URL`);
  if (v.regex) {
    try {
      schema = schema.regex(new RegExp(v.regex), `${column.name} does not match the required pattern`);
    } catch {
      /* Invalid user-authored regex is skipped rather than crashing the pipeline. */
    }
  }
  if (v.enumValues && v.enumValues.length > 0) {
    schema = schema.refine(
      (entry) => v.enumValues?.includes(entry) ?? true,
      `${column.name} must be one of: ${v.enumValues.join(", ")}`,
    );
  }
  return schema;
}

function validateScalar(column: ColumnSchema, value: unknown): FieldIssue | null {
  const v = column.validation;
  if (value === null || value === undefined) return null;

  if (typeof v.min === "number" || typeof v.max === "number") {
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric)) return issue(column.name, "type", `${column.name} must be a number`);
    if (typeof v.min === "number" && numeric < v.min) {
      return issue(column.name, "minimum", `${column.name} must be at least ${v.min}`);
    }
    if (typeof v.max === "number" && numeric > v.max) {
      return issue(column.name, "maximum", `${column.name} must be at most ${v.max}`);
    }
  }
  return null;
}

function coerceAndCheck(column: ColumnSchema, value: unknown): { value: unknown; issue?: FieldIssue } {
  if (value === null || value === undefined) return { value };

  if (column.type === "INTEGER" || column.type === "REAL") {
    if (typeof value === "boolean") return { value: value ? 1 : 0 };
    if (typeof value === "number" && Number.isFinite(value)) {
      return { value: column.type === "INTEGER" ? Math.trunc(value) : value };
    }
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
      const numeric = Number(value);
      return { value: column.type === "INTEGER" ? Math.trunc(numeric) : numeric };
    }
    return {
      value,
      issue: issue(column.name, "type", `${column.name} must be a ${column.type === "INTEGER" ? "whole number" : "number"}`),
    };
  }

  if (column.type === "BOOLEAN") {
    if (typeof value === "boolean") return { value: value ? 1 : 0 };
    if (value === 0 || value === 1) return { value };
    if (value === "0" || value === "false") return { value: 0 };
    if (value === "1" || value === "true") return { value: 1 };
    return { value, issue: issue(column.name, "type", `${column.name} must be a boolean`) };
  }

  if (column.type === "JSON") {
    if (typeof value === "string") {
      try {
        JSON.parse(value);
        return { value };
      } catch {
        return { value, issue: issue(column.name, "json", `${column.name} must be valid JSON`) };
      }
    }
    if (isPlainObject(value) || Array.isArray(value)) return { value: JSON.stringify(value) };
    return { value, issue: issue(column.name, "json", `${column.name} must be valid JSON`) };
  }

  if (column.type === "TEXT" || column.type === "DATETIME") {
    if (typeof value === "string") return { value };
    if (typeof value === "number" || typeof value === "boolean") return { value: String(value) };
    return { value, issue: issue(column.name, "type", `${column.name} must be text`) };
  }

  return { value };
}

export async function prepareRecord(
  table: TableSchema,
  payload: unknown,
  mode: MutationMode,
  existing?: Record<string, unknown>,
): Promise<PrepareResult> {
  const values: Record<string, unknown> = {};
  const issues: FieldIssue[] = [];
  const transformed: string[] = [];
  const hashed: string[] = [];
  const provided: string[] = [];

  if (!isPlainObject(payload)) {
    return {
      values,
      issues: [issue("body", "object", "Request body must be a JSON object")],
      transformed,
      hashed,
      provided,
    };
  }

  for (const column of table.columns) {
    if (column.primaryKey && column.autoIncrement) continue;
    if (column.primaryKey && mode !== "create") continue;
    const hasKey = Object.prototype.hasOwnProperty.call(payload, column.name);
    const isPatch = mode === "patch";
    if (isPatch && !hasKey) continue;
    if (hasKey) provided.push(column.name);

    let raw = hasKey ? payload[column.name] : undefined;
    const required = requiredFor(column, mode);

    if (column.transform !== "none") {
      const next = applyTransform(raw, column, mode);
      if (next !== raw) transformed.push(column.name);
      raw = next;
    }

    if (raw === undefined && mode === "create") {
      if (required) issues.push(issue(column.name, "required", `${column.name} is required`));
      continue;
    }
    if (raw === undefined && mode === "replace") {
      if (required) {
        issues.push(issue(column.name, "required", `${column.name} is required for a full replacement`));
        continue;
      }
      raw = null;
    }

    if (raw === null || raw === "") {
      if (required) {
        issues.push(issue(column.name, "required", `${column.name} is required`));
        continue;
      }
      if (column.type === "TEXT" && raw === "" && !column.notNull) {
        values[column.name] = "";
        continue;
      }
      if (raw === null) {
        values[column.name] = null;
        continue;
      }
    }

    const checked = coerceAndCheck(column, raw);
    if (checked.issue) {
      issues.push(checked.issue);
      continue;
    }
    let value = checked.value;

    const numericIssue = validateScalar(column, value);
    if (numericIssue) {
      issues.push(numericIssue);
      continue;
    }

    if ((column.type === "TEXT" || column.type === "DATETIME") && typeof value === "string") {
      const parsed = stringSchema(column).safeParse(value);
      if (!parsed.success) {
        const first = parsed.error.issues[0];
        issues.push(issue(column.name, "invalid", first?.message ?? `${column.name} is invalid`));
        continue;
      }
    }

    if (column.validation.required && (value === null || value === undefined || value === "")) {
      issues.push(issue(column.name, "required", `${column.name} is required`));
      continue;
    }

    if (column.hash !== "none" && value !== null && value !== undefined && value !== "") {
      try {
        value = await hashValue(column.hash, String(value));
        hashed.push(column.name);
      } catch {
        issues.push(issue(column.name, "hash_failed", `${column.name} could not be hashed`));
        continue;
      }
    }

    values[column.name] = value;
  }

  if (mode === "patch" && provided.length === 0) {
    issues.push(issue("body", "empty", "PATCH requires at least one field from the resource schema"));
  }

  if (existing) {
    for (const value of Object.values(values)) {
      if (value === undefined) issues.push(issue("body", "undefined", "Undefined values are not supported"));
    }
  }

  return { values, issues, transformed, hashed, provided };
}

export function defaultOwnerColumn(tableName: string): string | null {
  if (tableName === "users") return "id";
  if (tableName === "courses") return "owner_id";
  if (tableName === "orders") return "buyer_id";
  return null;
}
