import { NextResponse } from "next/server";
import { requireAdmin } from "@/server/auth";
import { getMetaRecord, putMetaRecord } from "@/server/db";
import { getDbForRequest } from "@/server/connection";
import { jsonError, parseJsonBody } from "@/server/http";
import type { WorkspaceMeta } from "@/types/studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const META_KEY = "workspace";

export async function GET(request: Request) {
  const admin = await requireAdmin(request, getDbForRequest(request)).catch(() => null);
  if (!admin) return jsonError(401, "unauthorized", "Admin sign-in required.");
  const meta = await getMetaRecord<WorkspaceMeta>(getDbForRequest(request), META_KEY);
  if (!meta) return jsonError(404, "meta_not_found", "No workspace design saved on the server yet.");
  return NextResponse.json({ meta });
}

export async function PUT(request: Request) {
  const admin = await requireAdmin(request, getDbForRequest(request)).catch(() => null);
  if (!admin) return jsonError(401, "unauthorized", "Admin sign-in required.");
  const body = await parseJsonBody<{ meta?: WorkspaceMeta }>(request);
  if (!body.meta || !Array.isArray(body.meta.tables)) {
    return jsonError(422, "invalid_meta", "Body must be { meta } with a tables array.");
  }
  await putMetaRecord(getDbForRequest(request), META_KEY, body.meta);
  return NextResponse.json({ ok: true, updatedAt: new Date().toISOString() });
}
