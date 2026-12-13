import type {
  AssertionResult,
  ScenarioAssertion,
  ScenarioExtraction,
} from "@/types/studio";

/**
 * Pure helpers behind scenario runs: `{{var}}` templating, dot-path lookup,
 * declarative assertions, and value extraction. Kept store-free so the Node
 * engine suite exercises exactly the code the UI runner uses.
 */

export interface AssertionContext {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

const TEMPLATE_PATTERN = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

/** Replaces `{{name}}` placeholders; unknown names render as empty strings. */
export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(TEMPLATE_PATTERN, (_match, name: string) => vars[name] ?? "");
}

/** Unique variable names referenced by a template, in first-seen order. */
export function templateVars(template: string): string[] {
  const seen = new Set<string>();
  for (const match of template.matchAll(TEMPLATE_PATTERN)) {
    if (match[1]) seen.add(match[1]);
  }
  return [...seen];
}

/**
 * Resolves a dot-path (`data.0.id`) against an unknown value. Numeric
 * segments index arrays; any missing hop yields `undefined` (never throws).
 */
export function getPathValue(source: unknown, path: string): unknown {
  if (!path) return source;
  let current: unknown = source;
  for (const segment of path.split(".")) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) return undefined;
      current = current[Number(segment)];
    } else if (typeof current === "object") {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function stringifyValue(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function headerValue(headers: Record<string, string>, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

const OP_TEXT: Record<ScenarioAssertion["op"], string> = {
  eq: "=",
  neq: "!=",
  exists: "exists",
  contains: "contains",
  gt: ">",
  lt: "<",
};

/** Evaluates one declarative assertion against a captured response. */
export function evaluateAssertion(assertion: ScenarioAssertion, ctx: AssertionContext): AssertionResult {
  const label =
    assertion.type === "status"
      ? "status"
      : assertion.type === "header"
        ? `header ${assertion.path}`
        : assertion.path;
  const actualRaw =
    assertion.type === "status"
      ? ctx.status
      : assertion.type === "header"
        ? headerValue(ctx.headers, assertion.path)
        : getPathValue(ctx.body, assertion.path);
  const actual = stringifyValue(actualRaw);
  const present = actualRaw !== undefined;

  let passed = false;
  switch (assertion.op) {
    case "exists":
      passed = present;
      break;
    case "eq":
      passed = present && actual === assertion.expected;
      break;
    case "neq":
      passed = present && actual !== assertion.expected;
      break;
    case "contains":
      passed = present && actual.includes(assertion.expected);
      break;
    case "gt": {
      const a = Number(actualRaw);
      const e = Number(assertion.expected);
      passed = present && Number.isFinite(a) && Number.isFinite(e) && a > e;
      break;
    }
    case "lt": {
      const a = Number(actualRaw);
      const e = Number(assertion.expected);
      passed = present && Number.isFinite(a) && Number.isFinite(e) && a < e;
      break;
    }
  }

  const opText = OP_TEXT[assertion.op];
  const message = passed
    ? assertion.op === "exists"
      ? `${label} exists`
      : `${label} ${opText} ${assertion.expected} — ok`
    : assertion.op === "exists"
      ? `${label} missing (got ${actual})`
      : `${label} ${opText} ${assertion.expected} (got ${actual})`;
  return { assertionId: assertion.id, passed, message, actual };
}

/** Pulls one value out of a response for later steps; undefined when absent. */
export function extractValue(extraction: ScenarioExtraction, ctx: AssertionContext): string | undefined {
  const raw =
    extraction.source === "header"
      ? headerValue(ctx.headers, extraction.path)
      : getPathValue(ctx.body, extraction.path);
  if (raw === undefined) return undefined;
  return stringifyValue(raw);
}
