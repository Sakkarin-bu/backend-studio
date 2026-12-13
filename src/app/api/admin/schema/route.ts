import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/auth";
import { getDbForRequest } from "@/server/connection";
import { listPhysicalSchema } from "@/server/schema-introspect";
import { jsonError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Physical schema of the connected database (admin only) for studio sync. */
export async function GET(request: Request) {
  const db = getDbForRequest(request);
  const admin = await requireAdmin(request, db).catch(() => null);
  if (!admin) return jsonError(401, "unauthorized", "Admin sign-in required.");
  try {
    const tables = await listPhysicalSchema(db);
    return NextResponse.json({ tables });
  } catch (error) {
    return jsonError(500, "schema_failed", error instanceof Error ? error.message : String(error));
  }
}
