import type {
  AuthSettings,
  ColumnSchema,
  HttpMethod,
  QueryResult,
  TableSchema,
  TracePhase,
  TraceStep,
} from "@/types/studio";
import { primaryKeyOf } from "@/lib/db/schema-compiler";
import { randomHex, sha256Hex, signJwt, verifyPassword } from "@/lib/crypto/hash-engine";
import { prepareRecord } from "@/lib/engine/validator";
import { isPlainObject, makeId, quoteIdent } from "@/lib/utils";

/**
 * Auth lifecycle service: register / login / refresh / logout against the
 * workspace's `users` table, with rotating refresh tokens, revocable access
 * JWTs, and brute-force lockout. Pure logic over an injected SQL runner so
 * the executor stays a thin router and Node tests can drive it directly.
 */

export const DEFAULT_AUTH_SETTINGS: AuthSettings = {
  jwtSecret: "backend-studio-demo-secret-v1",
  accessTtlSec: 900,
  refreshTtlSec: 604800,
  lockoutThreshold: 5,
  lockoutMinutes: 15,
};

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Merge partial/loose settings over defaults, clamping every numeric knob. */
export function resolveAuthSettings(raw?: Partial<AuthSettings> | null): AuthSettings {
  return {
    jwtSecret: raw?.jwtSecret?.trim() ? raw.jwtSecret : DEFAULT_AUTH_SETTINGS.jwtSecret,
    accessTtlSec: clampInt(raw?.accessTtlSec, 60, 86400, DEFAULT_AUTH_SETTINGS.accessTtlSec),
    refreshTtlSec: clampInt(raw?.refreshTtlSec, 300, 2592000, DEFAULT_AUTH_SETTINGS.refreshTtlSec),
    lockoutThreshold: clampInt(raw?.lockoutThreshold, 1, 20, DEFAULT_AUTH_SETTINGS.lockoutThreshold),
    lockoutMinutes: clampInt(raw?.lockoutMinutes, 1, 1440, DEFAULT_AUTH_SETTINGS.lockoutMinutes),
  };
}

export type SqlRun = (sql: string, bind?: unknown[]) => Promise<QueryResult>;

export type AuthStep = (
  phase: TracePhase,
  message: string,
  status?: TraceStep["status"],
  detail?: string,
) => void;

export type AuthAction = "register" | "login" | "refresh" | "logout";

export interface AuthRequestInput {
  method: HttpMethod;
  action: AuthAction;
  body: unknown;
  tables: TableSchema[];
  settings: AuthSettings;
  callerRole: string | null;
  run: SqlRun;
  step: AuthStep;
}

export interface AuthOutcome {
  status: number;
  body: unknown;
  mutated: boolean;
}

function failOutcome(status: number, code: string, message: string, details?: unknown): AuthOutcome {
  return {
    status,
    body: { error: { code, message, ...(details === undefined ? {} : { details }) } },
    mutated: false,
  };
}

function okOutcome(status: number, body: unknown, mutated = true): AuthOutcome {
  return { status, body, mutated };
}

/** Lazily creates the two system tables the lifecycle persists to. */
export async function ensureAuthTables(run: SqlRun): Promise<void> {
  await run(
    `CREATE TABLE IF NOT EXISTS "_auth_sessions" ("id" TEXT PRIMARY KEY, "user_id" INTEGER NOT NULL, "refresh_hash" TEXT NOT NULL, "access_jti" TEXT NOT NULL, "expires_at" TEXT NOT NULL, "revoked_at" TEXT, "replaced_by" TEXT, "created_at" TEXT NOT NULL)`,
  );
  await run(
    `CREATE TABLE IF NOT EXISTS "_auth_attempts" ("email" TEXT PRIMARY KEY, "failures" INTEGER NOT NULL, "locked_until" TEXT, "updated_at" TEXT NOT NULL)`,
  );
}

export interface UsersSpec {
  table: TableSchema;
  pk: ColumnSchema;
  emailColumn: ColumnSchema;
  passwordColumn: ColumnSchema;
  roleColumn: ColumnSchema | null;
  nameColumn: ColumnSchema | null;
}

/**
 * The auth convention: a table named `users` with an `email` column and a
 * password column (`password_hash` preferred, else `password`). Returns null
 * when the workspace doesn't follow it — endpoints then answer 503.
 */
export function resolveUsersSpec(tables: TableSchema[]): UsersSpec | null {
  const table = tables.find((candidate) => candidate.name === "users");
  if (!table) return null;
  const pk = primaryKeyOf(table);
  const emailColumn = table.columns.find((column) => column.name === "email") ?? null;
  const passwordColumn =
    table.columns.find((column) => column.name === "password_hash") ??
    table.columns.find((column) => column.name === "password") ??
    null;
  if (!pk || !emailColumn || !passwordColumn) return null;
  return {
    table,
    pk,
    emailColumn,
    passwordColumn,
    roleColumn: table.columns.find((column) => column.name === "role") ?? null,
    nameColumn: table.columns.find((column) => column.name === "name") ?? null,
  };
}

type Row = Record<string, unknown>;

function publicUser(row: Row, spec: UsersSpec) {
  const email = String(row[spec.emailColumn.name] ?? "");
  return {
    id: row[spec.pk.name],
    email,
    role: spec.roleColumn ? String(row[spec.roleColumn.name] ?? "user") : "user",
    name: spec.nameColumn
      ? String(row[spec.nameColumn.name] ?? "")
      : email.split("@")[0] || email,
  };
}

async function findUserByEmail(run: SqlRun, spec: UsersSpec, email: string): Promise<Row | null> {
  const result = await run(
    `SELECT * FROM ${quoteIdent(spec.table.name)} WHERE LOWER(CAST(${quoteIdent(spec.emailColumn.name)} AS TEXT)) = LOWER(CAST(? AS TEXT)) LIMIT 1`,
    [email],
  );
  return result.rows[0] ?? null;
}

async function issueSession(
  run: SqlRun,
  settings: AuthSettings,
  user: ReturnType<typeof publicUser>,
): Promise<{ sessionId: string; body: Record<string, unknown> }> {
  const sessionId = makeId("sess");
  const refreshToken = randomHex(32);
  const refreshHash = await sha256Hex(refreshToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + settings.refreshTtlSec * 1000).toISOString();
  await run(
    `INSERT INTO "_auth_sessions" ("id", "user_id", "refresh_hash", "access_jti", "expires_at", "revoked_at", "replaced_by", "created_at") VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`,
    [sessionId, user.id, refreshHash, sessionId, expiresAt, now.toISOString()],
  );
  const accessToken = await signJwt(
    {
      sub: String(user.id),
      id: Number(user.id),
      name: user.name,
      role: user.role,
      email: user.email,
      jti: sessionId,
    },
    settings.jwtSecret,
    { expiresInSeconds: settings.accessTtlSec },
  );
  return {
    sessionId,
    body: {
      accessToken,
      refreshToken,
      tokenType: "Bearer",
      expiresIn: settings.accessTtlSec,
      user,
    },
  };
}

async function handleRegister(input: AuthRequestInput, spec: UsersSpec): Promise<AuthOutcome> {
  const { body, run, step, callerRole } = input;
  if (!isPlainObject(body)) {
    return failOutcome(400, "invalid_body", "Request body must be a JSON object.");
  }
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (key !== "password") payload[key] = value;
  }
  payload[spec.passwordColumn.name] = body.password;
  if (spec.roleColumn) {
    const privileged = callerRole === "admin";
    payload[spec.roleColumn.name] =
      privileged && typeof body.role === "string" && body.role ? body.role : "user";
  }
  if (spec.pk.autoIncrement) delete payload[spec.pk.name];

  const prepared = await prepareRecord(spec.table, payload, "create");
  if (prepared.issues.length > 0) {
    step("validation", "Register payload failed validation", "error", prepared.issues.map((i) => i.message).join("; "));
    return failOutcome(422, "validation_failed", "The registration payload failed validation.", prepared.issues);
  }
  const email = String(prepared.values[spec.emailColumn.name] ?? "").trim();
  if (email && (await findUserByEmail(run, spec, email))) {
    return failOutcome(409, "email_taken", "An account with this email already exists.");
  }
  const columns = Object.keys(prepared.values);
  await run(
    `INSERT INTO ${quoteIdent(spec.table.name)} (${columns.map(quoteIdent).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
    columns.map((column) => prepared.values[column]),
  );
  step("auth", `Registered user ${email}`, "ok", `role=${spec.roleColumn ? String(prepared.values[spec.roleColumn.name] ?? "user") : "user"}`);
  const created = email ? await findUserByEmail(run, spec, email) : null;
  return okOutcome(201, { user: created ? publicUser(created, spec) : { email } });
}

async function handleLogin(input: AuthRequestInput, spec: UsersSpec): Promise<AuthOutcome> {
  const { body, run, step, settings } = input;
  const generic = () => failOutcome(401, "invalid_credentials", "Email or password is incorrect.");
  if (!isPlainObject(body)) return failOutcome(400, "invalid_body", "Request body must be a JSON object.");
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return generic();

  const attempts = await run(`SELECT "failures", "locked_until" FROM "_auth_attempts" WHERE "email" = ?`, [email]);
  const attemptRow = attempts.rows[0];
  const lockedUntil = attemptRow?.locked_until ? String(attemptRow.locked_until) : null;
  if (lockedUntil && new Date(lockedUntil).getTime() > Date.now()) {
    step("auth", `Login blocked: ${email} is locked`, "error", `until ${lockedUntil}`);
    return failOutcome(423, "account_locked", "This account is temporarily locked after too many failed attempts.", {
      lockedUntil,
    });
  }

  const user = await findUserByEmail(run, spec, email);
  const passwordOk = user
    ? await verifyPassword(password, String(user[spec.passwordColumn.name] ?? ""))
    : false;
  if (!user || !passwordOk) {
    const failures = Number(attemptRow?.failures ?? 0) + 1;
    const lockFromNow =
      failures >= settings.lockoutThreshold
        ? new Date(Date.now() + settings.lockoutMinutes * 60_000).toISOString()
        : null;
    await run(
      `INSERT INTO "_auth_attempts" ("email", "failures", "locked_until", "updated_at") VALUES (?, ?, ?, ?) ON CONFLICT("email") DO UPDATE SET "failures" = excluded."failures", "locked_until" = excluded."locked_until", "updated_at" = excluded."updated_at"`,
      [email, failures, lockFromNow, new Date().toISOString()],
    );
    step("auth", `Login failed for ${email}`, "error", `attempt ${failures}${lockFromNow ? ` · locked until ${lockFromNow}` : ""}`);
    return generic();
  }

  await run(`DELETE FROM "_auth_attempts" WHERE "email" = ?`, [email]);
  const pub = publicUser(user, spec);
  const session = await issueSession(run, settings, pub);
  step("auth", `Login succeeded for ${pub.email}`, "ok", `role=${pub.role} · session=${session.sessionId}`);
  return okOutcome(200, session.body);
}

async function handleRefresh(input: AuthRequestInput, spec: UsersSpec): Promise<AuthOutcome> {
  const { body, run, step, settings } = input;
  if (!isPlainObject(body) || typeof body.refreshToken !== "string" || !body.refreshToken) {
    return failOutcome(400, "invalid_body", "A refreshToken string is required.");
  }
  const refreshHash = await sha256Hex(body.refreshToken);
  const found = await run(`SELECT * FROM "_auth_sessions" WHERE "refresh_hash" = ? LIMIT 1`, [refreshHash]);
  const session = found.rows[0];
  if (!session) {
    return failOutcome(401, "invalid_refresh", "Refresh token is not recognized.");
  }
  const nowIso = new Date().toISOString();
  if (session.revoked_at) {
    if (session.replaced_by) {
      await run(`UPDATE "_auth_sessions" SET "revoked_at" = ? WHERE "user_id" = ? AND "revoked_at" IS NULL`, [
        nowIso,
        session.user_id,
      ]);
      step("auth", "Rotated refresh token presented again — all sessions revoked", "error", `user=${String(session.user_id)}`);
      return failOutcome(401, "token_reuse_detected", "This refresh token was already rotated. All sessions for the user were revoked; sign in again.");
    }
    return failOutcome(401, "invalid_refresh", "Refresh token has been revoked.");
  }
  if (new Date(String(session.expires_at)).getTime() <= Date.now()) {
    await run(`UPDATE "_auth_sessions" SET "revoked_at" = ? WHERE "id" = ?`, [nowIso, session.id]);
    return failOutcome(401, "refresh_expired", "Refresh token has expired. Sign in again.");
  }
  const userResult = await run(
    `SELECT * FROM ${quoteIdent(spec.table.name)} WHERE ${quoteIdent(spec.pk.name)} = ? LIMIT 1`,
    [session.user_id],
  );
  const userRow = userResult.rows[0];
  if (!userRow) {
    await run(`UPDATE "_auth_sessions" SET "revoked_at" = ? WHERE "id" = ?`, [nowIso, session.id]);
    return failOutcome(401, "invalid_refresh", "The session user no longer exists.");
  }
  const pub = publicUser(userRow, spec);
  const next = await issueSession(run, settings, pub);
  await run(`UPDATE "_auth_sessions" SET "revoked_at" = ?, "replaced_by" = ? WHERE "id" = ?`, [
    nowIso,
    next.sessionId,
    session.id,
  ]);
  step("auth", `Session refreshed for ${pub.email}`, "ok", `rotated ${String(session.id)} → ${next.sessionId}`);
  return okOutcome(200, next.body);
}

async function handleLogout(input: AuthRequestInput): Promise<AuthOutcome> {
  const { body, run, step } = input;
  if (!isPlainObject(body) || typeof body.refreshToken !== "string" || !body.refreshToken) {
    return failOutcome(400, "invalid_body", "A refreshToken string is required.");
  }
  const refreshHash = await sha256Hex(body.refreshToken);
  const found = await run(`SELECT "id" FROM "_auth_sessions" WHERE "refresh_hash" = ? LIMIT 1`, [refreshHash]);
  const sessionId = found.rows[0]?.id;
  if (sessionId) {
    await run(`UPDATE "_auth_sessions" SET "revoked_at" = ? WHERE "id" = ? AND "revoked_at" IS NULL`, [
      new Date().toISOString(),
      sessionId,
    ]);
    step("auth", "Session revoked (logout)", "ok", String(sessionId));
  }
  return okOutcome(200, { ok: true }, Boolean(sessionId));
}

export async function handleAuthRequest(input: AuthRequestInput): Promise<AuthOutcome> {
  const spec = resolveUsersSpec(input.tables);
  if (!spec) {
    return failOutcome(
      503,
      "auth_not_configured",
      "Auth endpoints require a \"users\" table with email and password columns.",
    );
  }
  await ensureAuthTables(input.run);
  switch (input.action) {
    case "register":
      return handleRegister(input, spec);
    case "login":
      return handleLogin(input, spec);
    case "refresh":
      return handleRefresh(input, spec);
    case "logout":
      return handleLogout(input);
  }
}
