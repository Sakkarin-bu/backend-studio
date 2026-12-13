import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/auth";
import { getDbForRequest } from "@/server/connection";
import { jsonError, parseJsonBody } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin-only SQL execution used by the studio's internal data operations. */
export async function POST(request: Request) {
  const admin = await requireAdmin(request, getDbForRequest(request)).catch(() => null);
  if (!admin) return jsonError(401, "unauthorized", "Admin sign-in required.");
  const body = await parseJsonBody<{
    sql?: string;
    bind?: unknown[];
    script?: string;
    batch?: { sql: string; bind?: unknown[] }[];
  }>(request);
  const db = getDbForRequest(request);
  try {
    if (Array.isArray(body.batch)) {
      const result = await db.execBatch(body.batch);
      return NextResponse.json(result);
    }
    if (typeof body.script === "string" && body.script.trim()) {
      const result = await db.execScript(body.script);
      return NextResponse.json(result);
    }
    if (typeof body.sql === "string" && body.sql.trim()) {
      const result = await db.exec(body.sql, Array.isArray(body.bind) ? body.bind : []);
      return NextResponse.json(result);
    }
    return jsonError(422, "invalid_exec", "Provide { sql, bind? } or { script }.");
  } catch (error) {
    return jsonError(500, "exec_failed", error instanceof Error ? error.message : String(error));
  }
}
