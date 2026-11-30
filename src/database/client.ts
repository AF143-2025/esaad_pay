import { Prisma, PrismaClient } from "@prisma/client";
import { sleep } from "@/lib/utils";

const globalForPrisma = globalThis as unknown as { __esaadPrisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.__esaadPrisma ??
  new PrismaClient({
    // Errors still surface as exceptions; the test suite silences Prisma's own console logging.
    log: process.env.LOG_LEVEL === "debug" ? ["query", "warn", "error"] : process.env.NODE_ENV === "test" ? [] : ["warn", "error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.__esaadPrisma = prisma;

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;

export interface TransactionOptions {
  isolationLevel?: Prisma.TransactionIsolationLevel;
  maxRetries?: number;
  timeoutMs?: number;
}

/**
 * Runs `fn` in a database transaction. Financial code locks the affected ledger rows explicitly
 * (SELECT … FOR UPDATE in a deterministic order) under READ COMMITTED, and retries on
 * deadlocks / serialization failures.
 */
export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>, options: TransactionOptions = {}): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: options.isolationLevel ?? Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: options.timeoutMs ?? 20_000,
        maxWait: 10_000,
      });
    } catch (error) {
      if (attempt < maxRetries && isRetryableTransactionError(error)) {
        await sleep(20 * attempt + Math.floor(Math.random() * 40));
        continue;
      }
      throw error;
    }
  }
}

export function isRetryableTransactionError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return true;
  const message = error instanceof Error ? error.message : String(error);
  return /40P01|40001|deadlock detected|could not serialize access/i.test(message);
}

export function isUniqueViolation(error: unknown, field?: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  if (!field) return true;
  return JSON.stringify(error.meta?.target ?? "").includes(field);
}

export function isRootClient(db: Db): db is PrismaClient {
  return typeof (db as PrismaClient).$transaction === "function";
}
