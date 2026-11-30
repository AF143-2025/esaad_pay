import type { Currency } from "@prisma/client";
import { isUniqueViolation, prisma, withTransaction, type Tx } from "@/database/client";
import { AppError } from "@/lib/errors";
import { generateReference } from "@/lib/ids";
import { encryptString } from "@/lib/crypto";
import { isValidIban, maskIban } from "@/lib/iban";
import { calculateFee, formatMoney } from "@/lib/money";
import { assertProviderCapability, getPaymentProvider } from "@/providers/registry";
import { assertCurrencyEnabled, getFeeRule } from "@/modules/settings/settings.service";
import { getSystemAccountId, postLedgerTransaction } from "@/modules/ledger/ledger.service";
import { notifyUser } from "@/modules/notifications/notification.service";
import { evaluateTransactionRules } from "@/modules/compliance/aml.service";
import { assertOutgoingWithinLimits, assertWalletActive, getWalletForUser } from "./wallet.service";

/**
 * Withdrawal to a bank account (IBAN).
 * 1. Funds (+fee) are reserved: wallet → WITHDRAWAL_CLEARING (immediately unavailable).
 * 2. The partner is instructed. 3. A verified webhook settles (clearing → partner settlement + fee
 * revenue) or fails (clearing → wallet, full refund).
 */
export async function createWithdrawal(input: {
  userId: string;
  currency: Currency;
  amountMinor: bigint;
  bankName: string;
  accountHolder: string;
  iban: string;
  idempotencyKey: string;
}) {
  const key = `${input.userId}:${input.idempotencyKey}`;
  const existing = await prisma.withdrawal.findUnique({ where: { idempotencyKey: key } });
  if (existing) return existing;

  // Defence in depth: the API schema validates too, but the service never trusts its caller.
  if (!isValidIban(input.iban, "IQ")) throw new AppError("VALIDATION_ERROR", "Invalid IBAN", { fieldErrors: { iban: ["invalid_iban"] } });
  if (input.amountMinor <= 0n) throw new AppError("VALIDATION_ERROR", "Amount must be positive");

  await assertCurrencyEnabled(input.currency);
  const provider = getPaymentProvider();
  assertProviderCapability(provider, "withdrawals");
  const profile = await prisma.customerProfile.findUniqueOrThrow({ where: { userId: input.userId } });
  const fee = calculateFee(input.amountMinor, await getFeeRule("withdrawal", input.currency), input.currency);

  let withdrawal;
  try {
    withdrawal = await withTransaction(async (tx) => {
      const wallet = await getWalletForUser(tx, input.userId, input.currency);
      assertWalletActive(wallet);
      await assertOutgoingWithinLimits(tx, { userId: input.userId, currency: input.currency, amountMinor: input.amountMinor, walletLedgerAccountId: wallet.ledgerAccountId });
      const destination = { type: "BANK_ACCOUNT" as const, bankName: input.bankName, accountHolder: input.accountHolder, iban: input.iban };
      const w = await tx.withdrawal.create({
        data: {
          reference: generateReference("WD"),
          idempotencyKey: key,
          userId: input.userId,
          walletId: wallet.id,
          amountMinor: input.amountMinor,
          feeMinor: fee,
          currency: input.currency,
          destinationType: "BANK_ACCOUNT",
          destinationEnc: encryptString(JSON.stringify(destination), `withdrawal:${input.userId}`),
          destinationMasked: `${input.bankName} · ${maskIban(input.iban)}`,
          status: "PENDING",
        },
      });
      const payment = await tx.paymentTransaction.create({
        data: {
          reference: generateReference("EP"),
          userId: input.userId,
          walletId: wallet.id,
          category: "WITHDRAWAL",
          direction: "OUT",
          status: "PENDING",
          amountMinor: input.amountMinor,
          feeMinor: fee,
          currency: input.currency,
          channel: "BANK",
          counterpartyName: w.destinationMasked,
          description: "Withdrawal to bank account",
          withdrawalId: w.id,
        },
      });
      await postLedgerTransaction(tx, {
        idempotencyKey: `withdrawal-reserve:${w.id}`,
        kind: "WITHDRAWAL_RESERVE",
        currency: input.currency,
        description: `Reserve funds for withdrawal ${w.reference}`,
        lines: [
          { accountId: wallet.ledgerAccountId, direction: "DEBIT", amountMinor: input.amountMinor + fee },
          { accountId: await getSystemAccountId(tx, "WITHDRAWAL_CLEARING", input.currency), direction: "CREDIT", amountMinor: input.amountMinor + fee },
        ],
        paymentTransactionId: payment.id,
        createdByType: "CUSTOMER",
        createdById: input.userId,
      });
      return w;
    });
  } catch (error) {
    if (isUniqueViolation(error, "idempotencyKey")) return prisma.withdrawal.findUniqueOrThrow({ where: { idempotencyKey: key } });
    throw error;
  }

  try {
    const result = await provider.withdrawals.initiateWithdrawal({
      reference: withdrawal.reference,
      customer: { customerId: input.userId, customerNumber: profile.customerNumber, providerCustomerId: profile.providerCustomerId },
      amountMinor: input.amountMinor,
      currency: input.currency,
      destination: { type: "BANK_ACCOUNT", bankName: input.bankName, accountHolder: input.accountHolder, iban: input.iban },
      idempotencyKey: withdrawal.id,
    });
    return await withTransaction(async (tx) => {
      await tx.paymentTransaction.updateMany({ where: { withdrawalId: withdrawal.id }, data: { status: "PROCESSING", providerReference: result.providerReference } });
      await tx.providerReference.create({
        data: { provider: provider.name, entityType: "WITHDRAWAL", entityId: withdrawal.id, externalId: result.providerReference, status: "PROCESSING" },
      });
      await notifyUser(tx, {
        userId: input.userId,
        template: "withdrawal.processing",
        params: { amount: formatMoney(input.amountMinor, input.currency, "en"), reference: withdrawal.reference },
      });
      return tx.withdrawal.update({ where: { id: withdrawal.id }, data: { status: "PROCESSING", providerReference: result.providerReference } });
    });
  } catch (error) {
    await withTransaction((tx) => releaseWithdrawal(tx, withdrawal.id, "Provider request failed"));
    throw error;
  }
}

/** Returns reserved funds (+fee) to the wallet and marks the withdrawal FAILED. Idempotent. */
export async function releaseWithdrawal(tx: Tx, withdrawalId: string, reason: string) {
  await tx.$queryRaw`SELECT "id" FROM "withdrawals" WHERE "id" = ${withdrawalId} FOR UPDATE`;
  const w = await tx.withdrawal.findUniqueOrThrow({ where: { id: withdrawalId }, include: { wallet: true, paymentTransactions: true } });
  if (w.status === "FAILED" || w.status === "COMPLETED") return { duplicate: true, status: w.status };
  const payment = w.paymentTransactions[0];
  await postLedgerTransaction(tx, {
    idempotencyKey: `withdrawal-release:${w.id}`,
    kind: "WITHDRAWAL_RELEASE",
    currency: w.currency,
    description: `Release funds for failed withdrawal ${w.reference}`,
    lines: [
      { accountId: await getSystemAccountId(tx, "WITHDRAWAL_CLEARING", w.currency), direction: "DEBIT", amountMinor: w.amountMinor + w.feeMinor },
      { accountId: w.wallet.ledgerAccountId, direction: "CREDIT", amountMinor: w.amountMinor + w.feeMinor },
    ],
    paymentTransactionId: payment.id,
    createdByType: "SYSTEM",
  });
  await tx.withdrawal.update({ where: { id: w.id }, data: { status: "FAILED", failureReason: reason.slice(0, 240) } });
  await tx.paymentTransaction.update({ where: { id: payment.id }, data: { status: "FAILED", failureReason: reason.slice(0, 240) } });
  await notifyUser(tx, {
    userId: w.userId,
    template: "withdrawal.failed",
    params: { amount: formatMoney(w.amountMinor + w.feeMinor, w.currency, "en"), reference: w.reference },
  });
  return { duplicate: false, status: "FAILED" as const };
}

/** Called from the webhook pipeline only (verified provider event). Idempotent. */
export async function settleWithdrawal(
  tx: Tx,
  input: { providerName: string; providerReference: string; outcome: "COMPLETED" | "FAILED"; reason?: string },
) {
  const found = await tx.withdrawal.findUnique({ where: { providerReference: input.providerReference }, select: { id: true } });
  if (!found) throw new AppError("NOT_FOUND", "No withdrawal matches this provider reference");
  await tx.providerReference.updateMany({ where: { provider: input.providerName, externalId: input.providerReference }, data: { status: input.outcome } });
  if (input.outcome === "FAILED") return releaseWithdrawal(tx, found.id, input.reason ?? "Rejected by provider");

  await tx.$queryRaw`SELECT "id" FROM "withdrawals" WHERE "id" = ${found.id} FOR UPDATE`;
  const w = await tx.withdrawal.findUniqueOrThrow({ where: { id: found.id }, include: { paymentTransactions: true } });
  if (w.status === "COMPLETED" || w.status === "FAILED") return { duplicate: true, status: w.status };
  const payment = w.paymentTransactions[0];
  const lines = [
    { accountId: await getSystemAccountId(tx, "WITHDRAWAL_CLEARING", w.currency), direction: "DEBIT" as const, amountMinor: w.amountMinor + w.feeMinor },
    { accountId: await getSystemAccountId(tx, "PARTNER_SETTLEMENT", w.currency), direction: "CREDIT" as const, amountMinor: w.amountMinor },
  ];
  if (w.feeMinor > 0n) lines.push({ accountId: await getSystemAccountId(tx, "FEE_REVENUE", w.currency), direction: "CREDIT", amountMinor: w.feeMinor });
  await postLedgerTransaction(tx, {
    idempotencyKey: `withdrawal-settle:${w.id}`,
    kind: "WITHDRAWAL_SETTLE",
    currency: w.currency,
    description: `Withdrawal ${w.reference} settled by ${input.providerName}`,
    lines,
    paymentTransactionId: payment.id,
    createdByType: "PROVIDER",
    createdById: input.providerName,
  });
  const now = new Date();
  await tx.withdrawal.update({ where: { id: w.id }, data: { status: "COMPLETED", completedAt: now } });
  await tx.paymentTransaction.update({ where: { id: payment.id }, data: { status: "COMPLETED", completedAt: now } });
  await notifyUser(tx, { userId: w.userId, template: "withdrawal.completed", params: { amount: formatMoney(w.amountMinor, w.currency, "en"), reference: w.reference } });
  await evaluateTransactionRules(tx, payment.id);
  return { duplicate: false, status: "COMPLETED" as const };
}
