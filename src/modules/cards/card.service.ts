import type { CardForm, CardNetwork, CardProductType, Currency, Prisma } from "@prisma/client";
import { isUniqueViolation, prisma, withTransaction, type Tx } from "@/database/client";
import { AppError } from "@/lib/errors";
import { generateReference } from "@/lib/ids";
import { formatMoney, parseAmountToMinor, roundHalfUpToUnit, smallestUsableUnit, type FeeRule } from "@/lib/money";
import { startOfBusinessDay, startOfBusinessMonth } from "@/lib/time";
import type { DeliveryAddress } from "@/lib/validation";
import { assertProviderCapability, getPaymentProvider } from "@/providers/registry";
import { getSetting } from "@/modules/settings/settings.service";
import { getSystemAccountId, lockLedgerAccounts, postLedgerTransaction } from "@/modules/ledger/ledger.service";
import { notifyUser } from "@/modules/notifications/notification.service";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";
import { evaluateTransactionRules } from "@/modules/compliance/aml.service";
import { assertWalletActive, getWalletForUser } from "@/modules/wallet/wallet.service";

/**
 * Card lifecycle (VISA / Mastercard, debit / prepaid, virtual / physical).
 * Cards are issued ONLY by the authorized issuer through the provider adapter. ESAAD PAY stores a
 * provider token, last 4 digits and lifecycle data — never a PAN, CVV or other card credentials.
 */
const OPEN_CARD_STATUSES = ["REQUESTED", "PENDING_APPROVAL", "AWAITING_ACTIVATION", "ACTIVE", "FROZEN"] as const;

function flatFee(rule: FeeRule, currency: Currency): bigint {
  if (rule.fixedMinor <= 0n) return 0n;
  return roundHalfUpToUnit(rule.fixedMinor, smallestUsableUnit(currency));
}

function embossName(nameEn: string): string {
  return nameEn.toUpperCase().replace(/[^A-Z .'-]/g, "").replace(/\s+/g, " ").trim().slice(0, 26);
}

function customerRef(userId: string, profile: { customerNumber: string; providerCustomerId: string | null }) {
  return { customerId: userId, customerNumber: profile.customerNumber, providerCustomerId: profile.providerCustomerId };
}

async function createCardWithRequest(
  tx: Tx,
  p: {
    userId: string;
    form: CardForm;
    network: CardNetwork;
    productType: CardProductType;
    currency: Currency;
    deliveryAddress?: DeliveryAddress | null;
    nameOnCard: string;
    isSandbox: boolean;
    fee: bigint;
    type: "NEW" | "REPLACEMENT";
    replacesCardId?: string;
    replacementReason?: string;
    idempotencyKey: string;
  },
) {
  const wallet = await getWalletForUser(tx, p.userId, p.currency);
  assertWalletActive(wallet);
  const card = await tx.card.create({
    data: {
      userId: p.userId,
      walletId: wallet.id,
      network: p.network,
      productType: p.productType,
      form: p.form,
      currency: p.currency,
      status: "REQUESTED",
      nameOnCard: p.nameOnCard,
      isSandbox: p.isSandbox,
      deliveryAddress: (p.deliveryAddress ?? undefined) as Prisma.InputJsonValue | undefined,
      replacesCardId: p.replacesCardId,
    },
  });
  let feeTransactionId: string | null = null;
  if (p.fee > 0n) {
    const feeTx = await tx.paymentTransaction.create({
      data: {
        reference: generateReference("EP"),
        userId: p.userId,
        walletId: wallet.id,
        category: "FEE",
        direction: "OUT",
        status: "COMPLETED",
        amountMinor: p.fee,
        currency: p.currency,
        channel: "INTERNAL",
        description: p.type === "REPLACEMENT" ? "Card replacement fee" : `${p.form === "VIRTUAL" ? "Virtual" : "Physical"} card issuance fee`,
        cardId: card.id,
        completedAt: new Date(),
      },
    });
    await postLedgerTransaction(tx, {
      idempotencyKey: `card-fee:${card.id}`,
      kind: "FEE",
      currency: p.currency,
      description: `Card fee for card request (${p.network} ${p.form})`,
      lines: [
        { accountId: wallet.ledgerAccountId, direction: "DEBIT", amountMinor: p.fee },
        { accountId: await getSystemAccountId(tx, "FEE_REVENUE", p.currency), direction: "CREDIT", amountMinor: p.fee },
      ],
      paymentTransactionId: feeTx.id,
      createdByType: "CUSTOMER",
      createdById: p.userId,
    });
    feeTransactionId = feeTx.id;
  }
  const request = await tx.cardRequest.create({
    data: {
      reference: generateReference("CR"),
      idempotencyKey: p.idempotencyKey,
      userId: p.userId,
      walletId: wallet.id,
      cardId: card.id,
      type: p.type,
      replacementReason: p.replacementReason,
      network: p.network,
      productType: p.productType,
      form: p.form,
      currency: p.currency,
      deliveryAddress: (p.deliveryAddress ?? undefined) as Prisma.InputJsonValue | undefined,
      feeMinor: p.fee,
      feeTransactionId,
      status: "REQUESTED",
    },
  });
  return { card, request };
}

async function refundCardFee(tx: Tx, request: { id: string; userId: string; walletId: string; currency: Currency; feeMinor: bigint; feeTransactionId: string | null; cardId: string }) {
  if (request.feeMinor <= 0n || !request.feeTransactionId) return;
  const wallet = await tx.wallet.findUniqueOrThrow({ where: { id: request.walletId } });
  const refund = await tx.paymentTransaction.create({
    data: {
      reference: generateReference("EP"),
      userId: request.userId,
      walletId: request.walletId,
      category: "REFUND",
      direction: "IN",
      status: "COMPLETED",
      amountMinor: request.feeMinor,
      currency: request.currency,
      channel: "INTERNAL",
      description: "Card fee refund",
      cardId: request.cardId,
      relatedTransactionId: request.feeTransactionId,
      completedAt: new Date(),
    },
  });
  await postLedgerTransaction(tx, {
    idempotencyKey: `card-fee-refund:${request.id}`,
    kind: "FEE_REFUND",
    currency: request.currency,
    description: "Refund of card fee (request not fulfilled)",
    lines: [
      { accountId: await getSystemAccountId(tx, "FEE_REVENUE", request.currency), direction: "DEBIT", amountMinor: request.feeMinor },
      { accountId: wallet.ledgerAccountId, direction: "CREDIT", amountMinor: request.feeMinor },
    ],
    paymentTransactionId: refund.id,
    createdByType: "SYSTEM",
  });
  await notifyUser(tx, { userId: request.userId, template: "refund.completed", params: { amount: formatMoney(request.feeMinor, request.currency, "en") } });
}

export async function requestCard(input: {
  userId: string;
  form: CardForm;
  network: CardNetwork;
  productType: CardProductType;
  currency: Currency;
  deliveryAddress?: DeliveryAddress;
  idempotencyKey: string;
  context: RequestContext;
}) {
  const key = `${input.userId}:${input.idempotencyKey}`;
  const existing = await prisma.cardRequest.findUnique({ where: { idempotencyKey: key }, include: { card: true } });
  if (existing) return existing;

  const settings = await getSetting("cards");
  if (!settings.networks.includes(input.network) || !settings.productTypes.includes(input.productType) || !settings.forms.includes(input.form) || !settings.currencies.includes(input.currency)) {
    throw new AppError("INVALID_STATE", "This card option is not currently available");
  }
  const provider = getPaymentProvider();
  assertProviderCapability(provider, "cards");
  if (!provider.capabilities.cardNetworks.includes(input.network)) throw new AppError("INVALID_STATE", "This card network is not supported by the issuer");
  if (input.form === "PHYSICAL" && !input.deliveryAddress) throw new AppError("VALIDATION_ERROR", "Delivery address is required", { fieldErrors: { deliveryAddress: ["required"] } });

  const openCards = await prisma.card.count({ where: { userId: input.userId, status: { in: [...OPEN_CARD_STATUSES] } } });
  if (openCards >= settings.maxActiveCardsPerCustomer) {
    throw new AppError("LIMIT_EXCEEDED", "Maximum number of cards reached", { limit: "cards", value: String(settings.maxActiveCardsPerCustomer) });
  }
  const profile = await prisma.customerProfile.findUniqueOrThrow({ where: { userId: input.userId } });
  const fees = await getSetting("fees");
  const fee = flatFee(input.form === "VIRTUAL" ? fees.cardVirtual[input.currency] : fees.cardPhysical[input.currency], input.currency);

  try {
    return await withTransaction(async (tx) => {
      const { card, request } = await createCardWithRequest(tx, {
        userId: input.userId,
        form: input.form,
        network: input.network,
        productType: input.productType,
        currency: input.currency,
        deliveryAddress: input.deliveryAddress,
        nameOnCard: embossName(profile.nameEn),
        isSandbox: provider.mode === "sandbox",
        fee,
        type: "NEW",
        idempotencyKey: key,
      });
      await notifyUser(tx, { userId: input.userId, template: "card.requested", params: { network: input.network, form: input.form, reference: request.reference } });
      await recordAudit(tx, { actorType: "CUSTOMER", actorId: input.userId, action: "card.requested", entityType: "CardRequest", entityId: request.id, metadata: { network: input.network, form: input.form, productType: input.productType, currency: input.currency, feeMinor: fee }, context: input.context });
      return { ...request, card };
    });
  } catch (error) {
    if (isUniqueViolation(error, "idempotencyKey")) return prisma.cardRequest.findUniqueOrThrow({ where: { idempotencyKey: key }, include: { card: true } });
    throw error;
  }
}

export async function listCustomerCards(userId: string) {
  return prisma.card.findMany({
    where: { userId },
    include: { request: { select: { reference: true, status: true, feeMinor: true, type: true, failureReason: true, reviewNote: true } } },
    orderBy: [{ createdAt: "desc" }],
  });
}

export async function getCustomerCard(userId: string, cardId: string) {
  const card = await prisma.card.findFirst({
    where: { id: cardId, userId },
    include: {
      request: true,
      replacedBy: { select: { id: true, status: true } },
      paymentTransactions: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!card) throw new AppError("NOT_FOUND", "Card not found");
  return card;
}

// ───────────────────────── Admin review & issuer submission ─────────────────────────

export async function approveCardRequest(input: { adminId: string; adminEmail: string; requestId: string; note?: string; context: RequestContext }) {
  const request = await prisma.cardRequest.findUnique({ where: { id: input.requestId }, include: { card: true, user: { include: { profile: true } } } });
  if (!request) throw new AppError("NOT_FOUND", "Card request not found");
  if (request.status !== "REQUESTED") throw new AppError("INVALID_STATE", "This request has already been processed");
  if (request.user.status !== "ACTIVE" || request.user.profile?.kycStatus !== "APPROVED") {
    throw new AppError("INVALID_STATE", "Customer is not eligible (account must be active with approved KYC)");
  }
  const provider = getPaymentProvider();
  assertProviderCapability(provider, "cards");
  const now = new Date();
  const claimed = await prisma.cardRequest.updateMany({
    where: { id: request.id, status: "REQUESTED" },
    data: { status: "SUBMITTED", reviewedById: input.adminId, reviewNote: input.note, reviewedAt: now, submittedAt: now },
  });
  if (claimed.count === 0) throw new AppError("INVALID_STATE", "This request has already been processed");

  try {
    const result = await provider.cards.issueCard({
      requestReference: request.reference,
      customer: customerRef(request.userId, request.user.profile!),
      network: request.network,
      productType: request.productType,
      form: request.form,
      currency: request.currency,
      nameOnCard: request.card.nameOnCard,
      deliveryAddress: (request.deliveryAddress as Record<string, string> | null) ?? null,
      idempotencyKey: request.id,
    });
    return await withTransaction(async (tx) => {
      await tx.card.update({ where: { id: request.cardId }, data: { status: "PENDING_APPROVAL" } });
      await tx.providerReference.create({ data: { provider: provider.name, entityType: "CARD_REQUEST", entityId: request.id, externalId: result.providerReference, status: "PENDING" } });
      await recordAudit(tx, { actorType: "ADMIN", actorId: input.adminId, actorLabel: input.adminEmail, action: "card_request.submitted_to_issuer", entityType: "CardRequest", entityId: request.id, metadata: { providerReference: result.providerReference, note: input.note }, context: input.context });
      return tx.cardRequest.update({ where: { id: request.id }, data: { providerReference: result.providerReference } });
    });
  } catch (error) {
    await withTransaction(async (tx) => {
      const reason = error instanceof Error ? error.message.slice(0, 240) : "Issuer request failed";
      const updated = await tx.cardRequest.update({ where: { id: request.id }, data: { status: "FAILED", failureReason: reason } });
      await tx.card.update({ where: { id: request.cardId }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      await refundCardFee(tx, updated);
      await recordAudit(tx, { actorType: "ADMIN", actorId: input.adminId, actorLabel: input.adminEmail, action: "card_request.submission_failed", entityType: "CardRequest", entityId: request.id, metadata: { reason }, context: input.context });
    });
    throw error;
  }
}

export async function rejectCardRequest(input: { adminId: string; adminEmail: string; requestId: string; reason: string; context: RequestContext }) {
  return withTransaction(async (tx) => {
    const request = await tx.cardRequest.findUnique({ where: { id: input.requestId } });
    if (!request) throw new AppError("NOT_FOUND", "Card request not found");
    const claimed = await tx.cardRequest.updateMany({
      where: { id: request.id, status: "REQUESTED" },
      data: { status: "REJECTED", reviewedById: input.adminId, reviewNote: input.reason, reviewedAt: new Date() },
    });
    if (claimed.count === 0) throw new AppError("INVALID_STATE", "This request has already been processed");
    await tx.card.update({ where: { id: request.cardId }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    await refundCardFee(tx, request);
    await notifyUser(tx, { userId: request.userId, template: "card.rejected", params: { reason: input.reason } });
    await recordAudit(tx, { actorType: "ADMIN", actorId: input.adminId, actorLabel: input.adminEmail, action: "card_request.rejected", entityType: "CardRequest", entityId: request.id, metadata: { reason: input.reason }, context: input.context });
    return tx.cardRequest.findUniqueOrThrow({ where: { id: request.id } });
  });
}

// ───────────────────────── Issuer webhooks ─────────────────────────

export async function completeCardIssuance(
  tx: Tx,
  providerName: string,
  data: { providerReference: string; cardToken: string; last4: string; expiryMonth: number | null; expiryYear: number | null },
) {
  const request = await tx.cardRequest.findUnique({ where: { providerReference: data.providerReference }, include: { card: true } });
  if (!request) throw new AppError("NOT_FOUND", "No card request matches this provider reference");
  if (request.status === "ISSUED") return { duplicate: true };
  if (request.status !== "SUBMITTED") throw new AppError("INVALID_STATE", `Card request is ${request.status}`);
  const physical = request.form === "PHYSICAL";
  const now = new Date();
  await tx.cardRequest.update({ where: { id: request.id }, data: { status: "ISSUED" } });
  await tx.card.update({
    where: { id: request.cardId },
    data: {
      status: physical ? "AWAITING_ACTIVATION" : "ACTIVE",
      providerCardToken: data.cardToken,
      last4: data.last4,
      expiryMonth: data.expiryMonth,
      expiryYear: data.expiryYear,
      issuedAt: now,
      activatedAt: physical ? null : now,
      deliveryStatus: physical ? "PREPARING" : "NOT_APPLICABLE",
    },
  });
  await tx.providerReference.updateMany({ where: { provider: providerName, externalId: data.providerReference }, data: { status: "COMPLETED" } });
  await tx.providerReference.create({ data: { provider: providerName, entityType: "CARD", entityId: request.cardId, externalId: data.cardToken, status: "ISSUED" } });
  if (request.card.replacesCardId) {
    await tx.card.updateMany({
      where: { id: request.card.replacesCardId, status: { in: ["ACTIVE", "FROZEN", "AWAITING_ACTIVATION"] } },
      data: { status: "CANCELLED", cancelledAt: now, blockedReason: "Replaced" },
    });
  }
  await notifyUser(tx, { userId: request.userId, template: "card.issued", params: { last4: data.last4 } });
  return { duplicate: false };
}

export async function failCardIssuance(tx: Tx, providerName: string, data: { providerReference: string; reason: string }) {
  const request = await tx.cardRequest.findUnique({ where: { providerReference: data.providerReference } });
  if (!request) throw new AppError("NOT_FOUND", "No card request matches this provider reference");
  if (request.status === "FAILED") return { duplicate: true };
  if (request.status !== "SUBMITTED") throw new AppError("INVALID_STATE", `Card request is ${request.status}`);
  const updated = await tx.cardRequest.update({ where: { id: request.id }, data: { status: "FAILED", failureReason: data.reason } });
  await tx.card.update({ where: { id: request.cardId }, data: { status: "CANCELLED", cancelledAt: new Date() } });
  await tx.providerReference.updateMany({ where: { provider: providerName, externalId: data.providerReference }, data: { status: "FAILED" } });
  await refundCardFee(tx, updated);
  await notifyUser(tx, { userId: request.userId, template: "card.rejected", params: { reason: data.reason } });
  return { duplicate: false };
}

export async function updateCardDelivery(tx: Tx, data: { cardToken: string; status: "PREPARING" | "SHIPPED" | "OUT_FOR_DELIVERY" | "DELIVERED" | "RETURNED"; trackingReference?: string }) {
  const card = await tx.card.findUnique({ where: { providerCardToken: data.cardToken } });
  if (!card) throw new AppError("NOT_FOUND", "Unknown card token");
  if (card.form !== "PHYSICAL") throw new AppError("INVALID_STATE", "Delivery updates apply to physical cards only");
  await tx.card.update({ where: { id: card.id }, data: { deliveryStatus: data.status, deliveryTrackingRef: data.trackingReference ?? card.deliveryTrackingRef } });
  await notifyUser(tx, { userId: card.userId, template: "card.delivery", params: { status: data.status } });
  return { cardId: card.id };
}

// ───────────────────────── Customer & admin card controls ─────────────────────────

type CustomerCardAction =
  | { action: "freeze" }
  | { action: "unfreeze" }
  | { action: "activate" }
  | { action: "replace"; reason: "LOST" | "STOLEN" | "DAMAGED"; deliveryAddress?: DeliveryAddress };

export async function customerCardAction(userId: string, cardId: string, action: CustomerCardAction, context: RequestContext) {
  const card = await prisma.card.findFirst({ where: { id: cardId, userId }, include: { request: true, replacedBy: { select: { id: true } } } });
  if (!card) throw new AppError("NOT_FOUND", "Card not found");
  const provider = getPaymentProvider();
  assertProviderCapability(provider, "cards");
  const audit = (tx: Tx, a: string, metadata: Record<string, unknown> = {}) =>
    recordAudit(tx, { actorType: "CUSTOMER", actorId: userId, action: a, entityType: "Card", entityId: card.id, metadata, context });

  switch (action.action) {
    case "freeze": {
      if (card.status !== "ACTIVE" || !card.providerCardToken) throw new AppError("INVALID_STATE", "Only active cards can be frozen");
      await provider.cards.setCardStatus({ cardToken: card.providerCardToken, status: "FROZEN", idempotencyKey: `freeze:${card.id}:${card.updatedAt.getTime()}` });
      return withTransaction(async (tx) => {
        const updated = await tx.card.update({ where: { id: card.id }, data: { status: "FROZEN", frozenAt: new Date(), blockedReason: null } });
        await notifyUser(tx, { userId, template: "card.frozen", params: { last4: card.last4 ?? "" } });
        await audit(tx, "card.frozen");
        return updated;
      });
    }
    case "unfreeze": {
      if (card.status !== "FROZEN" || !card.providerCardToken) throw new AppError("INVALID_STATE", "Card is not frozen");
      if (card.blockedReason?.startsWith("ADMIN:")) throw new AppError("FORBIDDEN", "This card was frozen by ESAAD PAY. Please contact support.");
      await provider.cards.setCardStatus({ cardToken: card.providerCardToken, status: "ACTIVE", idempotencyKey: `unfreeze:${card.id}:${card.updatedAt.getTime()}` });
      return withTransaction(async (tx) => {
        const updated = await tx.card.update({ where: { id: card.id }, data: { status: "ACTIVE", frozenAt: null } });
        await notifyUser(tx, { userId, template: "card.unfrozen", params: { last4: card.last4 ?? "" } });
        await audit(tx, "card.unfrozen");
        return updated;
      });
    }
    case "activate": {
      if (card.status !== "AWAITING_ACTIVATION" || !card.providerCardToken) throw new AppError("INVALID_STATE", "Card is not awaiting activation");
      if (card.deliveryStatus !== "DELIVERED") throw new AppError("INVALID_STATE", "The card can be activated after it is delivered");
      await provider.cards.activateCard({ cardToken: card.providerCardToken, idempotencyKey: `activate:${card.id}` });
      return withTransaction(async (tx) => {
        const updated = await tx.card.update({ where: { id: card.id }, data: { status: "ACTIVE", activatedAt: new Date() } });
        await notifyUser(tx, { userId, template: "card.activated", params: { last4: card.last4 ?? "" } });
        await audit(tx, "card.activated");
        return updated;
      });
    }
    case "replace": {
      if (!["ACTIVE", "FROZEN", "AWAITING_ACTIVATION"].includes(card.status)) throw new AppError("INVALID_STATE", "This card cannot be replaced");
      if (card.replacedBy) throw new AppError("INVALID_STATE", "A replacement was already requested");
      const deliveryAddress = card.form === "PHYSICAL" ? (action.deliveryAddress ?? (card.deliveryAddress as DeliveryAddress | null)) : null;
      if (card.form === "PHYSICAL" && !deliveryAddress) throw new AppError("VALIDATION_ERROR", "Delivery address is required", { fieldErrors: { deliveryAddress: ["required"] } });
      if ((action.reason === "LOST" || action.reason === "STOLEN") && card.providerCardToken) {
        await provider.cards.setCardStatus({ cardToken: card.providerCardToken, status: "BLOCKED", reason: action.reason, idempotencyKey: `block:${card.id}` });
      }
      const fees = await getSetting("fees");
      const fee = flatFee(fees.cardReplacement[card.currency], card.currency);
      return withTransaction(async (tx) => {
        if (action.reason === "LOST" || action.reason === "STOLEN") {
          await tx.card.update({ where: { id: card.id }, data: { status: "BLOCKED", blockedAt: new Date(), blockedReason: action.reason } });
          await notifyUser(tx, { userId, template: "card.blocked", params: { last4: card.last4 ?? "" } });
        }
        const { request } = await createCardWithRequest(tx, {
          userId,
          form: card.form,
          network: card.network,
          productType: card.productType,
          currency: card.currency,
          deliveryAddress,
          nameOnCard: card.nameOnCard,
          isSandbox: provider.mode === "sandbox",
          fee,
          type: "REPLACEMENT",
          replacesCardId: card.id,
          replacementReason: action.reason,
          idempotencyKey: `${userId}:replace:${card.id}`,
        });
        await audit(tx, "card.replacement_requested", { reason: action.reason, newRequestId: request.id });
        return request;
      });
    }
  }
}

export async function adminCardAction(input: { adminId: string; adminEmail: string; cardId: string; action: "freeze" | "unfreeze" | "block"; reason: string; context: RequestContext }) {
  const card = await prisma.card.findUnique({ where: { id: input.cardId } });
  if (!card || !card.providerCardToken) throw new AppError("NOT_FOUND", "Issued card not found");
  const provider = getPaymentProvider();
  assertProviderCapability(provider, "cards");
  const target = input.action === "freeze" ? "FROZEN" : input.action === "unfreeze" ? "ACTIVE" : "BLOCKED";
  if (input.action === "freeze" && card.status !== "ACTIVE") throw new AppError("INVALID_STATE", "Only active cards can be frozen");
  if (input.action === "unfreeze" && card.status !== "FROZEN") throw new AppError("INVALID_STATE", "Card is not frozen");
  if (input.action === "block" && ["BLOCKED", "CANCELLED", "EXPIRED"].includes(card.status)) throw new AppError("INVALID_STATE", "Card is already closed");
  await provider.cards.setCardStatus({ cardToken: card.providerCardToken, status: target, reason: input.reason, idempotencyKey: `admin-${input.action}:${card.id}:${Date.now()}` });
  return withTransaction(async (tx) => {
    const now = new Date();
    const updated = await tx.card.update({
      where: { id: card.id },
      data:
        input.action === "freeze"
          ? { status: "FROZEN", frozenAt: now, blockedReason: `ADMIN: ${input.reason}`.slice(0, 240) }
          : input.action === "unfreeze"
            ? { status: "ACTIVE", frozenAt: null, blockedReason: null }
            : { status: "BLOCKED", blockedAt: now, blockedReason: `ADMIN: ${input.reason}`.slice(0, 240) },
    });
    const template = input.action === "freeze" ? "card.frozen" : input.action === "unfreeze" ? "card.unfrozen" : "card.blocked";
    await notifyUser(tx, { userId: card.userId, template, params: { last4: card.last4 ?? "" } });
    await recordAudit(tx, { actorType: "ADMIN", actorId: input.adminId, actorLabel: input.adminEmail, action: `card.admin_${input.action}`, entityType: "Card", entityId: card.id, metadata: { reason: input.reason }, context: input.context });
    return updated;
  });
}

export async function updateCardControls(
  userId: string,
  cardId: string,
  input: {
    onlinePaymentsEnabled?: boolean;
    internationalPaymentsEnabled?: boolean;
    perTransactionLimit?: string | null;
    dailyLimit?: string | null;
    monthlyLimit?: string | null;
  },
  context: RequestContext,
) {
  const card = await prisma.card.findFirst({ where: { id: cardId, userId } });
  if (!card) throw new AppError("NOT_FOUND", "Card not found");
  if (!["ACTIVE", "FROZEN", "AWAITING_ACTIVATION"].includes(card.status) || !card.providerCardToken) {
    throw new AppError("INVALID_STATE", "Controls can be changed for issued cards only");
  }
  const settings = await getSetting("cards");
  const parseLimit = (value: string | null | undefined, max: bigint, field: string, current: bigint | null): bigint | null => {
    if (value === undefined) return current;
    if (value === null || value === "") return null;
    let minor: bigint;
    try {
      minor = parseAmountToMinor(value, card.currency);
    } catch {
      throw new AppError("VALIDATION_ERROR", "Invalid amount", { fieldErrors: { [field]: ["invalid_amount"] } });
    }
    if (minor <= 0n || minor > max) throw new AppError("VALIDATION_ERROR", "Limit outside the allowed range", { fieldErrors: { [field]: ["limit_out_of_range"] } });
    return minor;
  };
  const controls = {
    onlinePaymentsEnabled: input.onlinePaymentsEnabled ?? card.onlinePaymentsEnabled,
    internationalPaymentsEnabled: input.internationalPaymentsEnabled ?? card.internationalPaymentsEnabled,
    perTransactionLimitMinor: parseLimit(input.perTransactionLimit, settings.maxPerTransactionMinor[card.currency], "perTransactionLimit", card.perTransactionLimitMinor),
    dailyLimitMinor: parseLimit(input.dailyLimit, settings.maxDailyMinor[card.currency], "dailyLimit", card.dailyLimitMinor),
    monthlyLimitMinor: parseLimit(input.monthlyLimit, settings.maxMonthlyMinor[card.currency], "monthlyLimit", card.monthlyLimitMinor),
  };
  const provider = getPaymentProvider();
  assertProviderCapability(provider, "cards");
  await provider.cards.updateControls({ cardToken: card.providerCardToken, controls, idempotencyKey: `controls:${card.id}:${Date.now()}` });
  return withTransaction(async (tx) => {
    const updated = await tx.card.update({ where: { id: card.id }, data: controls });
    await recordAudit(tx, { actorType: "CUSTOMER", actorId: userId, action: "card.controls_updated", entityType: "Card", entityId: card.id, metadata: controls, context });
    return updated;
  });
}

export async function getSecureCardDetails(userId: string, cardId: string) {
  const card = await prisma.card.findFirst({ where: { id: cardId, userId }, include: { user: { include: { profile: true } } } });
  if (!card || !card.providerCardToken) throw new AppError("NOT_FOUND", "Issued card not found");
  if (!["ACTIVE", "FROZEN"].includes(card.status)) throw new AppError("INVALID_STATE", "Card details are available for active cards only");
  const provider = getPaymentProvider();
  assertProviderCapability(provider, "cards");
  return provider.cards.createSecureDetailsSession({ cardToken: card.providerCardToken, customer: customerRef(userId, card.user.profile!) });
}

// ───────────────────────── Card transactions (issuer webhooks) ─────────────────────────

export type AuthorizationDecision = { decision: "APPROVED" | "DECLINED"; reason?: string; reference?: string };

async function cardSpendSince(tx: Tx, cardId: string, since: Date): Promise<bigint> {
  const result = await tx.paymentTransaction.aggregate({
    where: { cardId, direction: "OUT", category: { in: ["ONLINE_SHOPPING", "POS_PURCHASE"] }, status: { in: ["PENDING", "COMPLETED"] }, createdAt: { gte: since } },
    _sum: { amountMinor: true },
  });
  return result._sum.amountMinor ?? 0n;
}

export async function authorizeCardTransaction(
  tx: Tx,
  providerName: string,
  data: { cardToken: string; authorizationId: string; amountMinor: bigint; currency: Currency; merchantName: string; merchantCategoryCode: string; merchantCountry: string; channel: "ONLINE" | "POS" },
): Promise<AuthorizationDecision> {
  const providerReference = `auth:${data.authorizationId}`;
  const existing = await tx.paymentTransaction.findUnique({ where: { providerReference } });
  if (existing) {
    return existing.status === "FAILED" ? { decision: "DECLINED", reason: existing.failureReason ?? undefined, reference: existing.reference } : { decision: "APPROVED", reference: existing.reference };
  }
  const card = await tx.card.findUnique({ where: { providerCardToken: data.cardToken }, include: { wallet: true, user: true } });
  if (!card) throw new AppError("NOT_FOUND", "Unknown card token");
  const category = data.channel === "ONLINE" ? "ONLINE_SHOPPING" : "POS_PURCHASE";
  const amountText = formatMoney(data.amountMinor, data.currency, "en");
  const base = {
    reference: generateReference("EP"),
    userId: card.userId,
    walletId: card.walletId,
    category,
    direction: "OUT",
    amountMinor: data.amountMinor,
    currency: data.currency,
    merchantName: data.merchantName,
    merchantCategoryCode: data.merchantCategoryCode,
    merchantCountry: data.merchantCountry,
    channel: data.channel,
    cardId: card.id,
    providerReference,
    description: `${data.channel === "ONLINE" ? "Online" : "POS"} purchase — ${data.merchantName}`,
  } as const;

  const decline = async (reason: string): Promise<AuthorizationDecision> => {
    const failed = await tx.paymentTransaction.create({ data: { ...base, status: "FAILED", failureReason: reason } });
    await notifyUser(tx, { userId: card.userId, template: "purchase.declined", params: { amount: amountText, merchant: data.merchantName, reason } });
    return { decision: "DECLINED", reason, reference: failed.reference };
  };

  if (card.status !== "ACTIVE") return decline("CARD_NOT_ACTIVE");
  if (card.user.status !== "ACTIVE") return decline("ACCOUNT_RESTRICTED");
  if (card.currency !== data.currency) return decline("CURRENCY_NOT_SUPPORTED");
  if (data.channel === "ONLINE" && !card.onlinePaymentsEnabled) return decline("ONLINE_DISABLED");
  if (data.merchantCountry !== "IQ" && !card.internationalPaymentsEnabled) return decline("INTERNATIONAL_DISABLED");

  const settings = await getSetting("cards", tx);
  const min = (a: bigint | null, b: bigint) => (a !== null && a < b ? a : b);
  const perTx = min(card.perTransactionLimitMinor, settings.maxPerTransactionMinor[card.currency]);
  if (data.amountMinor > perTx) return decline("LIMIT_PER_TRANSACTION");

  await lockLedgerAccounts(tx, [card.wallet.ledgerAccountId]);
  if ((await cardSpendSince(tx, card.id, startOfBusinessDay())) + data.amountMinor > min(card.dailyLimitMinor, settings.maxDailyMinor[card.currency])) return decline("LIMIT_DAILY");
  if ((await cardSpendSince(tx, card.id, startOfBusinessMonth())) + data.amountMinor > min(card.monthlyLimitMinor, settings.maxMonthlyMinor[card.currency])) return decline("LIMIT_MONTHLY");
  const balance = await tx.ledgerAccount.findUniqueOrThrow({ where: { id: card.wallet.ledgerAccountId }, select: { balanceMinor: true } });
  if (balance.balanceMinor < data.amountMinor) return decline("INSUFFICIENT_FUNDS");

  const payment = await tx.paymentTransaction.create({ data: { ...base, status: "PENDING", metadata: { authorizedAmountMinor: data.amountMinor.toString() } } });
  await postLedgerTransaction(tx, {
    idempotencyKey: `card-auth:${data.authorizationId}`,
    kind: "CARD_AUTHORIZATION",
    currency: data.currency,
    description: `Card authorization ${data.merchantName}`,
    lines: [
      { accountId: card.wallet.ledgerAccountId, direction: "DEBIT", amountMinor: data.amountMinor },
      { accountId: await getSystemAccountId(tx, "CARD_AUTH_CLEARING", data.currency), direction: "CREDIT", amountMinor: data.amountMinor },
    ],
    paymentTransactionId: payment.id,
    createdByType: "PROVIDER",
    createdById: providerName,
  });
  await notifyUser(tx, { userId: card.userId, template: "purchase.approved", params: { amount: amountText, merchant: data.merchantName, last4: card.last4 ?? "" } });
  return { decision: "APPROVED", reference: payment.reference };
}

export async function settleCardTransaction(tx: Tx, providerName: string, data: { authorizationId: string; amountMinor: bigint }) {
  const payment = await tx.paymentTransaction.findUnique({ where: { providerReference: `auth:${data.authorizationId}` }, include: { wallet: true } });
  if (!payment) throw new AppError("NOT_FOUND", "Authorization not found");
  if (payment.status === "COMPLETED") return { duplicate: true };
  if (payment.status !== "PENDING") throw new AppError("INVALID_STATE", `Authorization is ${payment.status}`);
  if (data.amountMinor <= 0n || data.amountMinor > payment.amountMinor) {
    throw new AppError("INVALID_STATE", "Settlement amount exceeds the authorization — routed to manual review");
  }
  const remainder = payment.amountMinor - data.amountMinor;
  const lines = [
    { accountId: await getSystemAccountId(tx, "CARD_AUTH_CLEARING", payment.currency), direction: "DEBIT" as const, amountMinor: payment.amountMinor },
    { accountId: await getSystemAccountId(tx, "PARTNER_SETTLEMENT", payment.currency), direction: "CREDIT" as const, amountMinor: data.amountMinor },
  ];
  if (remainder > 0n) lines.push({ accountId: payment.wallet.ledgerAccountId, direction: "CREDIT", amountMinor: remainder });
  await postLedgerTransaction(tx, {
    idempotencyKey: `card-settle:${data.authorizationId}`,
    kind: "CARD_SETTLEMENT",
    currency: payment.currency,
    description: `Card settlement ${payment.merchantName ?? ""}`,
    lines,
    paymentTransactionId: payment.id,
    createdByType: "PROVIDER",
    createdById: providerName,
  });
  await tx.paymentTransaction.update({ where: { id: payment.id }, data: { status: "COMPLETED", amountMinor: data.amountMinor, completedAt: new Date() } });
  await evaluateTransactionRules(tx, payment.id);
  return { duplicate: false };
}

export async function reverseCardTransaction(tx: Tx, providerName: string, data: { authorizationId: string }) {
  const payment = await tx.paymentTransaction.findUnique({ where: { providerReference: `auth:${data.authorizationId}` }, include: { wallet: true } });
  if (!payment) throw new AppError("NOT_FOUND", "Authorization not found");
  if (payment.status === "REVERSED") return { duplicate: true };
  if (payment.status !== "PENDING") throw new AppError("INVALID_STATE", `Authorization is ${payment.status}`);
  await postLedgerTransaction(tx, {
    idempotencyKey: `card-reversal:${data.authorizationId}`,
    kind: "CARD_REVERSAL",
    currency: payment.currency,
    description: `Card authorization reversed ${payment.merchantName ?? ""}`,
    lines: [
      { accountId: await getSystemAccountId(tx, "CARD_AUTH_CLEARING", payment.currency), direction: "DEBIT", amountMinor: payment.amountMinor },
      { accountId: payment.wallet.ledgerAccountId, direction: "CREDIT", amountMinor: payment.amountMinor },
    ],
    paymentTransactionId: payment.id,
    createdByType: "PROVIDER",
    createdById: providerName,
  });
  await tx.paymentTransaction.update({ where: { id: payment.id }, data: { status: "REVERSED" } });
  return { duplicate: false };
}

export async function refundCardTransaction(
  tx: Tx,
  providerName: string,
  data: { cardToken: string; refundId: string; amountMinor: bigint; currency: Currency; merchantName: string },
) {
  const providerReference = `refund:${data.refundId}`;
  if (await tx.paymentTransaction.findUnique({ where: { providerReference } })) return { duplicate: true };
  const card = await tx.card.findUnique({ where: { providerCardToken: data.cardToken }, include: { wallet: true } });
  if (!card) throw new AppError("NOT_FOUND", "Unknown card token");
  if (card.currency !== data.currency) throw new AppError("INVALID_STATE", "Refund currency does not match the card");
  const payment = await tx.paymentTransaction.create({
    data: {
      reference: generateReference("EP"),
      userId: card.userId,
      walletId: card.walletId,
      category: "REFUND",
      direction: "IN",
      status: "COMPLETED",
      amountMinor: data.amountMinor,
      currency: data.currency,
      merchantName: data.merchantName,
      channel: "CARD",
      cardId: card.id,
      providerReference,
      description: `Merchant refund — ${data.merchantName}`,
      completedAt: new Date(),
    },
  });
  await postLedgerTransaction(tx, {
    idempotencyKey: `card-refund:${data.refundId}`,
    kind: "CARD_REFUND",
    currency: data.currency,
    description: `Merchant refund ${data.merchantName}`,
    lines: [
      { accountId: await getSystemAccountId(tx, "PARTNER_SETTLEMENT", data.currency), direction: "DEBIT", amountMinor: data.amountMinor },
      { accountId: card.wallet.ledgerAccountId, direction: "CREDIT", amountMinor: data.amountMinor },
    ],
    paymentTransactionId: payment.id,
    createdByType: "PROVIDER",
    createdById: providerName,
  });
  await notifyUser(tx, { userId: card.userId, template: "refund.completed", params: { amount: formatMoney(data.amountMinor, data.currency, "en") } });
  return { duplicate: false };
}
