import { NextResponse } from "next/server";
import { getServerDb, getServerDbConfig } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const config = getServerDbConfig();
  try {
    await getServerDb().exec("SELECT 1 AS ok");
    return NextResponse.json({ ok: true, driver: config.driver, time: new Date().toISOString() });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        driver: config.driver,
        error: error instanceof Error ? error.message : String(error),
      },
      { status: 503 },
    );
  }
}
