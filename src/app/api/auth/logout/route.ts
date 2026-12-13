import { NextResponse } from "next/server";
import { revokeSession, SESSION_COOKIE, clearCookieHeader } from "@/server/auth";
import { ensureSystemTables } from "@/server/db";
import { getDbForRequest } from "@/server/connection";
import { verifyJwt } from "@/lib/crypto/hash-engine";
import { getAuthSecret } from "@/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const db = getDbForRequest(request);
  await ensureSystemTables(db);
  const authorization = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const cookieToken = (request.headers.get("cookie") || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  const token = authorization ? decodeURIComponent(authorization) : cookieToken ? decodeURIComponent(cookieToken) : "";
  if (token) {
    const secret = await getAuthSecret(db);
    const verification = await verifyJwt(token, secret).catch(() => null);
    if (verification?.valid && verification.payload?.jti) {
      await revokeSession(db, verification.payload.jti).catch(() => undefined);
    }
  }
  const response = NextResponse.json({ ok: true });
  response.headers.set("set-cookie", clearCookieHeader());
  return response;
}
