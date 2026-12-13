import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/auth";
import { ensureSystemTables, getServerDb } from "@/server/db";
import { jsonError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await requireAdmin(request).catch(() => null);
  if (!admin) return jsonError(401, "unauthorized", "Admin sign-in required.");
  const { id } = await context.params;
  const db = getServerDb();
  await ensureSystemTables(db);
  await db.exec(`UPDATE "_bs_api_tokens" SET "revoked_at" = ? WHERE "id" = ? AND "revoked_at" IS NULL`, [
    new Date().toISOString(),
    id,
  ]);
  return NextResponse.json({ ok: true });
}
