import { z } from "zod";
import { Prisma, type ApprovalRequest, type ApprovalType } from "@prisma/client";
import { prisma, withTransaction, type Tx } from "@/database/client";
import { AppError, isAppError } from "@/lib/errors";
import { generateReference } from "@/lib/ids";
import { decimalRateToScaled, formatMoney, parseAmountToMinor, type CurrencyCode } from "@/lib/money";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";
import { getSystemAccountId, postLedgerTransaction } from "@/modules/ledger/ledger.service";
import { notifyUser } from "@/modules/notifications/notification.service";
import { SETTING_KEYS, validateSettingValue, type SettingKey } from "@/modules/settings/settings.service";
import type { PermissionKey } from "@/modules/admin/rbac";

/**
 * Maker-checker approvals. A maker proposes; a DIFFERENT administrator with the checker permission
 * approves; execution (ledger posting / settings update / rate insert) happens atomically with the
 * approval and is audited. There is no other way to adjust balances or change fees and limits.
 */
const reason = z.string().trim().min(10, "min_10").max(500);
export const approvalCreateSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("FINANCIAL_ADJUSTMENT"),
    walletId: z.string().min(1),
    direction: z.enum(["CREDIT", "DEBIT"]),
    amount: z.string().trim().min(1).max(24),
    reason,
    externalReference: z.string().trim().min(3).max(100),
  }),
  z.object({
    type: z.literal("REFUND"),
    paymentTransactionId: z.string().min(1),
    amount: z.string().trim().min(1).max(24),
    reason,
    externalReference: z.string().trim().max(100).optional(),
  }),
  z.object({
    type: z.literal("SETTINGS_CHANGE"),
    key: z.enum(SETTING_KEYS as [SettingKey, ...SettingKey[]]),
    value: z.unknown(),
    reason,
    externalReference: z.string().trim().max(100).optional(),
  }),
  z.object({
    type: z.literal("EXCHANGE_RATE"),
    baseCurrency: z.enum(["USD", "IQD"]),
    quoteCurrency: z.enum(["IQD", "USD"]),
    rate: z.string().trim().regex(/^\d{1,12}(\.\d{1,8})?$/),
    source: z.string().trim().min(3).max(200),
    effectiveAt: z.string().datetime(),
    reason,
    externalReference: z.string().trim().max(100).optional(),
  }),
]);
export type ApprovalCreateInput = z.infer<typeof approvalCreateSchema>;

const MAKER: Record<ApprovalType, PermissionKey> = {
  FINANCIAL_ADJUSTMENT: "adjustments.create",
  REFUND: "refunds.create",
  SETTINGS_CHANGE: "settings.propose",
  EXCHANGE_RATE: "rates.propose",
};
const CHECKER: Record<ApprovalType, PermissionKey> = {
  FINANCIAL_ADJUSTMENT: "adjustments.approve",
  REFUND: "refunds.approve",
  SETTINGS_CHANGE: "settings.approve",
  EXCHANGE_RATE: "rates.approve",
};

export interface AdminActor {
  id: string;
  email: string;
  permissions: Set<PermissionKey>;
}

async function refundableMinor(db: Tx | typeof prisma, pt: { id: string; category: string; amountMinor: bigint; feeMinor: bigint }): Promise<bigint> {
  const base = pt.category === "FEE" ? pt.amountMinor : pt.feeMinor;
  const refunded = await db.paymentTransaction.aggregate({
    where: { relatedTransactionId: pt.id, category: "REFUND", status: "COMPLETED" },
    _sum: { amountMinor: true },
  });
  return base - (refunded._sum.amountMinor ?? 0n);
}

export async function createApprovalRequest(actor: AdminActor, input: ApprovalCreateInput, context: RequestContext) {
  if (!actor.permissions.has(MAKER[input.type])) throw new AppError("FORBIDDEN", "You cannot propose this type of change");
  let payload: Record<string, unknown>;
  let summary: string;
  switch (input.type) {
    case "FINANCIAL_ADJUSTMENT": {
      const wallet = await prisma.wallet.findUnique({ where: { id: input.walletId }, include: { user: { include: { profile: true } } } });
      if (!wallet) throw new AppError("NOT_FOUND", "Wallet not found");
      const amountMinor = parseAmountToMinor(input.amount, wallet.currency);
      if (amountMinor <= 0n) throw new AppError("VALIDATION_ERROR", "Amount must be positive");
      payload = { walletId: wallet.id, userId: wallet.userId, direction: input.direction, amountMinor: amountMinor.toString(), currency: wallet.currency };
      summary = `${input.direction} ${formatMoney(amountMinor, wallet.currency)} to ${wallet.user.profile?.customerNumber ?? wallet.userId}`;
      break;
    }
    case "REFUND": {
      const pt = await prisma.paymentTransaction.findUnique({ where: { id: input.paymentTransactionId } });
      if (!pt) throw new AppError("NOT_FOUND", "Transaction not found");
      if (pt.status !== "COMPLETED") throw new AppError("INVALID_STATE", "Only completed transactions can be refunded");
      const amountMinor = parseAmountToMinor(input.amount, pt.currency);
      const available = await refundableMinor(prisma, pt);
      if (amountMinor <= 0n || amountMinor > available) {
        throw new AppError("VALIDATION_ERROR", "Refund exceeds the refundable fee amount", { refundableMinor: available.toString() });
      }
      payload = { paymentTransactionId: pt.id, userId: pt.userId, amountMinor: amountMinor.toString(), currency: pt.currency };
      summary = `Fee refund ${formatMoney(amountMinor, pt.currency)} on ${pt.reference}`;
      break;
    }
    case "SETTINGS_CHANGE": {
      validateSettingValue(input.key, input.value);
      payload = { key: input.key, value: input.value };
      summary = `Update system setting "${input.key}"`;
      break;
    }
    case "EXCHANGE_RATE": {
      if (input.baseCurrency === input.quoteCurrency) throw new AppError("VALIDATION_ERROR", "Currencies must differ");
      decimalRateToScaled(input.rate);
      payload = { baseCurrency: input.baseCurrency, quoteCurrency: input.quoteCurrency, rate: input.rate, source: input.source, effectiveAt: input.effectiveAt };
      summary = `${input.baseCurrency}/${input.quoteCurrency} = ${input.rate} (source: ${input.source})`;
      break;
    }
  }
  return withTransaction(async (tx) => {
    const request = await tx.approvalRequest.create({
      data: {
        reference: generateReference("AP"),
        type: input.type,
        payload: payload as Prisma.InputJsonValue,
        summary,
        reason: input.reason,
        externalReference: input.externalReference ?? null,
        makerId: actor.id,
      },
    });
    await recordAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.email, action: "approval.requested", entityType: "ApprovalRequest", entityId: request.id, metadata: { type: input.type, summary, reason: input.reason }, context });
    return request;
  });
}

export async function decideApprovalRequest(actor: AdminActor, requestId: string, decision: "APPROVE" | "REJECT", note: string | undefined, context: RequestContext) {
  const request = await prisma.approvalRequest.findUnique({ where: { id: requestId } });
  if (!request) throw new AppError("NOT_FOUND", "Approval request not found");
  if (request.status !== "PENDING") throw new AppError("INVALID_STATE", "This request has already been decided");
  if (!actor.permissions.has(CHECKER[request.type])) throw new AppError("FORBIDDEN", "You cannot approve this type of request");
  if (request.makerId === actor.id) throw new AppError("FORBIDDEN", "Maker-checker rule: you cannot decide your own request");

  if (decision === "REJECT") {
    return withTransaction(async (tx) => {
      const claimed = await tx.approvalRequest.updateMany({ where: { id: request.id, status: "PENDING" }, data: { status: "REJECTED", checkerId: actor.id, checkerNote: note, decidedAt: new Date() } });
      if (claimed.count === 0) throw new AppError("INVALID_STATE", "This request has already been decided");
      await recordAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.email, action: "approval.rejected", entityType: "ApprovalRequest", entityId: request.id, metadata: { type: request.type, note }, context });
      return tx.approvalRequest.findUniqueOrThrow({ where: { id: request.id } });
    });
  }

  try {
    return await withTransaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.approvalRequest.updateMany({
        where: { id: request.id, status: "PENDING" },
        data: { status: "EXECUTED", checkerId: actor.id, checkerNote: note, decidedAt: now, executedAt: now },
      });
      if (claimed.count === 0) throw new AppError("INVALID_STATE", "This request has already been decided");
      const result = await executeApproval(tx, request, actor);
      await tx.approvalRequest.update({ where: { id: request.id }, data: { result: result as Prisma.InputJsonValue } });
      await recordAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.email, action: "approval.executed", entityType: "ApprovalRequest", entityId: request.id, metadata: { type: request.type, summary: request.summary, makerId: request.makerId, result }, context });
      return tx.approvalRequest.findUniqueOrThrow({ where: { id: request.id } });
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "Execution failed";
    if (!(isAppError(error) && error.code === "INVALID_STATE" && /already been decided/.test(error.message))) {
      await prisma.approvalRequest.updateMany({
        where: { id: request.id, status: "PENDING" },
        data: { status: "FAILED", checkerId: actor.id, checkerNote: note, decidedAt: new Date(), errorMessage: message },
      });
      await recordAudit(prisma, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.email, action: "approval.failed", entityType: "ApprovalRequest", entityId: request.id, metadata: { type: request.type, error: message }, context });
    }
    throw error;
  }
}

async function executeApproval(tx: Tx, request: ApprovalRequest, actor: AdminActor): Promise<Record<string, unknown>> {
  const p = request.payload as Record<string, unknown>;
  switch (request.type) {
    case "FINANCIAL_ADJUSTMENT": {
      const wallet = await tx.wallet.findUniqueOrThrow({ where: { id: String(p.walletId) } });
      const amountMinor = BigInt(String(p.amountMinor));
      const credit = p.direction === "CREDIT";
      const pt = await tx.paymentTransaction.create({
        data: {
          reference: generateReference("EP"),
          userId: wallet.userId,
          walletId: wallet.id,
          category: "ADJUSTMENT",
          direction: credit ? "IN" : "OUT",
          status: "COMPLETED",
          amountMinor,
          currency: wallet.currency,
          channel: "INTERNAL",
          description: `Approved adjustment ${request.reference}`,
          completedAt: new Date(),
          metadata: { approvalReference: request.reference, externalReference: request.externalReference },
        },
      });
      const adjustments = await getSystemAccountId(tx, "OPERATIONAL_ADJUSTMENTS", wallet.currency);
      await postLedgerTransaction(tx, {
        idempotencyKey: `approval:${request.id}`,
        kind: "ADJUSTMENT",
        currency: wallet.currency,
        description: `Adjustment ${request.reference}: ${request.reason}`,
        lines: credit
          ? [
              { accountId: adjustments, direction: "DEBIT", amountMinor },
              { accountId: wallet.ledgerAccountId, direction: "CREDIT", amountMinor },
            ]
          : [
              { accountId: wallet.ledgerAccountId, direction: "DEBIT", amountMinor },
              { accountId: adjustments, direction: "CREDIT", amountMinor },
            ],
        paymentTransactionId: pt.id,
        approvalRequestId: request.id,
        createdByType: "ADMIN",
        createdById: actor.id,
        metadata: { makerId: request.makerId, checkerId: actor.id, externalReference: request.externalReference },
      });
      await notifyUser(tx, { userId: wallet.userId, template: "adjustment.posted", params: { amount: formatMoney(amountMinor, wallet.currency as CurrencyCode, "en"), reference: pt.reference } });
      return { paymentTransactionId: pt.id, reference: pt.reference };
    }
    case "REFUND": {
      const original = await tx.paymentTransaction.findUniqueOrThrow({ where: { id: String(p.paymentTransactionId) }, include: { wallet: true } });
      await tx.$queryRaw`SELECT "id" FROM "payment_transactions" WHERE "id" = ${original.id} FOR UPDATE`;
      const amountMinor = BigInt(String(p.amountMinor));
      if (amountMinor > (await refundableMinor(tx, original))) throw new AppError("INVALID_STATE", "Refund exceeds the refundable amount");
      const refund = await tx.paymentTransaction.create({
        data: {
          reference: generateReference("EP"),
          userId: original.userId,
          walletId: original.walletId,
          category: "REFUND",
          direction: "IN",
          status: "COMPLETED",
          amountMinor,
          currency: original.currency,
          channel: "INTERNAL",
          description: `Fee refund for ${original.reference}`,
          relatedTransactionId: original.id,
          completedAt: new Date(),
          metadata: { approvalReference: request.reference },
        },
      });
      await postLedgerTransaction(tx, {
        idempotencyKey: `approval:${request.id}`,
        kind: "FEE_REFUND",
        currency: original.currency,
        description: `Approved fee refund ${request.reference}`,
        lines: [
          { accountId: await getSystemAccountId(tx, "FEE_REVENUE", original.currency), direction: "DEBIT", amountMinor },
          { accountId: original.wallet.ledgerAccountId, direction: "CREDIT", amountMinor },
        ],
        paymentTransactionId: refund.id,
        approvalRequestId: request.id,
        createdByType: "ADMIN",
        createdById: actor.id,
        metadata: { makerId: request.makerId, checkerId: actor.id },
      });
      await notifyUser(tx, { userId: original.userId, template: "refund.completed", params: { amount: formatMoney(amountMinor, original.currency as CurrencyCode, "en") } });
      return { paymentTransactionId: refund.id, reference: refund.reference };
    }
    case "SETTINGS_CHANGE": {
      const key = String(p.key) as SettingKey;
      validateSettingValue(key, p.value);
      await tx.systemSetting.upsert({
        where: { key },
        create: { key, value: p.value as Prisma.InputJsonValue, updatedById: actor.id },
        update: { value: p.value as Prisma.InputJsonValue, version: { increment: 1 }, updatedById: actor.id },
      });
      return { key };
    }
    case "EXCHANGE_RATE": {
      const rate = await tx.exchangeRate.create({
        data: {
          baseCurrency: p.baseCurrency as CurrencyCode,
          quoteCurrency: p.quoteCurrency as CurrencyCode,
          rate: new Prisma.Decimal(String(p.rate)),
          source: String(p.source),
          effectiveAt: new Date(String(p.effectiveAt)),
          approvalRequestId: request.id,
          createdById: request.makerId,
          approvedById: actor.id,
        },
      });
      return { exchangeRateId: rate.id };
    }
  }
}

export async function listApprovalRequests(filters: { status?: "PENDING" | "EXECUTED" | "REJECTED" | "FAILED"; page: number }) {
  const pageSize = 20;
  const where = filters.status ? { status: filters.status } : {};
  const [items, total] = await prisma.$transaction([
    prisma.approvalRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (filters.page - 1) * pageSize,
      take: pageSize,
      include: { maker: { select: { id: true, name: true, email: true } }, checker: { select: { name: true, email: true } } },
    }),
    prisma.approvalRequest.count({ where }),
  ]);
  return { items, total, page: filters.page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}
