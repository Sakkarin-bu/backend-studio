import { NextResponse } from "next/server";
import {
  clientIp,
  createUserSession,
  findUserByEmail,
  rateLimited,
  sessionCookieHeader,
  toServerUser,
  verifyServerPassword,
} from "@/server/auth";
import { ensureSystemTables } from "@/server/db";
import { getDbForRequest } from "@/server/connection";
import { jsonError, parseJsonBody } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const db = getDbForRequest(request);
  await ensureSystemTables(db);
  const body = await parseJsonBody<{ email?: string; password?: string }>(request);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (rateLimited(`login:${clientIp(request)}:${email}`, 30)) {
    return jsonError(429, "rate_limited", "Too many login attempts. Try again shortly.");
  }
  const generic = () => jsonError(401, "invalid_credentials", "Email or password is incorrect.");

  const user = email ? await findUserByEmail(db, email) : null;
  if (!user || user.disabled_at) return generic();
  const ok = await verifyServerPassword(password, String(user.password_hash));
  if (!ok) return generic();

  const session = await createUserSession(db, user);
  const response = NextResponse.json(
    { user: toServerUser(user), accessToken: session.token, expiresAt: session.expiresAt },
    { status: 200 },
  );
  response.headers.set("set-cookie", sessionCookieHeader(request, session.token));
  return response;
}
