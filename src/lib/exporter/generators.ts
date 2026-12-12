import type {
  Actor,
  ApiRoute,
  ColumnSchema,
  ExportBundle,
  PolicyMap,
  TableSchema,
} from "@/types/studio";
import { buildDatabaseDDL, primaryKeyOf, sqlTypeFor } from "@/lib/db/schema-compiler";
import { isBypassActor, policyKey } from "@/lib/engine/rbac-evaluator";
import { samplePayload } from "@/lib/engine/sample-payload";
import { quoteIdent } from "@/lib/utils";

export interface GeneratorInput {
  tables: TableSchema[];
  routes: ApiRoute[];
  policies: PolicyMap;
  activeActor: Actor | null;
  token: string | null;
  baseUrl?: string;
  sampleRoute?: ApiRoute | null;
}

function baseUrl(input: GeneratorInput): string {
  if (input.baseUrl) return input.baseUrl.replace(/\/$/, "");
  if (typeof window !== "undefined") return window.location.origin;
  return "http://localhost:3000";
}

function sampleRouteFor(input: GeneratorInput): ApiRoute | null {
  if (input.sampleRoute) return input.sampleRoute;
  return (
    input.routes.find((route) => route.method === "PATCH" && route.path.includes("courses")) ??
    input.routes.find((route) => route.method === "PATCH") ??
    input.routes.find((route) => route.method === "POST") ??
    input.routes[0] ??
    null
  );
}

function concretePath(route: ApiRoute): string {
  return route.path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, "1");
}

function routeQuery(route: ApiRoute): string {
  if (route.kind === "list") return "?page=1&limit=20&sort=-id&include=";
  if (route.kind === "nested-list") return "?page=1&limit=20";
  return "";
}

function bodyForRoute(input: GeneratorInput, route: ApiRoute): Record<string, unknown> | null {
  const table = input.tables.find((candidate) => candidate.name === route.table);
  if (!table) return null;
  if (route.kind === "create") return samplePayload(table, "create");
  if (route.kind === "replace") return samplePayload(table, "replace");
  if (route.kind === "patch") return samplePayload(table, "patch");
  return null;
}

function curlSnippet(input: GeneratorInput): string {
  const route = sampleRouteFor(input);
  if (!route) return "# No routes configured yet.";
  const body = bodyForRoute(input, route);
  const token = input.token ?? "<BEARER_TOKEN>";
  const bypass = isBypassActor(input.activeActor);
  const lines = [
    ...(bypass ? ["# Full Access (bypass) actor: no Authorization header required."] : []),
    `curl -X ${route.method} '${baseUrl(input)}/mock-api${concretePath(route)}${routeQuery(route)}'`,
    ...(bypass ? [] : [`  -H 'Authorization: Bearer ${token}'`]),
    `  -H 'Content-Type: application/json'`,
  ];
  if (body) lines.push(`  -d '${JSON.stringify(body)}'`);
  return `${lines.join(" \\\n")}\n`;
}

function fetchSnippet(input: GeneratorInput): string {
  const route = sampleRouteFor(input);
  if (!route) return "// No routes configured yet.";
  const body = bodyForRoute(input, route);
  const token = input.token ?? "<BEARER_TOKEN>";
  const bypass = isBypassActor(input.activeActor);
  const table = input.tables.find((candidate) => candidate.name === route.table);
  return `${
    bypass
      ? "// Full Access (bypass) actor: no Authorization header required."
      : `const token = ${JSON.stringify(token)};`
  }

const response = await fetch(
  \`${baseUrl(input)}/mock-api${concretePath(route)}${routeQuery(route)}\`,
  {
    method: ${JSON.stringify(route.method)},
    headers: {${
      bypass
        ? ""
        : `
      Authorization: \`Bearer \${token}\`,`
    }
      "Content-Type": "application/json",
    },${
      body
        ? `
    body: JSON.stringify(${JSON.stringify(body, null, 2).replace(/\n/g, "\n    ")}),`
        : ""
    }
  },
);

const payload = await response.json();
if (!response.ok) {
  console.error(${JSON.stringify(route.table)} + " request failed", response.status, payload);
  ${responseHint(route)}
}
console.log(payload);
${
  table
    ? `
// Table: ${table.name}
// Policy: ${input.activeActor?.role ?? "guest"} × ${table.name} → ${input.activeActor
        ? isBypassActor(input.activeActor)
          ? "BYPASS · ALLOW_ALL"
          : (input.policies[policyKey(input.activeActor.role, table.name, "read")] ?? "DENY")
        : "DENY"} (read)`
    : ""
}
`;
}

function responseHint(route: ApiRoute): string {
  if (route.kind === "create") return 'throw new Error("Expected 201 Created");';
  if (route.kind === "delete") return 'throw new Error("Expected 200 OK or 409 Conflict");';
  return 'throw new Error("Expected 200 OK");';
}

interface OpenApiSchema {
  type: string;
  format?: string;
  description?: string;
  enum?: string[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  readOnly?: boolean;
  writeOnly?: boolean;
  additionalProperties?: boolean;
  "x-primary-key"?: boolean;
  "x-owner-column"?: boolean;
  "x-foreign-key"?: { table: string; column: string; onDelete: string };
}

function propertyFor(column: ColumnSchema, table: TableSchema): OpenApiSchema {
  const type =
    column.type === "INTEGER"
      ? "integer"
      : column.type === "REAL"
        ? "number"
        : column.type === "BOOLEAN"
          ? "boolean"
          : column.type === "JSON"
            ? "object"
            : "string";
  const property: OpenApiSchema = { type };
  if (column.type === "DATETIME") property.format = "date-time";
  if (column.type === "BLOB") property.format = "byte";
  if (column.validation.email) property.format = "email";
  if (column.validation.url) property.format = "uri";
  if (column.validation.enumValues?.length) property.enum = column.validation.enumValues;
  if (column.validation.minLength !== undefined) property.minLength = column.validation.minLength;
  if (column.validation.maxLength !== undefined) property.maxLength = column.validation.maxLength;
  if (column.validation.min !== undefined) property.minimum = column.validation.min;
  if (column.validation.max !== undefined) property.maximum = column.validation.max;
  if (column.validation.regex) property.pattern = column.validation.regex;
  if (column.type === "JSON") property.additionalProperties = true;
  if (column.primaryKey) property["x-primary-key"] = true;
  if (table.ownerColumn === column.name) property["x-owner-column"] = true;
  if (column.autoIncrement) property.readOnly = true;
  if (column.hidden) property.writeOnly = true;
  if (column.foreignKey) {
    property["x-foreign-key"] = column.foreignKey;
    property.description = `FK → ${column.foreignKey.table}.${column.foreignKey.column} (ON DELETE ${column.foreignKey.onDelete})`;
  }
  return property;
}

function openApiSpec(input: GeneratorInput): unknown {
  const schemas: Record<string, unknown> = {};
  for (const table of input.tables) {
    const properties: Record<string, OpenApiSchema> = {};
    const required: string[] = [];
    for (const column of table.columns) {
      properties[column.name] = propertyFor(column, table);
      if (column.notNull && column.default === null && !column.autoIncrement) required.push(column.name);
    }
    schemas[table.name] = {
      type: "object",
      "x-owner-column": table.ownerColumn,
      properties,
      ...(required.length ? { required } : {}),
    };
  }

  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of input.routes.filter((candidate) => candidate.enabled)) {
    const path = `/mock-api${route.path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, "{$1}")}`;
    const item = (paths[path] ??= {});
    const parameters: unknown[] = [];
    for (const key of path.match(/\{([^}]+)\}/g) ?? []) {
      parameters.push({
        name: key.slice(1, -1),
        in: "path",
        required: true,
        schema: { type: "string" },
      });
    }
    if (route.kind === "list" || route.kind === "nested-list") {
      parameters.push(
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
        { name: "sort", in: "query", schema: { type: "string", example: "-created_at" } },
        { name: "include", in: "query", schema: { type: "string", example: "lessons" } },
        { name: "filter[status]", in: "query", schema: { type: "string" }, description: "Partial text filter" },
      );
    }

    const bodyRoute =
      route.kind === "create" || route.kind === "replace" || route.kind === "patch";
    const responses: Record<string, unknown> = {
      "200": { description: "Success" },
      "401": { description: "Missing, expired, or invalid JWT" },
      "403": { description: "RBAC or ownership denied (IDOR guard)" },
      "404": { description: "Route or record not found" },
      "409": { description: "UNIQUE/FK conflict, including ON DELETE RESTRICT" },
      "422": { description: "Structured validation issues" },
    };
    if (route.kind === "create") responses["201"] = { description: "Created" };

    item[route.method.toLowerCase()] = {
      tags: [route.table],
      summary: `${route.method} ${route.path} → ${route.kind}`,
      operationId: route.id.replace(/[^A-Za-z0-9_]/g, "_"),
      ...(parameters.length ? { parameters } : {}),
      ...(bodyRoute
        ? {
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: `#/components/schemas/${route.table}` },
                },
              },
            },
          }
        : {}),
      responses,
      security: [{ bearerAuth: [] }],
      "x-backend-studio": {
        kind: route.kind,
        table: route.table,
        latencyMs: route.latencyMs,
        faultInjection: route.fault,
        hiddenFields: route.hiddenFields,
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Backend Studio — CourseHub & Orders API",
      version: "1.0.0",
      description:
        "Generated from the live Backend Studio schema, validation pipeline, and RBAC matrix. Served entirely in-browser by SQLite WASM.",
    },
    servers: [{ url: `${baseUrl(input)}/mock-api`, description: "Backend Studio service worker" }],
    tags: input.tables.map((table) => ({ name: table.name })),
    paths,
    components: {
      schemas,
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
    },
    "x-backend-studio": {
      generatedAt: new Date().toISOString(),
      policies: input.policies,
      actors: input.activeActor
        ? [
            {
              name: input.activeActor.name,
              role: input.activeActor.role,
              userId: input.activeActor.userId,
            },
          ]
        : [],
    },
  };
}

function zodSchemaFor(table: TableSchema): string {
  const fields = table.columns
    .filter((column) => !(column.primaryKey && column.autoIncrement))
    .map((column) => {
      let expression: string;
      if (column.type === "INTEGER" || column.type === "REAL") {
        expression = `z.coerce.number()${column.type === "INTEGER" ? ".int()" : ""}`;
      } else if (column.type === "BOOLEAN") {
        expression = "z.coerce.boolean()";
      } else if (column.type === "JSON") {
        expression = "z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())])";
      } else {
        expression = "z.string()";
      }
      if (column.validation.minLength !== undefined) expression += `.min(${column.validation.minLength})`;
      if (column.validation.maxLength !== undefined) expression += `.max(${column.validation.maxLength})`;
      if (column.validation.email) expression += ".email()";
      if (column.validation.url) expression += ".url()";
      if (column.validation.regex) expression += `.regex(new RegExp(${JSON.stringify(column.validation.regex)}))`;
      if (column.validation.enumValues?.length) {
        expression = `z.enum(${JSON.stringify(column.validation.enumValues)})`;
      }
      if (column.validation.min !== undefined) expression += `.min(${column.validation.min})`;
      if (column.validation.max !== undefined) expression += `.max(${column.validation.max})`;
      if (!column.notNull) expression += ".nullable().optional()";
      return `  ${JSON.stringify(column.name)}: ${expression},`;
    })
    .join("\n");
  return `export const ${table.name}Schema = z.object({\n${fields}\n});\nexport type ${table.name
    .replace(/(^|_)(\w)/g, (_, __, char: string) => char.toUpperCase())
    .replace(/^./, (char) => char.toLowerCase())}Input = z.infer<typeof ${table.name}Schema>;`;
}

function middlewareSnippet(input: GeneratorInput): string {
  const policyLiteral = JSON.stringify(input.policies, null, 2).replace(/\n/g, "\n  ");
  const ownerColumns = Object.fromEntries(
    input.tables.map((table) => [table.name, table.ownerColumn]),
  );
  const schemas = input.tables.map((table) => zodSchemaFor(table)).join("\n\n");
  return `/**
 * Backend Studio → production backend starter.
 * Generated ${new Date().toISOString()}
 *
 * npm i express zod jsonwebtoken
 */
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Zod validation schemas (mirroring the live column pipelines)        */
/* ------------------------------------------------------------------ */

${schemas}

/* ------------------------------------------------------------------ */
/* RBAC matrix (Role × Table × Action)                                 */
/* ------------------------------------------------------------------ */

export type PolicyAction = "create" | "read" | "update" | "delete";
export type PolicyEffect = "DENY" | "ALLOW_ALL" | "OWN_ONLY";

export const POLICIES: Record<string, PolicyEffect> = ${policyLiteral};

export const OWNER_COLUMNS: Record<string, string | null> = ${JSON.stringify(ownerColumns, null, 2)};

export interface Actor {
  id: number;
  role: string;
}

export function policyFor(role: string, table: string, action: PolicyAction): PolicyEffect {
  return POLICIES[\`\${role}::\${table}::\${action}\`] ?? "DENY";
}

export function can(
  actor: Actor,
  table: string,
  action: PolicyAction,
  record?: Record<string, unknown> | null,
): { allowed: boolean; scope: "all" | "own" | "none"; reason: string } {
  const effect = policyFor(actor.role, table, action);
  if (effect === "DENY") {
    return { allowed: false, scope: "none", reason: \`Role \${actor.role} denied \${action} on \${table}\` };
  }
  if (effect === "ALLOW_ALL") return { allowed: true, scope: "all", reason: "Allowed" };
  const ownerColumn = OWNER_COLUMNS[table];
  if (!ownerColumn) {
    return { allowed: false, scope: "none", reason: "OWN_ONLY without an owner column" };
  }
  if (!record) return { allowed: true, scope: "own", reason: "Scope to owner" };
  const ownerId = record[ownerColumn];
  if (String(ownerId) !== String(actor.id)) {
    return {
      allowed: false,
      scope: "none",
      reason: \`IDOR blocked: \${ownerColumn}=\${String(ownerId)} does not belong to actor \${actor.id}\`,
    };
  }
  return { allowed: true, scope: "own", reason: "Ownership verified" };
}

/* ------------------------------------------------------------------ */
/* JWT authentication                                                  */
/* ------------------------------------------------------------------ */

const JWT_SECRET = process.env.JWT_SECRET ?? "replace-me";

export interface AuthedRequest extends Request {
  actor?: Actor;
}

export function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: { code: "unauthorized", message: "Bearer token required" } });
    return;
  }
  try {
    const claims = jwt.verify(header.slice(7), JWT_SECRET) as { id: number; role: string };
    req.actor = { id: claims.id, role: claims.role };
    next();
  } catch {
    res.status(401).json({ error: { code: "invalid_token", message: "JWT is invalid or expired" } });
  }
}

/* ------------------------------------------------------------------ */
/* Policy middleware                                                   */
/* ------------------------------------------------------------------ */

export function requirePolicy(action: PolicyAction, table: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const actor = req.actor;
    if (!actor) {
      res.status(401).json({ error: { code: "unauthorized", message: "Missing actor" } });
      return;
    }
    const record =
      (res.locals.record as Record<string, unknown> | undefined) ?? undefined;
    const decision = can(actor, table, action, record);
    if (!decision.allowed) {
      res.status(403).json({ error: { code: "forbidden", reason: decision.reason } });
      return;
    }
    res.locals.rbacScope = decision.scope;
    next();
  };
}

/* ------------------------------------------------------------------ */
/* Example route (wire to your own SQL layer)                          */
/* ------------------------------------------------------------------ */

// router.patch(
//   "/courses/:id",
//   authenticate,
//   loadCourse,                       // sets res.locals.record
//   requirePolicy("update", "courses"),
//   validate(coursesSchema.partial()), // 422 with structured issues
//   updateCourse,
// );
`;
}

export function generateExportBundle(input: GeneratorInput): ExportBundle {
  return {
    sqlite: buildDatabaseDDL(input.tables, "sqlite"),
    postgres: buildDatabaseDDL(input.tables, "postgres"),
    openapi: JSON.stringify(openApiSpec(input), null, 2),
    curl: curlSnippet(input),
    fetch: fetchSnippet(input),
    middleware: middlewareSnippet(input),
  };
}

export function columnTypeLabel(column: ColumnSchema): string {
  return sqlTypeFor(column.type, "sqlite");
}

export { primaryKeyOf };
