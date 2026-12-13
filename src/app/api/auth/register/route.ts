import { NextResponse } from "next/server";
import {
  clientIp,
  countAdmins,
  createServerUser,
  findUserByEmail,
  hashServerPassword,
  rateLimited,
  requireAdmin,
  toServerUser,
} from "@/server/auth";
import { ensureSystemTables } from "@/server/db";
import { getDbForRequest } from "@/server/connection";
import { jsonError, parseJsonBody } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_ROLES = new Set(["admin", "user", "moderator", "guest"]);

export async function POST(request: Request) {
  const db = getDbForRequest(request);
  await ensureSystemTables(db);
  const body = await parseJsonBody<{ name?: string; email?: string; password?: string; role?: string }>(request);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : email.split("@")[0];
  if (rateLimited(`register:${clientIp(request)}:${email}`, 30)) {
    return jsonError(429, "rate_limited", "Too many registration attempts. Try again shortly.");
  }
  if (!email.includes("@") || password.length < 8) {
    return jsonError(400, "invalid_input", "A valid email and a password of at least 8 characters are required.");
  }

  const admins = await countAdmins(db);
  let role = "user";
  if (admins === 0) {
    role = "admin";
  } else {
    const caller = await requireAdmin(request, getDbForRequest(request)).catch(() => null);
    if (!caller) {
      return jsonError(403, "registration_closed", "Registration is closed. Ask an admin to create your account.");
    }
    role = body.role && VALID_ROLES.has(body.role) ? body.role : "user";
  }

  if (await findUserByEmail(db, email)) {
    return jsonError(409, "email_taken", "An account with this email already exists.");
  }
  const passwordHash = await hashServerPassword(password);
  const created = await createServerUser(db, { email, name, passwordHash, role });
  return NextResponse.json({ user: toServerUser(created) }, { status: 201 });
}
