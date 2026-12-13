import { createHash } from "node:crypto";
import { createServerDb, getServerDb, type ResolvedConfig, type ServerDb } from "@/server/db";
import type { ServerConnectionProfile, ServerDriverKind } from "@/types/studio";

/**
 * Per-request database selection. The studio can carry a UI-managed
 * connection profile (base64url JSON in `x-bs-connection`, stored in the
 * browser's IndexedDB) which overrides the deployment env config for that
 * request — this is what lets users point the CMS at any Supabase/Postgres,
 * Turso/libSQL, MySQL, or local SQLite file from the UI without redeploying.
 * Without the header, the env-configured singleton is used (external API
 * callers and same-deployment setups).
 */

export const CONNECTION_HEADER = "x-bs-connection";

const DRIVERS = new Set<string>(["libsql-http", "sqlite-file", "postgres", "mysql"]);

export function parseConnectionProfile(request: Request): ServerConnectionProfile | null {
  const raw = request.headers.get(CONNECTION_HEADER);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<ServerConnectionProfile>;
    if (
      !parsed.driver ||
      !DRIVERS.has(parsed.driver) ||
      typeof parsed.url !== "string" ||
      !parsed.url.trim()
    ) {
      return null;
    }
    return {
      driver: parsed.driver as ServerDriverKind,
      url: parsed.url.trim(),
      authToken: typeof parsed.authToken === "string" && parsed.authToken ? parsed.authToken : undefined,
    };
  } catch {
    return null;
  }
}

const profileCache = new Map<string, ServerDb>();

export function getDbForRequest(request: Request): ServerDb {
  const profile = parseConnectionProfile(request);
  if (!profile) return getServerDb();
  const key = createHash("sha256")
    .update(`${profile.driver}\n${profile.url}\n${profile.authToken || ""}`)
    .digest("hex");
  const hit = profileCache.get(key);
  if (hit) return hit;
  const config: ResolvedConfig = { driver: profile.driver, url: profile.url, authToken: profile.authToken };
  const db = createServerDb(config);
  if (profileCache.size >= 20) {
    const oldest = profileCache.keys().next().value;
    if (oldest) profileCache.delete(oldest);
  }
  profileCache.set(key, db);
  return db;
}

export function hasConnectionProfile(request: Request): boolean {
  return parseConnectionProfile(request) !== null;
}
