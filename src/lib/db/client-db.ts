import { sqlite } from "@/lib/db/sqlite-client";
import type { QueryResult, ServerConnectionProfile } from "@/types/studio";

/**
 * Client-side data access facade. In local mode everything runs on the
 * SQLite WASM worker exactly as before; in server mode the same SQL goes to
 * the connected CMS server's admin exec endpoint (admin session required).
 * The store is imported dynamically to avoid a static import cycle.
 */

interface RuntimeStateShape {
  runtimeMode: "local" | "server";
  serverUrl: string;
  serverConnection: ServerConnectionProfile | null;
}

async function runtimeState(): Promise<RuntimeStateShape> {
  const mod = (await import("@/store/useStudioStore")) as {
    useStudioStore: { getState(): RuntimeStateShape };
  };
  return mod.useStudioStore.getState();
}

function serverBase(state: RuntimeStateShape): string {
  return state.serverUrl.replace(/\/+$/, "");
}

/** Encodes a connection profile for the `x-bs-connection` header (base64url). */
export function encodeConnectionHeader(profile: ServerConnectionProfile): string {
  const bytes = new TextEncoder().encode(JSON.stringify(profile));
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function serverFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const state = await runtimeState();
  let token: string | null = null;
  try {
    token = window.localStorage.getItem("bs-server-token") || window.sessionStorage.getItem("bs-server-token");
  } catch {
    token = null;
  }
  return fetch(`${serverBase(state)}${path}`, {
    credentials: "include",
    ...init,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(state.serverConnection ? { "x-bs-connection": encodeConnectionHeader(state.serverConnection) } : {}),
      ...((init.headers as Record<string, string> | undefined) || {}),
    },
  });
}

const emptyResult = (): QueryResult => ({ columns: [], rows: [], changes: 0, lastInsertRowid: 0, durationMs: 0 });

async function serverAdminExec(payload: {
  sql?: string;
  bind?: unknown[];
  script?: string;
  batch?: { sql: string; bind?: unknown[] }[];
}): Promise<QueryResult> {
  const response = await serverFetch("/api/admin/exec", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch(() => null);
  if (!response) throw new Error("Server unreachable");
  const body = (await response.json().catch(() => ({}))) as QueryResult & { error?: { message?: string } };
  if (!response.ok) throw new Error(body.error?.message ?? `Server exec failed (${response.status})`);
  return body;
}

export async function dbExec(sql: string, bind: unknown[] = []): Promise<QueryResult> {
  const state = await runtimeState();
  if (state.runtimeMode !== "server") return sqlite.exec(sql, bind);
  // SQLite-only pragma guards are no-ops on Postgres/MySQL servers.
  if (/^\s*pragma\s+foreign_keys/i.test(sql)) return emptyResult();
  return serverAdminExec({ sql, bind });
}

export async function dbExecScript(sql: string): Promise<QueryResult> {
  const state = await runtimeState();
  if (state.runtimeMode !== "server") return sqlite.execScript(sql);
  if (/^\s*pragma\s+foreign_keys\s*=\s*on\s*;?\s*$/i.test(sql)) return emptyResult();
  return serverAdminExec({ script: sql });
}

export async function dbMigrate(statements: string[]): Promise<QueryResult> {
  const state = await runtimeState();
  if (state.runtimeMode !== "server") return sqlite.migrate(statements);
  return serverAdminExec({ script: statements.join(";\n") });
}

/** Transactional multi-statement insert batch (one server round-trip). */
export async function dbExecBatch(
  statements: { sql: string; bind?: unknown[] }[],
): Promise<QueryResult> {
  const state = await runtimeState();
  if (state.runtimeMode !== "server") {
    await sqlite.execScript("BEGIN;");
    try {
      let last: QueryResult | undefined;
      for (const statement of statements) {
        last = await sqlite.exec(statement.sql, statement.bind);
      }
      await sqlite.execScript("COMMIT;");
      return last ?? emptyResult();
    } catch (error) {
      await sqlite.execScript("ROLLBACK;").catch(() => undefined);
      throw error;
    }
  }
  return serverAdminExec({ batch: statements });
}
