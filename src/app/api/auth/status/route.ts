import { NextResponse } from "next/server";
import { countAdmins } from "@/server/auth";
import { ensureSystemTables } from "@/server/db";
import { getDbForRequest } from "@/server/connection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const db = getDbForRequest(request);
  await ensureSystemTables(db);
  const admins = await countAdmins(db);
  return NextResponse.json({ hasAdmin: admins > 0 });
}
