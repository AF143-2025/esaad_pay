import type { Prisma } from "@prisma/client";
import { isUniqueViolation, prisma, withTransaction, type Tx } from "@/database/client";
import { AppError, isAppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getProviderByName } from "@/providers/registry";
import { providerEventSchema, type NormalizedProviderEvent } from "@/providers/interfaces/events";
import { settleDeposit } from "@/modules/wallet/deposit.service";
import { settleWithdrawal } from "@/modules/wallet/withdrawal.service";
import {
  authorizeCardTransaction,
  completeCardIssuance,
  failCardIssuance,
  refundCardTransaction,
  reverseCardTransaction,
  settleCardTransaction,
  updateCardDelivery,
} from "@/modules/cards/card.service";
import { recordKycProviderCheck } from "@/modules/kyc/kyc.service";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";

/**
 * Provider webhook pipeline:
 *  1. size limit → 2. signature + timestamp verification → 3. schema validation
 *  4. de-duplication by (provider, eventId) → 5. processing inside one DB transaction
 *  6. status recorded (PROCESSED / FAILED) for operations review and retry.
 * Business rejections are acknowledged (HTTP 200, processed=false) so the partner stops retrying;
 * transient failures return 5xx so the partner retries.
 */
const MAX_BODY_BYTES = 256 * 1024;

export interface WebhookOutcome {
  httpStatus: number;
  body: Record<string, unknown>;
}

export async function receiveProviderWebhook(providerName: string, rawBody: string, headers: Headers): Promise<WebhookOutcome> {
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Webhook payload too large");
  const provider = getProviderByName(providerName);
  provider.webhooks.verify(rawBody, headers);

  let event: NormalizedProviderEvent;
  try {
    event = provider.webhooks.parse(rawBody);
  } catch {
    throw new AppError("VALIDATION_ERROR", "Unrecognized or invalid webhook event");
  }

  const existing = await prisma.webhookEvent.findUnique({ where: { provider_eventId: { provider: provider.name, eventId: event.id } } });
  if (existing && (existing.status === "PROCESSED" || existing.status === "IGNORED")) {
    return { httpStatus: 200, body: { received: true, duplicate: true, ...(await replayDecision(event)) } };
  }
  let recordId = existing?.id;
  if (!recordId) {
    try {
      const created = await prisma.webhookEvent.create({
        data: { provider: provider.name, eventId: event.id, eventType: event.type, payload: JSON.parse(rawBody) as Prisma.InputJsonValue },
      });
      recordId = created.id;
    } catch (error) {
      if (isUniqueViolation(error)) return { httpStatus: 200, body: { received: true, duplicate: true } };
      throw error;
    }
  }
  return processWebhookEvent(recordId, provider.name, event);
}

/** Card networks expect the same authorization decision when an event is redelivered. */
async function replayDecision(event: NormalizedProviderEvent): Promise<Record<string, unknown>> {
  if (event.type !== "card.authorization") return {};
  const payment = await prisma.paymentTransaction.findUnique({ where: { providerReference: `auth:${event.data.authorizationId}` } });
  if (!payment) return {};
  return payment.status === "FAILED" ? { decision: "DECLINED", reason: payment.failureReason } : { decision: "APPROVED" };
}

export async function processWebhookEvent(recordId: string, providerName: string, event: NormalizedProviderEvent): Promise<WebhookOutcome> {
  await prisma.webhookEvent.update({ where: { id: recordId }, data: { attempts: { increment: 1 } } });
  try {
    const result = await withTransaction((tx) => dispatchEvent(tx, providerName, event));
    await prisma.webhookEvent.update({ where: { id: recordId }, data: { status: "PROCESSED", processedAt: new Date(), lastError: null } });
    return { httpStatus: 200, body: { received: true, processed: true, ...result } };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    await prisma.webhookEvent.update({ where: { id: recordId }, data: { status: "FAILED", lastError: message.slice(0, 500) } });
    if (isAppError(error) && error.status < 500) {
      logger.warn("Webhook event rejected by business rules", { recordId, type: event.type, code: error.code });
      return { httpStatus: 200, body: { received: true, processed: false, error: error.code, message: error.message } };
    }
    logger.error("Webhook processing failed", { recordId, type: event.type, error });
    throw error;
  }
}

async function dispatchEvent(tx: Tx, providerName: string, event: NormalizedProviderEvent): Promise<Record<string, unknown>> {
  switch (event.type) {
    case "deposit.completed":
      return settleDeposit(tx, { providerName, providerReference: event.data.providerReference, outcome: "COMPLETED", amountMinor: event.data.amountMinor, currency: event.data.currency });
    case "deposit.failed":
      return settleDeposit(tx, { providerName, providerReference: event.data.providerReference, outcome: "FAILED", reason: event.data.reason });
    case "withdrawal.completed":
      return settleWithdrawal(tx, { providerName, providerReference: event.data.providerReference, outcome: "COMPLETED" });
    case "withdrawal.failed":
      return settleWithdrawal(tx, { providerName, providerReference: event.data.providerReference, outcome: "FAILED", reason: event.data.reason });
    case "kyc.check.completed":
      return recordKycProviderCheck(tx, event.data);
    case "card.issued":
      return completeCardIssuance(tx, providerName, event.data);
    case "card.issuance_failed":
      return failCardIssuance(tx, providerName, event.data);
    case "card.delivery_updated":
      return updateCardDelivery(tx, event.data);
    case "card.authorization":
      return authorizeCardTransaction(tx, providerName, event.data);
    case "card.settlement":
      return settleCardTransaction(tx, providerName, event.data);
    case "card.reversal":
      return reverseCardTransaction(tx, providerName, event.data);
    case "card.refund":
      return refundCardTransaction(tx, providerName, event.data);
  }
}

export async function retryWebhookEvent(recordId: string, admin: { id: string; email: string }, context: RequestContext) {
  const record = await prisma.webhookEvent.findUnique({ where: { id: recordId } });
  if (!record) throw new AppError("NOT_FOUND", "Webhook event not found");
  if (record.status === "PROCESSED") throw new AppError("INVALID_STATE", "Event was already processed");
  const event = providerEventSchema.parse(record.payload);
  const outcome = await processWebhookEvent(record.id, record.provider, event);
  await recordAudit(prisma, {
    actorType: "ADMIN",
    actorId: admin.id,
    actorLabel: admin.email,
    action: "webhook.retried",
    entityType: "WebhookEvent",
    entityId: record.id,
    metadata: { eventType: record.eventType, outcome: outcome.body },
    context,
  });
  return outcome;
}
