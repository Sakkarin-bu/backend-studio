import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/auth";
import { syncDdl } from "@/server/ddlsync";
import { getDbForRequest } from "@/server/connection";
import { jsonError, parseJsonBody } from "@/server/http";
import type { TableSchema } from "@/types/studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const admin = await requireAdmin(request, getDbForRequest(request)).catch(() => null);
  if (!admin) return jsonError(401, "unauthorized", "Admin sign-in required.");
  const body = await parseJsonBody<{ tables?: TableSchema[] }>(request);
  if (!Array.isArray(body.tables)) {
    return jsonError(422, "invalid_tables", "Body must be { tables: [...] }.");
  }
  try {
    const summary = await syncDdl(getDbForRequest(request), body.tables);
    return NextResponse.json({ ok: true, summary });
  } catch (error) {
    return jsonError(500, "sync_failed", error instanceof Error ? error.message : String(error));
  }
}
