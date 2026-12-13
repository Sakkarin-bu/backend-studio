import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/server/auth";
import { ensureSystemTables, getServerDb } from "@/server/db";
import { jsonError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const db = getServerDb();
  await ensureSystemTables(db);
  const user = await getUserFromRequest(request).catch(() => null);
  if (!user) return jsonError(401, "unauthorized", "Sign in required.");
  return NextResponse.json({ user });
}
