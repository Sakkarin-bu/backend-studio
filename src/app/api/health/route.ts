import { NextResponse } from "next/server";
import { getDbForRequest } from "@/server/connection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const db = getDbForRequest(request);
  try {
    await db.exec("SELECT 1 AS ok");
    return NextResponse.json({ ok: true, driver: db.driver, time: new Date().toISOString() });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        driver: db.driver,
        error: error instanceof Error ? error.message : String(error),
      },
      { status: 503 },
    );
  }
}
