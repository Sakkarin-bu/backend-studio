import type {
  Actor,
  ApiRoute,
  AuthSettings,
  HttpMethod,
  MockApiRequest,
  MockApiResponse,
  PolicyMap,
  QueryResult,
  ReferentialAction,
  TableSchema,
  TraceStep,
} from "@/types/studio";
import { verifyJwt } from "@/lib/crypto/hash-engine";
import { handleAuthRequest, resolveAuthSettings, type AuthAction } from "@/lib/engine/auth-service";
import { authorize, getPolicy, isBypassActor, isOwner } from "@/lib/engine/rbac-evaluator";
import { prepareRecord, type MutationMode } from "@/lib/engine/validator";
import { makeId, quoteIdent } from "@/lib/utils";

export interface ExecutorDb {
  exec(sql: string, bind?: unknown[]): Promise<QueryResult>;
  execScript(sql: string): Promise<QueryResult>;
}

export interface ExecutorContext {
  db: ExecutorDb;
  tables: TableSchema[];
  routes: ApiRoute[];
  policies: PolicyMap;
  actors: Actor[];
  /**
   * The studio's currently selected actor. Only consulted for the built-in
   * bypass actor: when it is active, identity resolution short-circuits —
   * no Authorization header is required or even inspected. All other actors
   * keep authenticating through their JWT exactly as before.
   */
  activeActor?: Actor | null;
  /** Per-workspace auth policy; defaults apply when omitted. */
  authSettings?: Partial<AuthSettings>;
}

export interface RouteMatch {
  route: ApiRoute;
  params: Record<string, string>;
}

const STATUS_TEXT: Record<number, string> = {
  200: "OK",
  201: "Created",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  422: "Unprocessable Entity",
  423: "Locked",
  429: "Too Many Requests",
  500: "Internal Server Error",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

function normalizePath(path: string): string {
  const withoutQuery = path.split("?")[0] ?? "/";
  const trimmed = withoutQuery.replace(/^\/mock-api(?=\/|$)/, "");
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, "") : "/";
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function routeMatcher(pattern: string): { regex: RegExp; keys: string[] } {
  const keys: string[] = [];
  const segments = normalizePath(pattern).split("/").filter(Boolean);
  const source = segments
    .map((segment) => {
      if (segment.startsWith(":")) {
        keys.push(segment.slice(1));
        return "([^/]+)";
      }
      return escapeRegex(segment);
    })
    .join("/");
  return { regex: new RegExp(`^/${source}/?$`), keys };
}

export function routeSpecificity(pattern: string): number {
  return normalizePath(pattern)
    .split("/")
    .filter(Boolean)
    .reduce((score, segment) => score + (segment.startsWith(":") ? 1 : 10), 0);
}

/** decodeURIComponent that tolerates malformed percent-encoding. */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function matchRoute(
  routes: ApiRoute[],
  method: string,
  rawPath: string,
): { match: RouteMatch | null; allowed: HttpMethod[]; pathMatched: boolean } {
  const path = normalizePath(rawPath);
  const pathRoutes: { route: ApiRoute; params: Record<string, string> }[] = [];

  for (const route of routes) {
    if (!route.enabled) continue;
    const { regex, keys } = routeMatcher(route.path);
    const result = regex.exec(path);
    if (!result) continue;
    const params: Record<string, string> = {};
    keys.forEach((key, index) => {
      // A malformed escape such as `%E0%A4%A` makes decodeURIComponent throw;
      // matchRoute runs outside the executor's try block, so that used to
      // surface as an opaque 500. Keep the raw segment instead.
      params[key] = safeDecode(result[index + 1] ?? "");
    });
    pathRoutes.push({ route, params });
  }

  if (pathRoutes.length === 0) return { match: null, allowed: [], pathMatched: false };

  const allowed = Array.from(new Set(pathRoutes.map((entry) => entry.route.method)));
  const matching = pathRoutes
    .filter((entry) => entry.route.method === method)
    .sort((a, b) => routeSpecificity(b.route.path) - routeSpecificity(a.route.path));

  return {
    match: matching[0] ?? null,
    allowed,
    pathMatched: true,
  };
}

function actionForKind(kind: ApiRoute["kind"]): "create" | "read" | "update" | "delete" {
  switch (kind) {
    case "create":
      return "create";
    case "replace":
    case "patch":
      return "update";
    case "delete":
      return "delete";
    default:
      return "read";
  }
}

function headerValue(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function visibleRecord(
  record: Record<string, unknown> | null,
  table: TableSchema,
  route: ApiRoute | null,
): Record<string, unknown> | null {
  if (!record) return null;
  const hidden = new Set<string>();
  for (const column of table.columns) if (column.hidden) hidden.add(column.name);
  for (const field of route?.hiddenFields ?? []) hidden.add(field);
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!hidden.has(key)) output[key] = value;
  }
  return output;
}

function primaryKey(table: TableSchema) {
  return table.columns.find((column) => column.primaryKey) ?? null;
}

function dbError(error: unknown): { status: number; code: string; message: string; details?: unknown } {
  const message = error instanceof Error ? error.message : String(error);
  const notNull = /NOT NULL constraint failed:\s*([^\s]+)/i.exec(message);
  if (notNull) {
    return {
      status: 422,
      code: "validation_error",
      message: `NOT NULL constraint failed for ${notNull[1]}.`,
      details: [{ field: notNull[1]?.split(".").pop(), code: "required", message: "Value is required." }],
    };
  }
  const unique = /UNIQUE constraint failed:\s*([^\s]+)/i.exec(message);
  if (unique) {
    return {
      status: 409,
      code: "conflict",
      message: `Unique constraint failed: ${unique[1]}.`,
      details: { field: unique[1] },
    };
  }
  const fk = /FOREIGN KEY constraint failed/i.exec(message);
  if (fk) {
    return {
      status: 409,
      code: "foreign_key_conflict",
      message: "Foreign key constraint failed. A referenced row is missing or this row is still referenced.",
    };
  }
  const check = /CHECK constraint failed:\s*(.*)/i.exec(message);
  if (check) {
    return { status: 422, code: "check_constraint", message: `Check constraint failed: ${check[1]}` };
  }
  return { status: 500, code: "database_error", message };
}

function bindable(value: unknown): string | number | null | Uint8Array {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" || typeof value === "string") return value;
  if (value instanceof Uint8Array) return value;
  return JSON.stringify(value);
}

interface Run {
  (sql: string, bind?: unknown[]): Promise<QueryResult>;
}

export async function executeMockRequest(
  request: MockApiRequest,
  context: ExecutorContext,
): Promise<MockApiResponse> {
  const startedAt = performance.now();
  const sqlLog: string[] = [];
  const trace: TraceStep[] = [];
  let mutated = false;
  const method = request.method.toUpperCase() as HttpMethod;
  const url = new URL(request.path, "http://backend-studio.local");
  const pathname = normalizePath(url.pathname);

  const step = (
    phase: TraceStep["phase"],
    message: string,
    status: TraceStep["status"] = "ok",
    detail?: string,
  ) => {
    trace.push({
      id: makeId("trace"),
      at: new Date().toISOString(),
      phase,
      message,
      status,
      detail,
    });
  };

  const run: Run = async (sql, bind = []) => {
    sqlLog.push(sql);
    step("sql", sql, "ok", bind.length ? JSON.stringify(bind) : undefined);
    return context.db.exec(sql, bind.map(bindable));
  };

  const finish = (
    status: number,
    body: unknown,
    extraHeaders: Record<string, string> = {},
    opts: { mutated?: boolean; rbacScope?: string; actor?: Actor | null } = {},
  ): MockApiResponse => {
    const durationMs = Math.round((performance.now() - startedAt) * 10) / 10;
    step(
      status >= 400 ? "error" : "result",
      `Responded ${status} ${STATUS_TEXT[status] ?? ""}`,
      status >= 400 ? "error" : "ok",
      `${durationMs}ms`,
    );
    return {
      status,
      statusText: STATUS_TEXT[status] ?? "Unknown",
      headers: {
        "content-type": "application/json; charset=utf-8",
        "x-mock-api": "1",
        "x-mock-duration-ms": String(durationMs),
        "x-sql-statements": String(sqlLog.length),
        "x-actor-role": opts.actor?.role ?? "guest",
        "x-rbac-scope": opts.rbacScope ?? "none",
        ...(status === 401 ? { "www-authenticate": "Bearer realm=\"backend-studio\"" } : {}),
        ...extraHeaders,
      },
      body,
      sql: sqlLog,
      trace,
      durationMs,
      mutated: opts.mutated ?? mutated,
      mocked: true,
      transport: "direct",
    };
  };

  const fail = (
    status: number,
    code: string,
    message: string,
    details?: unknown,
    extraHeaders: Record<string, string> = {},
    actor?: Actor | null,
  ) =>
    finish(
      status,
      { error: { code, message, ...(details === undefined ? {} : { details }) } },
      extraHeaders,
      { actor },
    );

  step("http", `${method} ${pathname}${url.search}`, "info");

  const authSettings = resolveAuthSettings(context.authSettings);

  // Auth lifecycle endpoints are system routes, not table-bound ApiRoutes:
  // they authenticate against the workspace `users` table itself.
  if (pathname.startsWith("/auth/")) {
    const action = pathname.slice("/auth/".length) as AuthAction;
    if (method !== "POST") {
      return fail(405, "method_not_allowed", `${method} is not allowed on ${pathname}.`);
    }
    if (action !== "register" && action !== "login" && action !== "refresh" && action !== "logout") {
      return fail(404, "route_not_found", `No auth endpoint matches ${pathname}.`);
    }
    let callerRole: string | null = null;
    if (isBypassActor(context.activeActor)) {
      callerRole = "admin";
    } else {
      const header = headerValue(request.headers, "authorization");
      const token = header?.replace(/^Bearer\s+/i, "").trim();
      if (token) {
        const verification = await verifyJwt(token, authSettings.jwtSecret).catch(() => null);
        if (verification?.valid && verification.payload) callerRole = verification.payload.role;
      }
    }
    const outcome = await handleAuthRequest({
      method,
      action,
      body: request.body,
      tables: context.tables,
      settings: authSettings,
      callerRole,
      run,
      step,
    });
    return finish(outcome.status, outcome.body, {}, { mutated: outcome.mutated });
  }

  const { match, allowed, pathMatched } = matchRoute(context.routes, method, pathname);
  if (!match) {
    if (pathMatched) {
      return fail(405, "method_not_allowed", `${method} is not allowed on ${pathname}.`, {
        allowed,
      }, { allow: allowed.join(", ") });
    }
    return fail(404, "route_not_found", `No mock route matches ${pathname}.`);
  }

  const { route, params } = match;
  const table = context.tables.find((candidate) => candidate.name === route.table);
  if (!table) {
    return fail(500, "schema_drift", `Route target table "${route.table}" no longer exists.`);
  }
  const pk = primaryKey(table);
  if (!pk) {
    return fail(500, "missing_primary_key", `Table "${table.name}" has no primary key.`);
  }

  step(
    "http",
    `Matched ${route.method} ${route.path} → ${table.name} (${route.kind})`,
    "ok",
    `latency ${route.latencyMs}ms · fault ${route.fault}`,
  );

  if (route.latencyMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(3000, route.latencyMs)));
  }

  if (route.fault !== "none") {
    const status = Number(route.fault);
    step("http", `Fault injection armed: ${status}`, "error");
    return fail(status, "fault_injected", `Simulated ${status} ${STATUS_TEXT[status]} from endpoint configuration.`, undefined, {
      "x-fault-injected": "true",
      ...(status === 429 ? { "retry-after": "2" } : {}),
    });
  }

  const action = actionForKind(route.kind);
  const authHeader = headerValue(request.headers, "authorization");
  let actor: Actor = {
    id: "actor_guest",
    name: "Anonymous",
    userId: 0,
    role: "guest",
    email: "guest@backend-studio.local",
    description: "Unauthenticated visitor",
    builtIn: true,
  };
  let authenticated = false;

  const bypassActor = isBypassActor(context.activeActor) ? context.activeActor! : null;
  if (bypassActor) {
    actor = bypassActor;
    authenticated = true;
    step(
      "auth",
      "Bypass actor active (Full Access) — no token or role required",
      "ok",
      "policy lookup skipped · ALLOW_ALL on every table",
    );
  } else if (authHeader) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      step("auth", "Authorization header is empty", "error");
      return fail(401, "missing_token", "The Authorization header did not contain a Bearer token.");
    }
    const verification = await verifyJwt(token, authSettings.jwtSecret);
    if (!verification.valid || !verification.payload) {
      const reason =
        verification.error === "expired"
          ? "The JWT has expired."
          : verification.error === "signature"
            ? "The JWT signature is invalid."
            : "The JWT is malformed.";
      step("auth", reason, "error", verification.error);
      return fail(
        401,
        verification.error === "expired" ? "token_expired" : "invalid_token",
        reason,
      );
    }
    const claims = verification.payload;
    actor = {
      id: `actor_jwt_${claims.id}`,
      name: claims.name,
      userId: Number(claims.id),
      role: claims.role,
      email: claims.email,
      description: "Verified from Bearer JWT",
      builtIn: false,
    };
    authenticated = true;
    // Tokens issued by the auth lifecycle carry a session `jti`: a revoked
    // session (logout, rotation theft response, dropped store) kills them
    // immediately. Lab-minted tokens have no jti and skip this check.
    if (claims.jti) {
      let revoked: boolean;
      try {
        const session = await run(`SELECT "revoked_at" FROM "_auth_sessions" WHERE "id" = ?`, [claims.jti]);
        revoked = !session.rows[0] || session.rows[0].revoked_at !== null;
      } catch {
        revoked = true;
      }
      if (revoked) {
        step("auth", "Session has been revoked", "error", claims.jti);
        return fail(401, "session_revoked", "This session has been revoked. Sign in again.");
      }
    }
    step(
      "auth",
      `JWT verified (HMAC-SHA256) — sub=${claims.sub}, role=${claims.role}`,
      "ok",
      `exp=${new Date(claims.exp * 1000).toISOString()}`,
    );
  } else {
    step("auth", "No Authorization header — evaluating as guest", "info");
  }

  const effect = getPolicy(context.policies, actor.role, table.name, action);
  step(
    "rbac",
    bypassActor
      ? `Bypass × ${table.name} × ${action} = ALLOW_ALL (no policy entry consulted)`
      : `Policy ${actor.role} × ${table.name} × ${action} = ${effect}`,
    "info",
  );

  let ownerFilter: unknown = undefined;
  let rbacScope: string = effect;
  const authResult = authorize({
    effect,
    action,
    ownerColumn: table.ownerColumn,
    actor,
    isAuthenticated: authenticated,
  });

  if (!authResult.allowed) {
    step("rbac", authResult.reason, "error", `${authResult.status}`);
    return fail(authResult.status, authResult.status === 401 ? "unauthorized" : "forbidden", authResult.reason, {
      role: actor.role,
      table: table.name,
      action,
      effect,
    }, {}, actor);
  }

  if (
    effect === "OWN_ONLY" &&
    action === "read" &&
    (route.kind === "list" || route.kind === "nested-list")
  ) {
    ownerFilter = actor.userId;
    rbacScope = "own";
  }
  step("rbac", authResult.reason, "ok", rbacScope);

  const body = request.body;
  const searchParams = url.searchParams;
  const includeNames = (searchParams.get("include") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  const hydrate = async (
    records: Record<string, unknown>[],
    sourceTable: TableSchema,
  ): Promise<Record<string, unknown>[]> => {
    if (includeNames.length === 0 || records.length === 0) return records;
    const output = records.map((record) => ({ ...record }));
    const sourcePk = primaryKey(sourceTable);
    if (!sourcePk) return output;

    for (const include of includeNames) {
      const matchName = (name: string) =>
        name === include || name.replace(/s$/, "") === include.replace(/s$/, "");

      const childLinks = context.tables.flatMap((candidate) =>
        candidate.columns
          .filter((column) => column.foreignKey?.table === sourceTable.name)
          .map((column) => ({ table: candidate, column })),
      );
      const child = childLinks.find((link) => matchName(link.table.name));
      const parentColumn = sourceTable.columns.find(
        (column) => column.foreignKey && matchName(column.foreignKey.table),
      );

      const relatedTable = child ? child.table : parentColumn?.foreignKey
        ? context.tables.find((candidate) => candidate.name === parentColumn.foreignKey?.table)
        : null;

      // Includes must respect the same RBAC matrix as direct reads, otherwise
      // ?include= would become an authorization bypass around child reads.
      let relatedScope: "all" | "own" | "none" = "none";
      if (relatedTable) {
        const relatedEffect = getPolicy(context.policies, actor.role, relatedTable.name, "read");
        const relatedAuth = authorize({
          effect: relatedEffect,
          action: "read",
          ownerColumn: relatedTable.ownerColumn,
          actor,
          record: null,
          isAuthenticated: authenticated,
        });
        relatedScope = relatedAuth.allowed ? relatedAuth.scope : "none";
        if (!relatedAuth.allowed) {
          step(
            "rbac",
            `Include "${include}" omitted: ${relatedAuth.reason}`,
            "info",
            relatedTable.name,
          );
          continue;
        }
      }

      if (child) {
        const childOwner = child.table.ownerColumn;
        const scopeOwn = relatedScope === "own" && Boolean(childOwner);
        for (const record of output) {
          const sql = scopeOwn
            ? `SELECT * FROM ${quoteIdent(child.table.name)} WHERE ${quoteIdent(
                child.column.name,
              )} = ? AND ${quoteIdent(childOwner as string)} = ?`
            : `SELECT * FROM ${quoteIdent(child.table.name)} WHERE ${quoteIdent(
                child.column.name,
              )} = ?`;
          const result = await run(
            sql,
            scopeOwn ? [record[sourcePk.name], actor.userId] : [record[sourcePk.name]],
          );
          record[include] = result.rows.map((row) => visibleRecord(row, child.table, null));
        }
        step("sql", `Hydrated relation ${sourceTable.name}.${include}`, "ok");
      } else if (parentColumn?.foreignKey) {
        for (const record of output) {
          const fkValue = record[parentColumn.name];
          if (fkValue === null || fkValue === undefined) {
            record[include] = null;
            continue;
          }
          const parentTable = context.tables.find(
            (candidate) => candidate.name === parentColumn.foreignKey?.table,
          );
          if (!parentTable) continue;
          const result = await run(
            `SELECT * FROM ${quoteIdent(parentTable.name)} WHERE ${quoteIdent(
              parentColumn.foreignKey.column,
            )} = ? LIMIT 1`,
            [fkValue],
          );
          const parentRow = result.rows[0] ?? null;
          const ownerOnly = relatedScope === "own" && Boolean(parentTable.ownerColumn);
          if (parentRow && ownerOnly && !isOwner(parentRow, parentTable.ownerColumn, actor)) {
            record[include] = null;
            continue;
          }
          record[include] = visibleRecord(parentRow, parentTable, null);
        }
        step("sql", `Hydrated relation ${sourceTable.name}.${include}`, "ok");
      }
    }
    return output;
  };

  try {
    if (action === "read") {
      const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
      const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") ?? "20") || 20));

      if (route.kind === "list" || route.kind === "nested-list") {
        const where: string[] = [];
        const bind: unknown[] = [];

        if (ownerFilter !== undefined) {
          if (!table.ownerColumn) {
            return fail(403, "missing_owner_column", "OWN_ONLY read is configured without an owner column.", undefined, {}, actor);
          }
          where.push(`${quoteIdent(table.ownerColumn)} = ?`);
          bind.push(ownerFilter);
        }

        if (route.kind === "nested-list") {
          if (!route.parentForeignKey || !route.parentTable) {
            return fail(500, "invalid_route", "Nested route is missing parent binding.");
          }
          const parentId = params.id;
          const parentTable = context.tables.find((candidate) => candidate.name === route.parentTable);
          if (parentTable) {
            const parentPk = primaryKey(parentTable);
            if (parentPk) {
              const parent = await run(
                `SELECT * FROM ${quoteIdent(parentTable.name)} WHERE ${quoteIdent(parentPk.name)} = ?`,
                [parentId],
              );
              if (!parent.rows[0]) {
                return fail(404, "parent_not_found", `${parentTable.name} ${parentId} was not found.`, undefined, {}, actor);
              }
            }
          }
          where.push(`${quoteIdent(route.parentForeignKey)} = ?`);
          bind.push(parentId);
        }

        for (const [key, value] of searchParams.entries()) {
          const filter = /^filter\[(.+)\]$/.exec(key);
          if (!filter) continue;
          const columnName = filter[1];
          const column = table.columns.find((candidate) => candidate.name === columnName);
          if (!column) continue;
          if (column.type === "INTEGER" || column.type === "REAL" || column.type === "BOOLEAN") {
            const trimmed = value.trim();
            const numeric =
              trimmed === "true" ? 1 : trimmed === "false" ? 0 : trimmed === "" ? Number.NaN : Number(trimmed);
            if (!Number.isFinite(numeric)) {
              return fail(
                400,
                "invalid_filter",
                `Filter "${columnName}" expects a number, received "${value}".`,
                { filter: columnName, value },
                {},
                actor,
              );
            }
            where.push(`${quoteIdent(columnName)} = ?`);
            bind.push(numeric);
          } else {
            where.push(`LOWER(CAST(${quoteIdent(columnName)} AS TEXT)) LIKE LOWER(?)`);
            bind.push(`%${value}%`);
          }
        }

        const q = searchParams.get("q");
        if (q) {
          const textColumns = table.columns.filter(
            (column) => column.type === "TEXT" || column.type === "DATETIME",
          );
          if (textColumns.length > 0) {
            where.push(
              `(${textColumns
                .map((column) => `LOWER(CAST(${quoteIdent(column.name)} AS TEXT)) LIKE LOWER(?)`)
                .join(" OR ")})`,
            );
            for (const _column of textColumns) bind.push(`%${q}%`);
          }
        }

        const sortParam = searchParams.get("sort");
        const order: string[] = [];
        if (sortParam) {
          for (const entry of sortParam.split(",")) {
            const descending = entry.startsWith("-");
            const name = descending ? entry.slice(1) : entry;
            if (table.columns.some((column) => column.name === name)) {
              order.push(`${quoteIdent(name)} ${descending ? "DESC" : "ASC"}`);
            }
          }
        }
        if (order.length === 0) order.push(`${quoteIdent(pk.name)} DESC`);

        const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";
        const countResult = await run(
          `SELECT COUNT(*) AS total FROM ${quoteIdent(table.name)}${whereSql}`,
          bind,
        );
        const total = Number(countResult.rows[0]?.total ?? 0);
        const rows = await run(
          `SELECT * FROM ${quoteIdent(table.name)}${whereSql} ORDER BY ${order.join(
            ", ",
          )} LIMIT ? OFFSET ?`,
          [...bind, limit, (page - 1) * limit],
        );
        const data = await hydrate(rows.rows, table);
        const visible = data.map((record) => visibleRecord(record, table, route));
        const totalPages = Math.max(1, Math.ceil(total / limit));
        step("result", `${total} row(s) matched`, "ok", `page ${page}/${totalPages}`);
        return finish(
          200,
          {
            data: visible,
            meta: { page, limit, total, totalPages, table: table.name, sort: order.join(", ") },
          },
          {},
          { rbacScope, actor },
        );
      }

      const id = params.id;
      if (!id) return fail(400, "missing_id", "A record id is required.");
      const lookup = await run(
        `SELECT * FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(pk.name)} = ? LIMIT 1`,
        [id],
      );
      const record = lookup.rows[0];
      if (!record) return fail(404, "not_found", `${table.name} ${id} was not found.`, undefined, {}, actor);

      if (effect === "OWN_ONLY") {
        const ownership = authorize({
          effect,
          action: "read",
          ownerColumn: table.ownerColumn,
          actor,
          record,
          isAuthenticated: authenticated,
        });
        if (!ownership.allowed) {
          step("rbac", ownership.reason, "error");
          return fail(403, "forbidden", ownership.reason, { role: actor.role, table: table.name }, {}, actor);
        }
      }

      const data = await hydrate([record], table);
      return finish(200, { data: visibleRecord(data[0] ?? null, table, route) }, {}, { rbacScope, actor });
    }

    if (action === "create") {
      const mode: MutationMode = "create";
      const prepared = await prepareRecord(table, body, mode);
      if (prepared.transformed.length) {
        step("transform", `Applied transforms: ${prepared.transformed.join(", ")}`, "ok");
      }
      if (prepared.hashed.length) {
        step("hash", `Web Crypto hashed: ${prepared.hashed.join(", ")}`, "ok");
      }
      if (prepared.issues.length) {
        step("validation", `${prepared.issues.length} field issue(s)`, "error");
        return fail(422, "validation_error", "Payload validation failed.", prepared.issues, {}, actor);
      }

      if (effect === "OWN_ONLY") {
        if (!table.ownerColumn) {
          return fail(403, "missing_owner_column", "OWN_ONLY create is configured without an owner column.", undefined, {}, actor);
        }
        prepared.values[table.ownerColumn] = actor.userId;
        step("rbac", `Ownership assigned: ${table.ownerColumn}=${actor.userId}`, "ok");
      }
      step("validation", `Validated ${prepared.provided.length} field(s)`, "ok", prepared.provided.join(", "));

      const columns = Object.keys(prepared.values);
      const sql = columns.length
        ? `INSERT INTO ${quoteIdent(table.name)} (${columns
            .map(quoteIdent)
            .join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
        : `INSERT INTO ${quoteIdent(table.name)} DEFAULT VALUES`;
      const result = await run(sql, columns.map((column) => prepared.values[column]));
      mutated = true;

      const idValue =
        pk.autoIncrement && prepared.values[pk.name] === undefined
          ? result.lastInsertRowid
          : prepared.values[pk.name];
      const inserted = await run(
        `SELECT * FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(pk.name)} = ? LIMIT 1`,
        [idValue],
      );
      const record = visibleRecord(inserted.rows[0] ?? null, table, route);
      const locationId = record?.[pk.name] ?? idValue;
      step("result", `Created ${table.name} ${String(locationId)}`, "ok");
      return finish(
        201,
        { data: record },
        { location: `${normalizePath(route.path)}/${String(locationId)}` },
        { mutated: true, rbacScope, actor },
      );
    }

    if (action === "update" || action === "delete") {
      const id = params.id;
      if (!id) return fail(400, "missing_id", "A record id is required.");
      const lookup = await run(
        `SELECT * FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(pk.name)} = ? LIMIT 1`,
        [id],
      );
      const existing = lookup.rows[0];
      if (!existing) return fail(404, "not_found", `${table.name} ${id} was not found.`, undefined, {}, actor);

      if (effect === "OWN_ONLY") {
        const ownership = authorize({
          effect,
          action,
          ownerColumn: table.ownerColumn,
          actor,
          record: existing,
          isAuthenticated: authenticated,
        });
        if (!ownership.allowed) {
          step("rbac", ownership.reason, "error");
          return fail(
            403,
            "forbidden",
            ownership.reason,
            {
              role: actor.role,
              table: table.name,
              ownerColumn: table.ownerColumn,
              recordOwner: table.ownerColumn ? existing[table.ownerColumn] : null,
              actorId: actor.userId,
            },
            {},
            actor,
          );
        }
        step("rbac", ownership.reason, "ok");
      }

      if (action === "delete") {
        const childLinks = context.tables.flatMap((candidate) =>
          candidate.columns
            .filter((column) => column.foreignKey?.table === table.name)
            .map((column) => ({ table: candidate, column })),
        );
        const effects: {
          action: ReferentialAction;
          table: string;
          column: string;
          count: number;
        }[] = [];

        for (const link of childLinks) {
          const countResult = await run(
            `SELECT COUNT(*) AS count FROM ${quoteIdent(link.table.name)} WHERE ${quoteIdent(
              link.column.name,
            )} = ?`,
            [id],
          );
          const count = Number(countResult.rows[0]?.count ?? 0);
          effects.push({
            action: link.column.foreignKey?.onDelete ?? "NO ACTION",
            table: link.table.name,
            column: link.column.name,
            count,
          });
        }

        const blockers = effects.filter(
          (entry) => entry.count > 0 && (entry.action === "RESTRICT" || entry.action === "NO ACTION"),
        );
        if (blockers.length > 0) {
          const detail = blockers
            .map((entry) => `${entry.table}.${entry.column} (${entry.count} row(s))`)
            .join(", ");
          step("rbac", `RESTRICT blocked delete: ${detail}`, "error");
          return fail(
            409,
            "restrict_conflict",
            `Cannot delete ${table.name} ${id}. Referenced by ${detail}. Remove child rows first.`,
            { blockedBy: blockers, effects },
            {},
            actor,
          );
        }

        await run(`DELETE FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(pk.name)} = ?`, [id]);
        mutated = true;
        const cascaded = effects.filter((entry) => entry.action === "CASCADE" && entry.count > 0);
        const nullified = effects.filter((entry) => entry.action === "SET NULL" && entry.count > 0);
        if (cascaded.length) {
          step(
            "sql",
            `ON DELETE CASCADE removed ${cascaded.map((entry) => `${entry.count} ${entry.table}`).join(", ")}`,
            "ok",
          );
        }
        if (nullified.length) {
          step(
            "sql",
            `ON DELETE SET NULL cleared ${nullified.map((entry) => `${entry.count} ${entry.table}.${entry.column}`).join(", ")}`,
            "ok",
          );
        }
        step("result", `Deleted ${table.name} ${id}`, "ok");
        return finish(
          200,
          {
            data: { [pk.name]: existing[pk.name] },
            effects: { cascaded, setNull: nullified, all: effects },
          },
          {},
          { mutated: true, rbacScope, actor },
        );
      }

      const mode: MutationMode = route.kind === "replace" ? "replace" : "patch";
      const prepared = await prepareRecord(table, body, mode, existing);
      if (prepared.transformed.length) {
        step("transform", `Applied transforms: ${prepared.transformed.join(", ")}`, "ok");
      }
      if (prepared.hashed.length) {
        step("hash", `Web Crypto hashed: ${prepared.hashed.join(", ")}`, "ok");
      }
      if (prepared.issues.length) {
        step("validation", `${prepared.issues.length} field issue(s)`, "error");
        return fail(422, "validation_error", "Payload validation failed.", prepared.issues, {}, actor);
      }
      step("validation", `Validated ${prepared.provided.length} field(s)`, "ok", prepared.provided.join(", "));

      delete prepared.values[pk.name];
      // OWN_ONLY must not be able to move a row to another owner (or null the
      // owner out). The ownership check above runs on the pre-update row, so an
      // unfiltered patch of the owner column would otherwise transfer the row.
      if (effect === "OWN_ONLY" && table.ownerColumn) {
        delete prepared.values[table.ownerColumn];
        if (prepared.provided.includes(table.ownerColumn)) {
          step("rbac", `Owner column ${table.ownerColumn} is not client-writable on OWN_ONLY`, "ok");
        }
      }
      const columns = Object.keys(prepared.values).filter((column) => column !== pk.name);
      if (columns.length === 0) {
        return fail(422, "empty_update", "No updatable fields were supplied.", undefined, {}, actor);
      }

      const sql = `UPDATE ${quoteIdent(table.name)} SET ${columns
        .map((column) => `${quoteIdent(column)} = ?`)
        .join(", ")} WHERE ${quoteIdent(pk.name)} = ?`;
      await run(sql, [...columns.map((column) => prepared.values[column]), existing[pk.name]]);
      mutated = true;

      const updated = await run(
        `SELECT * FROM ${quoteIdent(table.name)} WHERE ${quoteIdent(pk.name)} = ? LIMIT 1`,
        [existing[pk.name]],
      );
      step("result", `${mode === "replace" ? "Replaced" : "Patched"} ${table.name} ${id}`, "ok");
      return finish(
        200,
        { data: visibleRecord(updated.rows[0] ?? null, table, route) },
        {},
        { mutated: true, rbacScope, actor },
      );
    }

    return fail(405, "method_not_allowed", `${method} is not implemented for this route.`, undefined, {}, actor);
  } catch (error) {
    const mapped = dbError(error);
    step("error", mapped.message, "error", mapped.code);
    return fail(mapped.status, mapped.code, mapped.message, mapped.details, {}, actor);
  }
}
