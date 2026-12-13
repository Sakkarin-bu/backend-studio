import { NextResponse } from "next/server";
import { countAdmins } from "@/server/auth";
import { ensureSystemTables, getServerDb } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const db = getServerDb();
  await ensureSystemTables(db);
  const admins = await countAdmins(db);
  return NextResponse.json({ hasAdmin: admins > 0 });
}
