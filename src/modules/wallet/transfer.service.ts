import type { Currency, Prisma } from "@prisma/client";
import { isUniqueViolation, prisma, withTransaction } from "@/database/client";
import { AppError } from "@/lib/errors";
import { generateReference } from "@/lib/ids";
import { calculateFee, formatMoney } from "@/lib/money";
import { enforceRateLimit } from "@/services/rate-limit";
import { assertProviderCapability, getPaymentProvider } from "@/providers/registry";
import { assertCurrencyEnabled, getFeeRule, getSetting } from "@/modules/settings/settings.service";
import { getSystemAccountId, postLedgerTransaction } from "@/modules/ledger/ledger.service";
import { notifyUser } from "@/modules/notifications/notification.service";
import { evaluateTransactionRules } from "@/modules/compliance/aml.service";
import { assertBalanceCap, assertOutgoingWithinLimits, assertWalletActive, getWalletForUser } from "./wallet.service";
import { counterpartyLabels } from "./display";

/** Recipient preview before sending (masked name only). Rate limited against enumeration. */
export async function lookupRecipient(senderUserId: string, phone: string) {
  await enforceRateLimit(`recipient-lookup:${senderUserId}`, 20, 600, "Too many lookups. Try again later.");
  const recipient = await prisma.user.findUnique({ where: { phone }, include: { profile: true } });
  const requireKyc = (await getSetting("transfers")).recipientMustBeKycApproved;
  if (
    !recipient ||
    recipient.id === senderUserId ||
    recipient.status !== "ACTIVE" ||
    !recipient.profile ||
    (requireKyc && recipient.profile.kycStatus !== "APPROVED")
  ) {
    throw new AppError("NOT_FOUND", "No eligible ESAAD PAY customer was found with this phone number");
  }
  return { name: counterpartyLabels(recipient.profile) };
}

export async function createTransfer(input: {
  senderUserId: string;
  recipientPhone: string;
  currency: Currency;
  amountMinor: bigint;
  note?: string;
  idempotencyKey: string;
}) {
  const key = `${input.senderUserId}:${input.idempotencyKey}`;
  const existing = await prisma.transfer.findUnique({ where: { idempotencyKey: key } });
  if (existing) return existing;

  await assertCurrencyEnabled(input.currency);
  const provider = getPaymentProvider();
  assertProviderCapability(provider, "transfers");

  const sender = await prisma.user.findUniqueOrThrow({ where: { id: input.senderUserId }, include: { profile: true } });
  const recipient = await prisma.user.findUnique({ where: { phone: input.recipientPhone }, include: { profile: true } });
  const requireKyc = (await getSetting("transfers")).recipientMustBeKycApproved;
  if (!recipient || !recipient.profile || recipient.status !== "ACTIVE" || (requireKyc && recipient.profile.kycStatus !== "APPROVED")) {
    throw new AppError("NOT_FOUND", "No eligible ESAAD PAY customer was found with this phone number");
  }
  if (recipient.id === sender.id) throw new AppError("VALIDATION_ERROR", "You cannot transfer to yourself");

  const fee = calculateFee(input.amountMinor, await getFeeRule("transfer", input.currency), input.currency);
  const reference = generateReference("TR");
  const authorization = await provider.wallets.authorizeInternalTransfer({
    reference,
    senderCustomerId: sender.id,
    recipientCustomerId: recipient.id,
    amountMinor: input.amountMinor,
    currency: input.currency,
    idempotencyKey: key,
  });
  if (!authorization.approved) {
    throw new AppError("PROVIDER_ERROR", "The transfer was declined by the payment partner", { reason: authorization.declineReason });
  }

  const senderLabels = counterpartyLabels(sender.profile!);
  const recipientLabels = counterpartyLabels(recipient.profile);
  try {
    return await withTransaction(async (tx) => {
      const senderWallet = await getWalletForUser(tx, sender.id, input.currency);
      const recipientWallet = await getWalletForUser(tx, recipient.id, input.currency);
      assertWalletActive(senderWallet);
      assertWalletActive(recipientWallet);
      await assertOutgoingWithinLimits(tx, { userId: sender.id, currency: input.currency, amountMinor: input.amountMinor, walletLedgerAccountId: senderWallet.ledgerAccountId });
      await assertBalanceCap(tx, { currency: input.currency, currentBalanceMinor: recipientWallet.ledgerAccount.balanceMinor, incomingMinor: input.amountMinor });

      const now = new Date();
      const transfer = await tx.transfer.create({
        data: {
          reference,
          idempotencyKey: key,
          senderUserId: sender.id,
          recipientUserId: recipient.id,
          senderWalletId: senderWallet.id,
          recipientWalletId: recipientWallet.id,
          amountMinor: input.amountMinor,
          feeMinor: fee,
          currency: input.currency,
          note: input.note,
          status: "COMPLETED",
          providerReference: authorization.providerReference,
          completedAt: now,
        },
      });
      const outgoing = await tx.paymentTransaction.create({
        data: {
          reference: generateReference("EP"),
          userId: sender.id,
          walletId: senderWallet.id,
          category: "TRANSFER",
          direction: "OUT",
          status: "COMPLETED",
          amountMinor: input.amountMinor,
          feeMinor: fee,
          currency: input.currency,
          channel: "INTERNAL",
          counterpartyName: recipientLabels.en,
          description: input.note,
          transferId: transfer.id,
          completedAt: now,
          metadata: { counterparty: recipientLabels } as Prisma.InputJsonValue,
        },
      });
      const incoming = await tx.paymentTransaction.create({
        data: {
          reference: generateReference("EP"),
          userId: recipient.id,
          walletId: recipientWallet.id,
          category: "TRANSFER",
          direction: "IN",
          status: "COMPLETED",
          amountMinor: input.amountMinor,
          currency: input.currency,
          channel: "INTERNAL",
          counterpartyName: senderLabels.en,
          description: input.note,
          transferId: transfer.id,
          relatedTransactionId: outgoing.id,
          completedAt: now,
          metadata: { counterparty: senderLabels } as Prisma.InputJsonValue,
        },
      });
      const lines = [
        { accountId: senderWallet.ledgerAccountId, direction: "DEBIT" as const, amountMinor: input.amountMinor + fee },
        { accountId: recipientWallet.ledgerAccountId, direction: "CREDIT" as const, amountMinor: input.amountMinor },
      ];
      if (fee > 0n) lines.push({ accountId: await getSystemAccountId(tx, "FEE_REVENUE", input.currency), direction: "CREDIT", amountMinor: fee });
      await postLedgerTransaction(tx, {
        idempotencyKey: `transfer:${transfer.id}`,
        kind: "TRANSFER",
        currency: input.currency,
        description: `Internal transfer ${transfer.reference}`,
        lines,
        paymentTransactionId: outgoing.id,
        createdByType: "CUSTOMER",
        createdById: sender.id,
      });
      const amount = formatMoney(input.amountMinor, input.currency, "en");
      await notifyUser(tx, { userId: sender.id, template: "transfer.sent", params: { amount, name: recipientLabels.en } });
      await notifyUser(tx, { userId: recipient.id, template: "transfer.received", params: { amount, name: senderLabels.en } });
      await evaluateTransactionRules(tx, outgoing.id);
      await evaluateTransactionRules(tx, incoming.id);
      return transfer;
    });
  } catch (error) {
    if (isUniqueViolation(error, "idempotencyKey")) return prisma.transfer.findUniqueOrThrow({ where: { idempotencyKey: key } });
    throw error;
  }
}
