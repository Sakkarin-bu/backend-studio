import { NextResponse } from "next/server";
import { randomHex, sha256Hex } from "@/lib/crypto/hash-engine";
import { requireAdmin } from "@/server/auth";
import { ensureSystemTables } from "@/server/db";
import { getDbForRequest } from "@/server/connection";
import { jsonError, parseJsonBody } from "@/server/http";
import { makeId } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_ROLES = new Set(["admin", "user", "moderator", "guest"]);

export async function GET(request: Request) {
  const admin = await requireAdmin(request, getDbForRequest(request)).catch(() => null);
  if (!admin) return jsonError(401, "unauthorized", "Admin sign-in required.");
  const db = getDbForRequest(request);
  await ensureSystemTables(db);
  const result = await db.exec(
    `SELECT "id", "name", "role", "user_id", "created_at", "last_used_at", "revoked_at" FROM "_bs_api_tokens" ORDER BY "created_at" DESC`,
  );
  return NextResponse.json({ tokens: result.rows });
}

export async function POST(request: Request) {
  const admin = await requireAdmin(request, getDbForRequest(request)).catch(() => null);
  if (!admin) return jsonError(401, "unauthorized", "Admin sign-in required.");
  const body = await parseJsonBody<{ name?: string; role?: string; userId?: string | number }>(request);
  const db = getDbForRequest(request);
  await ensureSystemTables(db);
  const role = body.role && VALID_ROLES.has(body.role) ? body.role : "user";
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "API token";
  const token = `bsat_${randomHex(24)}`;
  const tokenHash = await sha256Hex(token);
  const id = makeId("tok");
  const userId =
    body.userId !== undefined && body.userId !== null && body.userId !== "" ? String(body.userId) : null;
  await db.exec(
    `INSERT INTO "_bs_api_tokens" ("id", "name", "token_hash", "role", "user_id", "created_at", "last_used_at", "revoked_at") VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`,
    [id, name, tokenHash, role, userId, new Date().toISOString()],
  );
  return NextResponse.json({ id, name, role, userId, token }, { status: 201 });
}
