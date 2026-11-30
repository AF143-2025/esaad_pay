import { prisma } from "@/database/client";
import { AppError } from "@/lib/errors";

/**
 * Fixed-window rate limiter backed by PostgreSQL (works across multiple app instances
 * without extra infrastructure). One atomic upsert per check.
 */
export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  retryAfterSec: number;
}

export async function checkRateLimit(key: string, limit: number, windowSec: number): Promise<RateLimitResult> {
  const rows = await prisma.$queryRaw<Array<{ count: number; expiresAt: Date }>>`
    INSERT INTO "rate_limit_buckets" ("key", "count", "windowStart", "expiresAt")
    VALUES (${key}, 1, now(), now() + make_interval(secs => ${windowSec}))
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "rate_limit_buckets"."expiresAt" <= now() THEN 1 ELSE "rate_limit_buckets"."count" + 1 END,
      "windowStart" = CASE WHEN "rate_limit_buckets"."expiresAt" <= now() THEN now() ELSE "rate_limit_buckets"."windowStart" END,
      "expiresAt" = CASE WHEN "rate_limit_buckets"."expiresAt" <= now() THEN now() + make_interval(secs => ${windowSec}) ELSE "rate_limit_buckets"."expiresAt" END
    RETURNING "count", "expiresAt"`;
  const row = rows[0];
  const count = Number(row.count);
  const retryAfterSec = Math.max(1, Math.ceil((new Date(row.expiresAt).getTime() - Date.now()) / 1000));
  return { allowed: count <= limit, count, limit, retryAfterSec };
}

export async function enforceRateLimit(key: string, limit: number, windowSec: number, message?: string): Promise<void> {
  const result = await checkRateLimit(key, limit, windowSec);
  if (!result.allowed) {
    throw new AppError("RATE_LIMITED", message ?? "Too many requests. Please try again later.", {
      retryAfterSec: result.retryAfterSec,
    });
  }
}

/** Housekeeping: delete expired buckets (run periodically, e.g. from a cron job). */
export async function purgeExpiredRateLimits(): Promise<number> {
  const result = await prisma.rateLimitBucket.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return result.count;
}
