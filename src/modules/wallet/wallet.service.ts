import type { Currency } from "@prisma/client";
import { prisma, type Db, type Tx } from "@/database/client";
import { AppError } from "@/lib/errors";
import { getSetting } from "@/modules/settings/settings.service";
import { startOfBusinessDay, startOfBusinessMonth } from "@/lib/time";
import { lockLedgerAccounts } from "@/modules/ledger/ledger.service";

/** Each wallet is backed by a customer liability ledger account (balance = what we owe the customer). */
export async function createCustomerWallets(tx: Tx, userId: string): Promise<void> {
  for (const currency of ["IQD", "USD"] as const) {
    const account = await tx.ledgerAccount.create({
      data: {
        code: `WALLET:${userId}:${currency}`,
        name: `Customer wallet ${currency}`,
        type: "LIABILITY",
        purpose: "CUSTOMER_WALLET",
        currency,
        normalBalance: "CREDIT",
        allowNegative: false,
      },
    });
    await tx.wallet.create({ data: { userId, currency, ledgerAccountId: account.id } });
  }
}

export async function getWalletForUser(db: Db, userId: string, currency: Currency) {
  const wallet = await db.wallet.findUnique({
    where: { userId_currency: { userId, currency } },
    include: { ledgerAccount: { select: { id: true, balanceMinor: true } } },
  });
  if (!wallet) throw new AppError("NOT_FOUND", "Wallet not found");
  return wallet;
}

export function assertWalletActive(wallet: { status: string }): void {
  if (wallet.status !== "ACTIVE") throw new AppError("INVALID_STATE", "This wallet is not active");
}

export interface WalletSummary {
  id: string;
  currency: Currency;
  status: string;
  availableMinor: bigint;
  onHoldMinor: bigint;
  pendingIncomingMinor: bigint;
}

/** Available balance = ledger balance (holds are already moved to clearing accounts). */
export async function getWalletSummaries(userId: string): Promise<WalletSummary[]> {
  const wallets = await prisma.wallet.findMany({
    where: { userId },
    include: { ledgerAccount: { select: { balanceMinor: true } } },
    orderBy: { currency: "asc" },
  });
  const pending = await prisma.paymentTransaction.groupBy({
    by: ["walletId", "direction"],
    where: { userId, status: { in: ["PENDING", "PROCESSING"] } },
    _sum: { amountMinor: true, feeMinor: true },
  });
  return wallets.map((w) => {
    const out = pending.find((p) => p.walletId === w.id && p.direction === "OUT");
    const inc = pending.find((p) => p.walletId === w.id && p.direction === "IN");
    return {
      id: w.id,
      currency: w.currency,
      status: w.status,
      availableMinor: w.ledgerAccount.balanceMinor,
      onHoldMinor: (out?._sum.amountMinor ?? 0n) + (out?._sum.feeMinor ?? 0n),
      pendingIncomingMinor: inc?._sum.amountMinor ?? 0n,
    };
  });
}

// ───────────────────────── Limits ─────────────────────────

async function sumOutgoing(db: Db, userId: string, currency: Currency, since: Date): Promise<bigint> {
  const result = await db.paymentTransaction.aggregate({
    where: {
      userId,
      currency,
      direction: "OUT",
      category: { in: ["TRANSFER", "WITHDRAWAL"] },
      status: { in: ["PENDING", "PROCESSING", "COMPLETED"] },
      createdAt: { gte: since },
    },
    _sum: { amountMinor: true },
  });
  return result._sum.amountMinor ?? 0n;
}

/**
 * Checks configurable per-transaction / daily / monthly limits.
 * Call inside the posting transaction after locking the wallet's ledger account so concurrent
 * requests for the same wallet are serialized (no limit bypass by racing).
 */
export async function assertOutgoingWithinLimits(tx: Tx, input: { userId: string; currency: Currency; amountMinor: bigint; walletLedgerAccountId: string }): Promise<void> {
  await lockLedgerAccounts(tx, [input.walletLedgerAccountId]);
  const limits = (await getSetting("limits", tx))[input.currency];
  if (input.amountMinor < limits.minTransactionMinor) {
    throw new AppError("LIMIT_EXCEEDED", "Amount is below the minimum", { limit: "minimum", value: limits.minTransactionMinor.toString() });
  }
  if (input.amountMinor > limits.perTransactionMaxMinor) {
    throw new AppError("LIMIT_EXCEEDED", "Amount exceeds the per-transaction limit", { limit: "perTransaction", value: limits.perTransactionMaxMinor.toString() });
  }
  const daily = await sumOutgoing(tx, input.userId, input.currency, startOfBusinessDay());
  if (daily + input.amountMinor > limits.dailyOutgoingMaxMinor) {
    throw new AppError("LIMIT_EXCEEDED", "Daily limit exceeded", { limit: "daily", value: limits.dailyOutgoingMaxMinor.toString() });
  }
  const monthly = await sumOutgoing(tx, input.userId, input.currency, startOfBusinessMonth());
  if (monthly + input.amountMinor > limits.monthlyOutgoingMaxMinor) {
    throw new AppError("LIMIT_EXCEEDED", "Monthly limit exceeded", { limit: "monthly", value: limits.monthlyOutgoingMaxMinor.toString() });
  }
}

export async function assertDepositWithinLimits(db: Db, input: { currency: Currency; amountMinor: bigint; currentBalanceMinor: bigint }): Promise<void> {
  const limits = (await getSetting("limits", db))[input.currency];
  if (input.amountMinor < limits.minTransactionMinor) {
    throw new AppError("LIMIT_EXCEEDED", "Amount is below the minimum", { limit: "minimum", value: limits.minTransactionMinor.toString() });
  }
  if (input.amountMinor > limits.depositPerTransactionMaxMinor) {
    throw new AppError("LIMIT_EXCEEDED", "Amount exceeds the deposit limit", { limit: "deposit", value: limits.depositPerTransactionMaxMinor.toString() });
  }
  await assertBalanceCap(db, { currency: input.currency, currentBalanceMinor: input.currentBalanceMinor, incomingMinor: input.amountMinor });
}

export async function assertBalanceCap(db: Db, input: { currency: Currency; currentBalanceMinor: bigint; incomingMinor: bigint }): Promise<void> {
  const limits = (await getSetting("limits", db))[input.currency];
  if (input.currentBalanceMinor + input.incomingMinor > limits.maxBalanceMinor) {
    throw new AppError("LIMIT_EXCEEDED", "This would exceed the maximum wallet balance", { limit: "maxBalance", value: limits.maxBalanceMinor.toString() });
  }
}
