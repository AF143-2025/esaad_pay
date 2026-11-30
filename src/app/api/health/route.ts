import { NextResponse } from "next/server";
import { prisma } from "@/database/client";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/** GET /api/health — liveness/readiness probe (no secrets). */
export async function GET() {
  let envOk = true;
  let providerMode = "unknown";
  try {
    providerMode = getEnv().PAYMENT_PROVIDER_MODE;
  } catch {
    envOk = false;
  }
  let database = "ok";
  try {
    await prisma.$queryRawUnsafe("SELECT 1");
  } catch {
    database = "unavailable";
  }
  const healthy = envOk && database === "ok";
  return NextResponse.json(
    { status: healthy ? "ok" : "degraded", env: envOk ? "ok" : "invalid", database, providerMode, time: new Date().toISOString() },
    { status: healthy ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
