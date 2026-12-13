import { NextResponse } from "next/server";
import { sha256Hex, signJwt } from "@/lib/crypto/hash-engine";
import { executeMockRequest } from "@/lib/engine/request-executor";
import { getAuthSecret, getSessionUser, SESSION_COOKIE } from "@/server/auth";
import { ensureSystemTables, getMetaRecord, type ServerDb } from "@/server/db";
import { getDbForRequest } from "@/server/connection";
import { PUBLIC_CORS_HEADERS } from "@/server/http";
import type { HttpMethod, WorkspaceMeta } from "@/types/studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };

async function translateAuthorization(request: Request, db: ServerDb): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  const secret = await getAuthSecret(db);
  const authorization = headers.authorization || "";

  const mint = (claims: { id: number; name: string; role: string; email: string }) =>
    signJwt(
      { sub: String(claims.id), id: claims.id, name: claims.name, role: claims.role, email: claims.email },
      secret,
      { expiresInSeconds: 60 },
    );

  if (/^Bearer\s+bsat_/i.test(authorization)) {
    const rawToken = authorization.replace(/^Bearer\s+/i, "").trim();
    const tokenHash = await sha256Hex(rawToken);
    const found = await db.exec(
      `SELECT * FROM "_bs_api_tokens" WHERE "token_hash" = ? AND "revoked_at" IS NULL LIMIT 1`,
      [tokenHash],
    );
    const row = found.rows[0] as
      | { id: string; name: string | null; role: string; user_id: string | null }
      | undefined;
    if (row) {
      await db
        .exec(`UPDATE "_bs_api_tokens" SET "last_used_at" = ? WHERE "id" = ?`, [new Date().toISOString(), row.id])
        .catch(() => undefined);
      headers.authorization = `Bearer ${await mint({
        id: row.user_id ? Number(row.user_id) || 0 : 0,
        name: row.name || "API token",
        role: String(row.role),
        email: "",
      })}`;
    }
    return headers;
  }

  if (!authorization) {
    const cookieToken = (headers.cookie || "")
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
      ?.slice(SESSION_COOKIE.length + 1);
    if (cookieToken) {
      const user = await getSessionUser(decodeURIComponent(cookieToken), db).catch(() => null);
      if (user) {
        headers.authorization = `Bearer ${await mint({
          id: user.id,
          name: user.name,
          role: user.role,
          email: user.email,
        })}`;
      }
    }
  }
  return headers;
}

async function handleInner(request: Request, context: RouteContext): Promise<NextResponse> {
  const segments = (await context.params).path || [];
  const path = `/${segments.join("/")}`;
  const db = getDbForRequest(request);
  await ensureSystemTables(db);
  const meta = await getMetaRecord<WorkspaceMeta>(db, "workspace");
  if (!meta) {
    return NextResponse.json(
      { error: { code: "route_not_found", message: "No workspace design is stored on this server yet." } },
      { status: 404, headers: PUBLIC_CORS_HEADERS },
    );
  }

  const headers = await translateAuthorization(request, db);
  let body: unknown;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const text = await request.text().catch(() => "");
    if (text) {
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        body = text;
      }
    }
  }

  const secret = await getAuthSecret(db);
  const result = await executeMockRequest(
    { method: request.method as HttpMethod, path, headers, body },
    {
      db,
      tables: meta.tables,
      routes: meta.routes,
      policies: meta.policies,
      actors: meta.actors,
      authSettings: { ...(meta.authSettings || {}), jwtSecret: secret },
    },
  );

  const envelope = {
    trace: result.trace.slice(-50),
    sql: result.sql.slice(-50),
    mutated: result.mutated,
    durationMs: result.durationMs,
  };
  // Studio calls add ?__bs_envelope=1 and get the executor trace/sql back in
  // the body; public clients get the clean REST body. (The envelope cannot
  // ride in a header — Node rejects its size/characters.)
  const wantsEnvelope = new URL(request.url).searchParams.get("__bs_envelope") === "1";
  const payload = wantsEnvelope
    ? { data: result.body ?? null, __bs: envelope }
    : (result.body ?? null);
  return new NextResponse(JSON.stringify(payload), {
    status: result.status,
    headers: {
      ...PUBLIC_CORS_HEADERS,
      ...result.headers,
      "content-type": "application/json; charset=utf-8",
    },
  });
}

async function handle(request: Request, context: RouteContext): Promise<NextResponse> {
  try {
    return await handleInner(request, context);
  } catch (error) {
    console.error("[catchall] failed", request.method, request.url, error);
    return NextResponse.json(
      { error: { code: "internal_error", message: error instanceof Error ? error.message : String(error) } },
      { status: 500, headers: PUBLIC_CORS_HEADERS },
    );
  }
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: PUBLIC_CORS_HEADERS });
}
