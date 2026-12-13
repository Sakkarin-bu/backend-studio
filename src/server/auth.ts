import { pbkdf2Hash, randomHex, signJwt, verifyJwt, verifyPassword } from "@/lib/crypto/hash-engine";
import { getMetaRecord, getServerDb, putMetaRecord, type ServerDb } from "@/server/db";
import { makeId } from "@/lib/utils";
import type { ServerUser } from "@/types/studio";

export interface ServerUserRow {
  id: number;
  email: string;
  name: string | null;
  password_hash: string;
  role: string;
  created_at: string;
  disabled_at: string | null;
}

export const SESSION_COOKIE = "bs_auth";
const SESSION_TTL_SEC = 7 * 86400;

export function toServerUser(row: ServerUserRow): ServerUser {
  return {
    id: Number(row.id),
    email: String(row.email),
    name: row.name ? String(row.name) : String(row.email).split("@")[0],
    role: String(row.role),
  };
}

export async function getAuthSecret(db: ServerDb = getServerDb()): Promise<string> {
  const fromEnv = process.env.AUTH_SECRET;
  if (fromEnv) return fromEnv;
  const stored = await getMetaRecord<string>(db, "auth_secret");
  if (stored) return stored;
  const generated = randomHex(32);
  await putMetaRecord(db, "auth_secret", generated);
  return generated;
}

export async function hashServerPassword(password: string): Promise<string> {
  return pbkdf2Hash(password);
}

export async function verifyServerPassword(password: string, stored: string): Promise<boolean> {
  return verifyPassword(password, stored);
}

export async function findUserByEmail(
  db: ServerDb,
  email: string,
): Promise<ServerUserRow | null> {
  const result = await db.exec(`SELECT * FROM "_bs_users" WHERE "email" = ? LIMIT 1`, [email.trim().toLowerCase()]);
  const row = result.rows[0] as unknown as ServerUserRow | undefined;
  return row ?? null;
}

export async function findUserById(db: ServerDb, id: number): Promise<ServerUserRow | null> {
  const result = await db.exec(`SELECT * FROM "_bs_users" WHERE "id" = ? LIMIT 1`, [id]);
  const row = result.rows[0] as unknown as ServerUserRow | undefined;
  return row ?? null;
}

export async function countAdmins(db: ServerDb): Promise<number> {
  const result = await db.exec(`SELECT COUNT(*) AS n FROM "_bs_users" WHERE "role" = 'admin'`);
  return Number(result.rows[0]?.n ?? 0);
}

export async function createServerUser(
  db: ServerDb,
  input: { email: string; name: string; passwordHash: string; role: string },
): Promise<ServerUserRow> {
  const now = new Date().toISOString();
  await db.exec(
    `INSERT INTO "_bs_users" ("email", "name", "password_hash", "role", "created_at", "disabled_at") VALUES (?, ?, ?, ?, ?, NULL)`,
    [input.email.trim().toLowerCase(), input.name, input.passwordHash, input.role, now],
  );
  const created = await findUserByEmail(db, input.email);
  if (!created) throw new Error("User creation failed");
  return created;
}

export async function createUserSession(
  db: ServerDb,
  user: ServerUserRow,
): Promise<{ token: string; expiresAt: number }> {
  const secret = await getAuthSecret(db);
  const sessionId = makeId("sess");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SEC * 1000);
  await db.exec(
    `INSERT INTO "_bs_sessions" ("id", "user_id", "expires_at", "revoked_at", "created_at") VALUES (?, ?, ?, NULL, ?)`,
    [sessionId, String(user.id), expiresAt.toISOString(), now.toISOString()],
  );
  const token = await signJwt(
    {
      sub: String(user.id),
      id: Number(user.id),
      name: user.name ? String(user.name) : String(user.email).split("@")[0],
      role: String(user.role),
      email: String(user.email),
      jti: sessionId,
    },
    secret,
    { expiresInSeconds: SESSION_TTL_SEC },
  );
  return { token, expiresAt: Math.floor(expiresAt.getTime() / 1000) };
}

export async function revokeSession(db: ServerDb, sessionId: string): Promise<void> {
  await db.exec(`UPDATE "_bs_sessions" SET "revoked_at" = ? WHERE "id" = ? AND "revoked_at" IS NULL`, [
    new Date().toISOString(),
    sessionId,
  ]);
}

/** Resolves a session JWT to its user; revoked/expired sessions are rejected. */
export async function getSessionUser(token: string, db: ServerDb = getServerDb()): Promise<ServerUser | null> {
  const secret = await getAuthSecret(db);
  const verification = await verifyJwt(token, secret).catch(() => null);
  if (!verification?.valid || !verification.payload?.jti) return null;
  const sessionId = verification.payload.jti;
  const sessionResult = await db.exec(`SELECT * FROM "_bs_sessions" WHERE "id" = ? LIMIT 1`, [sessionId]);
  const session = sessionResult.rows[0] as { user_id: string; expires_at: string; revoked_at: string | null } | undefined;
  if (!session || session.revoked_at) return null;
  if (new Date(String(session.expires_at)).getTime() <= Date.now()) return null;
  const user = await findUserById(db, Number(session.user_id));
  if (!user || user.disabled_at) return null;
  return toServerUser(user);
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0) out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

/** Bearer session token first (cross-origin clients), then the httpOnly cookie. */
export async function getUserFromRequest(request: Request, db?: ServerDb): Promise<ServerUser | null> {
  const authorization = request.headers.get("authorization") || "";
  const bearer = authorization.replace(/^Bearer\s+/i, "").trim();
  if (bearer) {
    const user = await getSessionUser(bearer, db).catch(() => null);
    if (user) return user;
  }
  const cookieToken = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE];
  if (cookieToken) return getSessionUser(cookieToken, db).catch(() => null);
  return null;
}

export async function requireAdmin(request: Request, db?: ServerDb): Promise<ServerUser | null> {
  const user = await getUserFromRequest(request, db).catch(() => null);
  return user && user.role === "admin" ? user : null;
}

export function sessionCookieHeader(request: Request, token: string): string {
  const secure = request.url.startsWith("https://") || request.headers.get("x-forwarded-proto") === "https";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_SEC}${secure ? "; Secure" : ""}`;
}

export function clearCookieHeader(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

// --- lightweight per-instance rate limit for auth endpoints -------------------

const hits = new Map<string, number[]>();

export function rateLimited(key: string, limit = 10, windowMs = 60_000): boolean {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > limit;
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}
