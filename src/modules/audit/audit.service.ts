import type { ActorType, Prisma } from "@prisma/client";
import { isRootClient, prisma, type Db, type Tx } from "@/database/client";
import { sha256Hex } from "@/lib/crypto";
import { stableStringify, toJsonSafe } from "@/lib/serialize";

/**
 * Tamper-evident audit log.
 * Each record stores hash = SHA-256(prevHash | canonical(record)); the table itself is append-only
 * (database triggers). Writes are serialized with a transaction-scoped advisory lock so the chain
 * stays linear under concurrency.
 */
export const AUDIT_GENESIS_HASH = "0".repeat(64);
const AUDIT_LOCK_KEY = 727_274_001;

export interface RequestContext {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface AuditInput {
  actorType: ActorType;
  actorId?: string | null;
  actorLabel?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  context?: RequestContext;
}

const REDACT_KEYS = /^(password|passwordhash|token|secret|code|otp|documentnumber|iban|mfasecret.*|cvv|pan)$/i;

function sanitizeMetadata(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[Truncated]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitizeMetadata(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACT_KEYS.test(k) ? "[REDACTED]" : sanitizeMetadata(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 2000) return `${value.slice(0, 2000)}…`;
  return value;
}

function canonicalRecord(r: {
  actorType: string;
  actorId: string | null;
  actorLabel: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: unknown;
  createdAt: Date;
}): string {
  return stableStringify({
    actorType: r.actorType,
    actorId: r.actorId,
    actorLabel: r.actorLabel,
    action: r.action,
    entityType: r.entityType,
    entityId: r.entityId,
    metadata: r.metadata ?? {},
    createdAt: r.createdAt.toISOString(),
  });
}

export async function recordAudit(db: Db, input: AuditInput): Promise<void> {
  if (isRootClient(db)) {
    await db.$transaction((tx) => recordAudit(tx, input));
    return;
  }
  const tx = db as Tx;
  await tx.$queryRawUnsafe(`SELECT pg_advisory_xact_lock(${AUDIT_LOCK_KEY})::text AS locked`);
  const last = await tx.auditLog.findFirst({ orderBy: { id: "desc" }, select: { hash: true } });
  const prevHash = last?.hash ?? AUDIT_GENESIS_HASH;
  const createdAt = new Date();
  const metadata = toJsonSafe(sanitizeMetadata(input.metadata ?? {})) as Prisma.InputJsonValue;
  const record = {
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    actorLabel: input.actorLabel ?? null,
    action: input.action,
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
    metadata,
    createdAt,
  };
  const hash = sha256Hex(`${prevHash}|${canonicalRecord(record)}`);
  await tx.auditLog.create({
    data: {
      ...record,
      ipAddress: input.context?.ip ?? null,
      userAgent: input.context?.userAgent?.slice(0, 300) ?? null,
      requestId: input.context?.requestId ?? null,
      prevHash,
      hash,
    },
  });
}

export interface AuditChainResult {
  ok: boolean;
  checked: number;
  brokenAtId?: string;
  reason?: "prev_hash_mismatch" | "hash_mismatch";
}

/** Recomputes the full hash chain. Any edit, deletion or reordering breaks verification. */
export async function verifyAuditChain(db: Db = prisma): Promise<AuditChainResult> {
  let prev = AUDIT_GENESIS_HASH;
  let cursor: bigint | undefined;
  let checked = 0;
  for (;;) {
    const rows = await db.auditLog.findMany({
      where: cursor !== undefined ? { id: { gt: cursor } } : undefined,
      orderBy: { id: "asc" },
      take: 1000,
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      if (row.prevHash !== prev) return { ok: false, checked, brokenAtId: row.id.toString(), reason: "prev_hash_mismatch" };
      const expected = sha256Hex(`${prev}|${canonicalRecord(row)}`);
      if (expected !== row.hash) return { ok: false, checked, brokenAtId: row.id.toString(), reason: "hash_mismatch" };
      prev = row.hash;
      cursor = row.id;
      checked++;
    }
  }
  return { ok: true, checked };
}
