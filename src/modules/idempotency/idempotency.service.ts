import type { Prisma } from "@prisma/client";
import { isUniqueViolation, prisma } from "@/database/client";
import { AppError } from "@/lib/errors";
import { sha256Hex } from "@/lib/crypto";
import { stableStringify, toJsonSafe } from "@/lib/serialize";

/**
 * HTTP-level idempotency (Idempotency-Key header). A repeated request with the same key and body
 * returns the original response; the same key with a different body is rejected.
 * Financial services additionally enforce uniqueness on their own idempotency columns, so
 * duplicate processing is impossible even if this layer were bypassed.
 */
const KEY_PATTERN = /^[A-Za-z0-9_\-:.]{8,128}$/;
const TTL_MS = 24 * 60 * 60 * 1000;

export interface IdempotentResult<T> {
  status: number;
  body: T;
  replayed: boolean;
}

export async function withIdempotency<T>(
  options: { scope: string; actorId: string; key: string | null; request: unknown; required?: boolean },
  fn: () => Promise<{ status: number; body: T }>,
): Promise<IdempotentResult<T>> {
  const { scope, actorId, key } = options;
  if (!key) {
    if (options.required) throw new AppError("VALIDATION_ERROR", "Idempotency-Key header is required");
    return { ...(await fn()), replayed: false };
  }
  if (!KEY_PATTERN.test(key)) throw new AppError("VALIDATION_ERROR", "Invalid Idempotency-Key format");

  const requestHash = sha256Hex(stableStringify(options.request ?? null));
  try {
    await prisma.idempotencyRecord.create({
      data: { scope, actorId, key, requestHash, expiresAt: new Date(Date.now() + TTL_MS) },
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await prisma.idempotencyRecord.findUnique({ where: { scope_actorId_key: { scope, actorId, key } } });
    if (!existing) throw new AppError("CONFLICT", "Please retry the request");
    if (existing.requestHash !== requestHash) {
      throw new AppError("IDEMPOTENCY_CONFLICT", "This Idempotency-Key was already used with a different request");
    }
    if (existing.status === "COMPLETED" && existing.responseStatus) {
      return { status: existing.responseStatus, body: existing.responseBody as T, replayed: true };
    }
    throw new AppError("CONFLICT", "A request with this Idempotency-Key is still being processed");
  }

  try {
    const result = await fn();
    await prisma.idempotencyRecord.update({
      where: { scope_actorId_key: { scope, actorId, key } },
      data: {
        status: "COMPLETED",
        responseStatus: result.status,
        responseBody: toJsonSafe(result.body) as Prisma.InputJsonValue,
      },
    });
    return { ...result, replayed: false };
  } catch (error) {
    // Failed requests may be retried with the same key.
    await prisma.idempotencyRecord.delete({ where: { scope_actorId_key: { scope, actorId, key } } }).catch(() => undefined);
    throw error;
  }
}

export async function purgeExpiredIdempotencyRecords(): Promise<number> {
  const result = await prisma.idempotencyRecord.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return result.count;
}
