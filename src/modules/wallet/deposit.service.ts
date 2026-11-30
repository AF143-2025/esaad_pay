import type { Currency, Prisma } from "@prisma/client";
import { isUniqueViolation, prisma, withTransaction, type Tx } from "@/database/client";
import { AppError } from "@/lib/errors";
import { generateReference } from "@/lib/ids";
import { formatMoney } from "@/lib/money";
import { getPaymentProvider, assertProviderCapability } from "@/providers/registry";
import { assertCurrencyEnabled } from "@/modules/settings/settings.service";
import { getSystemAccountId, postLedgerTransaction } from "@/modules/ledger/ledger.service";
import { notifyUser } from "@/modules/notifications/notification.service";
import { evaluateTransactionRules } from "@/modules/compliance/aml.service";
import { assertDepositWithinLimits, assertWalletActive, getWalletForUser } from "./wallet.service";

/**
 * Add-money flow. The customer only creates a deposit INTENT. The wallet balance changes
 * exclusively when the licensed partner confirms settlement through a verified (signed) webhook.
 */
export async function createDeposit(input: {
  userId: string;
  currency: Currency;
  amountMinor: bigint;
  method: "BANK_TRANSFER" | "PARTNER_AGENT";
  idempotencyKey: string;
}) {
  const key = `${input.userId}:${input.idempotencyKey}`;
  const existing = await prisma.deposit.findUnique({ where: { idempotencyKey: key } });
  if (existing) return existing;

  await assertCurrencyEnabled(input.currency);
  const provider = getPaymentProvider();
  assertProviderCapability(provider, "deposits");

  const profile = await prisma.customerProfile.findUniqueOrThrow({ where: { userId: input.userId } });
  const wallet = await getWalletForUser(prisma, input.userId, input.currency);
  assertWalletActive(wallet);
  await assertDepositWithinLimits(prisma, { currency: input.currency, amountMinor: input.amountMinor, currentBalanceMinor: wallet.ledgerAccount.balanceMinor });

  let deposit;
  try {
    deposit = await withTransaction(async (tx) => {
      const d = await tx.deposit.create({
        data: {
          reference: generateReference("DP"),
          idempotencyKey: key,
          userId: input.userId,
          walletId: wallet.id,
          amountMinor: input.amountMinor,
          currency: input.currency,
          method: input.method,
          status: "PENDING",
        },
      });
      await tx.paymentTransaction.create({
        data: {
          reference: generateReference("EP"),
          userId: input.userId,
          walletId: wallet.id,
          category: "DEPOSIT",
          direction: "IN",
          status: "PENDING",
          amountMinor: input.amountMinor,
          currency: input.currency,
          channel: "BANK",
          description: input.method === "BANK_TRANSFER" ? "Bank transfer deposit" : "Partner agent deposit",
          depositId: d.id,
        },
      });
      return d;
    });
  } catch (error) {
    if (isUniqueViolation(error, "idempotencyKey")) return prisma.deposit.findUniqueOrThrow({ where: { idempotencyKey: key } });
    throw error;
  }

  try {
    const intent = await provider.deposits.createDepositIntent({
      reference: deposit.reference,
      customer: { customerId: input.userId, customerNumber: profile.customerNumber, providerCustomerId: profile.providerCustomerId },
      amountMinor: input.amountMinor,
      currency: input.currency,
      method: input.method,
      idempotencyKey: deposit.id,
    });
    return await withTransaction(async (tx) => {
      await tx.paymentTransaction.updateMany({ where: { depositId: deposit.id }, data: { providerReference: intent.providerReference } });
      await tx.providerReference.create({
        data: { provider: provider.name, entityType: "DEPOSIT", entityId: deposit.id, externalId: intent.providerReference, status: "PENDING" },
      });
      return tx.deposit.update({
        where: { id: deposit.id },
        data: {
          providerReference: intent.providerReference,
          instructions: intent.instructions as unknown as Prisma.InputJsonValue,
          expiresAt: intent.expiresAt ?? null,
        },
      });
    });
  } catch (error) {
    await withTransaction(async (tx) => {
      await tx.deposit.update({ where: { id: deposit.id }, data: { status: "FAILED", failureReason: "Provider request failed" } });
      await tx.paymentTransaction.updateMany({ where: { depositId: deposit.id }, data: { status: "FAILED", failureReason: "Provider request failed" } });
    });
    throw error;
  }
}

/** Called from the webhook pipeline only (verified provider event). Idempotent. */
export async function settleDeposit(
  tx: Tx,
  input: { providerName: string; providerReference: string; outcome: "COMPLETED" | "FAILED"; amountMinor?: bigint; currency?: Currency; reason?: string },
) {
  const found = await tx.deposit.findUnique({ where: { providerReference: input.providerReference }, select: { id: true } });
  if (!found) throw new AppError("NOT_FOUND", "No deposit matches this provider reference");
  await tx.$queryRaw`SELECT "id" FROM "deposits" WHERE "id" = ${found.id} FOR UPDATE`;
  const deposit = await tx.deposit.findUniqueOrThrow({ where: { id: found.id }, include: { wallet: true, paymentTransactions: true } });
  if (deposit.status === "COMPLETED" || deposit.status === "FAILED") return { duplicate: true, status: deposit.status };
  const payment = deposit.paymentTransactions[0];
  const amountText = formatMoney(deposit.amountMinor, deposit.currency, "en");

  if (input.outcome === "FAILED") {
    await tx.deposit.update({ where: { id: deposit.id }, data: { status: "FAILED", failureReason: input.reason ?? "Rejected by provider" } });
    await tx.paymentTransaction.update({ where: { id: payment.id }, data: { status: "FAILED", failureReason: input.reason ?? "Rejected by provider" } });
    await tx.providerReference.updateMany({ where: { provider: input.providerName, externalId: input.providerReference }, data: { status: "FAILED" } });
    await notifyUser(tx, { userId: deposit.userId, template: "deposit.failed", params: { reference: deposit.reference } });
    return { duplicate: false, status: "FAILED" as const };
  }

  if (input.amountMinor !== deposit.amountMinor || input.currency !== deposit.currency) {
    throw new AppError("INVALID_STATE", "Provider amount or currency does not match the deposit — routed to manual review", {
      expected: `${deposit.amountMinor} ${deposit.currency}`,
      received: `${input.amountMinor ?? "?"} ${input.currency ?? "?"}`,
    });
  }

  await postLedgerTransaction(tx, {
    idempotencyKey: `deposit:${deposit.id}`,
    kind: "DEPOSIT",
    currency: deposit.currency,
    description: `Deposit ${deposit.reference} settled by ${input.providerName}`,
    lines: [
      { accountId: await getSystemAccountId(tx, "PARTNER_SETTLEMENT", deposit.currency), direction: "DEBIT", amountMinor: deposit.amountMinor },
      { accountId: deposit.wallet.ledgerAccountId, direction: "CREDIT", amountMinor: deposit.amountMinor },
    ],
    paymentTransactionId: payment.id,
    createdByType: "PROVIDER",
    createdById: input.providerName,
  });
  const now = new Date();
  await tx.deposit.update({ where: { id: deposit.id }, data: { status: "COMPLETED", completedAt: now } });
  await tx.paymentTransaction.update({ where: { id: payment.id }, data: { status: "COMPLETED", completedAt: now } });
  await tx.providerReference.updateMany({ where: { provider: input.providerName, externalId: input.providerReference }, data: { status: "COMPLETED" } });
  await notifyUser(tx, { userId: deposit.userId, template: "deposit.completed", params: { amount: amountText, reference: deposit.reference } });
  await evaluateTransactionRules(tx, payment.id);
  return { duplicate: false, status: "COMPLETED" as const };
}
