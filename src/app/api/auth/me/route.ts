import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/server/auth";
import { ensureSystemTables } from "@/server/db";
import { getDbForRequest } from "@/server/connection";
import { jsonError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const db = getDbForRequest(request);
  await ensureSystemTables(db);
  const user = await getUserFromRequest(request, getDbForRequest(request)).catch(() => null);
  if (!user) return jsonError(401, "unauthorized", "Sign in required.");
  return NextResponse.json({ user });
}
