import {
  Prisma,
  type ActorType,
  type Currency,
  type EntryDirection,
  type LedgerAccountPurpose,
  type LedgerAccountType,
  type LedgerTransactionKind,
} from "@prisma/client";
import { prisma, type Db, type Tx } from "@/database/client";
import { AppError } from "@/lib/errors";
import { generateReference } from "@/lib/ids";

/**
 * Immutable double-entry ledger.
 *
 * - Every posting has ≥ 2 lines, positive integer amounts (minor units) and Σdebits = Σcredits.
 * - Affected ledger accounts are locked (SELECT … FOR UPDATE, ordered by id to avoid deadlocks),
 *   new balances are computed, and non-negative accounts (customer wallets, clearing) are enforced.
 * - Postings are idempotent by `idempotencyKey` (unique), so retries can never double-post.
 * - The database independently enforces balance, immutability and "no balance edits outside a
 *   posting" with triggers (prisma/migrations/*_ledger_integrity).
 */
export interface PostingLine {
  accountId: string;
  direction: EntryDirection;
  amountMinor: bigint;
}

export interface PostingInput {
  idempotencyKey: string;
  kind: LedgerTransactionKind;
  currency: Currency;
  description: string;
  lines: PostingLine[];
  paymentTransactionId?: string | null;
  approvalRequestId?: string | null;
  createdByType: ActorType;
  createdById?: string | null;
  metadata?: Record<string, unknown>;
}

export function validatePostingLines(lines: PostingLine[]): void {
  if (lines.length < 2) throw new AppError("VALIDATION_ERROR", "A ledger posting needs at least two lines");
  let debits = 0n;
  let credits = 0n;
  for (const line of lines) {
    if (typeof line.amountMinor !== "bigint" || line.amountMinor <= 0n) {
      throw new AppError("VALIDATION_ERROR", "Ledger amounts must be positive integers in minor units");
    }
    if (line.direction === "DEBIT") debits += line.amountMinor;
    else credits += line.amountMinor;
  }
  if (debits !== credits) {
    throw new AppError("VALIDATION_ERROR", "Ledger posting is not balanced", { debits: debits.toString(), credits: credits.toString() });
  }
}

/** Change in an account's natural balance for one entry. */
export function balanceDelta(normalBalance: EntryDirection, direction: EntryDirection, amountMinor: bigint): bigint {
  return normalBalance === direction ? amountMinor : -amountMinor;
}

interface LockedAccount {
  id: string;
  code: string;
  currency: string;
  balanceMinor: bigint;
  normalBalance: EntryDirection;
  allowNegative: boolean;
}

export async function lockLedgerAccounts(tx: Tx, accountIds: string[]): Promise<LockedAccount[]> {
  const ids = [...new Set(accountIds)].sort();
  if (ids.length === 0) return [];
  const rows = await tx.$queryRaw<LockedAccount[]>`
    SELECT "id", "code", "currency"::text AS "currency", "balanceMinor", "normalBalance"::text AS "normalBalance", "allowNegative"
    FROM "ledger_accounts"
    WHERE "id" IN (${Prisma.join(ids)})
    ORDER BY "id"
    FOR UPDATE`;
  if (rows.length !== ids.length) throw new AppError("INTERNAL_ERROR", "Ledger account not found");
  return rows.map((r) => ({ ...r, balanceMinor: BigInt(r.balanceMinor) }));
}

export async function postLedgerTransaction(tx: Tx, input: PostingInput) {
  validatePostingLines(input.lines);

  const existing = await tx.ledgerTransaction.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return { ledgerTransaction: existing, duplicate: true as const };

  const accounts = await lockLedgerAccounts(tx, input.lines.map((l) => l.accountId));
  const state = new Map(accounts.map((a) => [a.id, { ...a }]));
  for (const account of accounts) {
    if (account.currency !== input.currency) {
      throw new AppError("INTERNAL_ERROR", `Currency mismatch on ledger account ${account.code}`);
    }
  }

  const entries = input.lines.map((line) => {
    const account = state.get(line.accountId)!;
    account.balanceMinor += balanceDelta(account.normalBalance, line.direction, line.amountMinor);
    if (!account.allowNegative && account.balanceMinor < 0n) {
      throw new AppError("INSUFFICIENT_FUNDS", "Insufficient available balance", { account: account.code });
    }
    return {
      ledgerAccountId: line.accountId,
      direction: line.direction,
      amountMinor: line.amountMinor,
      currency: input.currency,
      balanceAfterMinor: account.balanceMinor,
    };
  });

  // Transaction-local flag checked by the ledger_accounts guard trigger.
  await tx.$queryRawUnsafe(`SELECT set_config('esaad.ledger_posting', 'on', true) AS flag`);

  const ledgerTransaction = await tx.ledgerTransaction.create({
    data: {
      reference: generateReference("LT"),
      idempotencyKey: input.idempotencyKey,
      kind: input.kind,
      currency: input.currency,
      description: input.description.slice(0, 240),
      paymentTransactionId: input.paymentTransactionId ?? null,
      approvalRequestId: input.approvalRequestId ?? null,
      createdByType: input.createdByType,
      createdById: input.createdById ?? null,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
  await tx.ledgerEntry.createMany({
    data: entries.map((e) => ({ ...e, ledgerTransactionId: ledgerTransaction.id })),
  });
  for (const account of state.values()) {
    await tx.ledgerAccount.update({
      where: { id: account.id },
      data: { balanceMinor: account.balanceMinor, version: { increment: 1 } },
    });
  }
  await tx.$queryRawUnsafe(`SELECT set_config('esaad.ledger_posting', 'off', true) AS flag`);
  return { ledgerTransaction, duplicate: false as const };
}

// ───────────────────────── System accounts ─────────────────────────

export const SYSTEM_ACCOUNTS: Array<{
  purpose: LedgerAccountPurpose;
  type: LedgerAccountType;
  normalBalance: EntryDirection;
  allowNegative: boolean;
  name: string;
}> = [
  { purpose: "PARTNER_SETTLEMENT", type: "ASSET", normalBalance: "DEBIT", allowNegative: true, name: "Funds held at licensed partner (safeguarding)" },
  { purpose: "WITHDRAWAL_CLEARING", type: "LIABILITY", normalBalance: "CREDIT", allowNegative: false, name: "Withdrawals in flight" },
  { purpose: "CARD_AUTH_CLEARING", type: "LIABILITY", normalBalance: "CREDIT", allowNegative: false, name: "Card authorizations on hold" },
  { purpose: "FEE_REVENUE", type: "REVENUE", normalBalance: "CREDIT", allowNegative: true, name: "Fee revenue" },
  { purpose: "OPERATIONAL_ADJUSTMENTS", type: "EXPENSE", normalBalance: "DEBIT", allowNegative: true, name: "Approved operational adjustments" },
  { purpose: "SUSPENSE", type: "LIABILITY", normalBalance: "CREDIT", allowNegative: true, name: "Suspense (unmatched items)" },
];

export function systemAccountCode(purpose: LedgerAccountPurpose, currency: Currency): string {
  return `SYS:${purpose}:${currency}`;
}

export async function getSystemAccountId(db: Db, purpose: LedgerAccountPurpose, currency: Currency): Promise<string> {
  const code = systemAccountCode(purpose, currency);
  const account = await db.ledgerAccount.findUnique({ where: { code }, select: { id: true } });
  if (!account) throw new AppError("INTERNAL_ERROR", `System ledger account ${code} is missing — run "npm run db:bootstrap"`);
  return account.id;
}

export async function ensureSystemAccounts(db: Db): Promise<void> {
  for (const currency of ["IQD", "USD"] as const) {
    for (const def of SYSTEM_ACCOUNTS) {
      const code = systemAccountCode(def.purpose, currency);
      const exists = await db.ledgerAccount.findUnique({ where: { code }, select: { id: true } });
      if (!exists) {
        await db.ledgerAccount.create({
          data: { code, name: `${def.name} (${currency})`, type: def.type, purpose: def.purpose, currency, normalBalance: def.normalBalance, allowNegative: def.allowNegative },
        });
      }
    }
  }
}

// ───────────────────────── Integrity checks ─────────────────────────

export interface LedgerIntegrityReport {
  ok: boolean;
  checkedAt: string;
  totals: Array<{ currency: string; debits: bigint; credits: bigint; balanced: boolean }>;
  balanceMismatches: Array<{ id: string; code: string; cached: bigint; computed: bigint }>;
  unbalancedTransactions: string[];
  equation: Array<{ currency: string; debitNormal: bigint; creditNormal: bigint; balanced: boolean }>;
}

export async function checkLedgerIntegrity(db: Db = prisma): Promise<LedgerIntegrityReport> {
  const totals = await db.$queryRaw<Array<{ currency: string; debits: bigint; credits: bigint }>>`
    SELECT "currency"::text AS "currency",
      COALESCE(SUM(CASE WHEN "direction" = 'DEBIT' THEN "amountMinor" ELSE 0 END), 0)::bigint AS "debits",
      COALESCE(SUM(CASE WHEN "direction" = 'CREDIT' THEN "amountMinor" ELSE 0 END), 0)::bigint AS "credits"
    FROM "ledger_entries" GROUP BY "currency" ORDER BY "currency"`;

  const balanceMismatches = await db.$queryRaw<Array<{ id: string; code: string; cached: bigint; computed: bigint }>>`
    SELECT a."id", a."code", a."balanceMinor" AS "cached",
      COALESCE(SUM(CASE WHEN e."direction" = a."normalBalance" THEN e."amountMinor" ELSE -e."amountMinor" END), 0)::bigint AS "computed"
    FROM "ledger_accounts" a
    LEFT JOIN "ledger_entries" e ON e."ledgerAccountId" = a."id"
    GROUP BY a."id"
    HAVING a."balanceMinor" <> COALESCE(SUM(CASE WHEN e."direction" = a."normalBalance" THEN e."amountMinor" ELSE -e."amountMinor" END), 0)
    LIMIT 100`;

  const unbalanced = await db.$queryRaw<Array<{ id: string }>>`
    SELECT "ledgerTransactionId" AS "id" FROM "ledger_entries"
    GROUP BY "ledgerTransactionId", "currency"
    HAVING SUM(CASE WHEN "direction" = 'DEBIT' THEN "amountMinor" ELSE -"amountMinor" END) <> 0
    LIMIT 100`;

  const equation = await db.$queryRaw<Array<{ currency: string; debitNormal: bigint; creditNormal: bigint }>>`
    SELECT "currency"::text AS "currency",
      COALESCE(SUM(CASE WHEN "normalBalance" = 'DEBIT' THEN "balanceMinor" ELSE 0 END), 0)::bigint AS "debitNormal",
      COALESCE(SUM(CASE WHEN "normalBalance" = 'CREDIT' THEN "balanceMinor" ELSE 0 END), 0)::bigint AS "creditNormal"
    FROM "ledger_accounts" GROUP BY "currency" ORDER BY "currency"`;

  const totalsOut = totals.map((t) => ({ currency: t.currency, debits: BigInt(t.debits), credits: BigInt(t.credits), balanced: BigInt(t.debits) === BigInt(t.credits) }));
  const equationOut = equation.map((e) => ({ currency: e.currency, debitNormal: BigInt(e.debitNormal), creditNormal: BigInt(e.creditNormal), balanced: BigInt(e.debitNormal) === BigInt(e.creditNormal) }));
  const mismatches = balanceMismatches.map((m) => ({ ...m, cached: BigInt(m.cached), computed: BigInt(m.computed) }));
  return {
    ok: totalsOut.every((t) => t.balanced) && mismatches.length === 0 && unbalanced.length === 0 && equationOut.every((e) => e.balanced),
    checkedAt: new Date().toISOString(),
    totals: totalsOut,
    balanceMismatches: mismatches,
    unbalancedTransactions: unbalanced.map((u) => u.id),
    equation: equationOut,
  };
}
