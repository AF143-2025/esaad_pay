import { randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/database/client";
import { getEnv, isSandboxMode } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { parseAmountToMinor } from "@/lib/money";
import type { ProviderEventInput } from "../interfaces/events";
import { signPayload } from "../webhook-signature";
import { SANDBOX_PROVIDER_NAME, SANDBOX_SIGNATURE_HEADER } from "./sandbox-provider";
import { receiveProviderWebhook } from "@/modules/webhooks/webhook.service";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";

/**
 * SANDBOX MODE — NO REAL MONEY.
 * Plays the role of the partner bank/issuer: builds provider events, signs them with the sandbox
 * webhook secret and pushes them through the exact same verification + processing pipeline used
 * for real webhooks. Only administrators with `sandbox.simulate` can use it, only in sandbox mode,
 * and every simulation is written to the audit log.
 */
export const sandboxActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("deposit_settle"), depositId: z.string().min(1), outcome: z.enum(["COMPLETED", "FAILED"]) }),
  z.object({ action: z.literal("withdrawal_settle"), withdrawalId: z.string().min(1), outcome: z.enum(["COMPLETED", "FAILED"]) }),
  z.object({ action: z.literal("card_issue"), cardRequestId: z.string().min(1), outcome: z.enum(["ISSUED", "FAILED"]) }),
  z.object({ action: z.literal("card_delivery"), cardId: z.string().min(1), status: z.enum(["PREPARING", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "RETURNED"]) }),
  z.object({
    action: z.literal("card_purchase"),
    cardId: z.string().min(1),
    amount: z.string().min(1).max(24),
    merchantName: z.string().trim().min(2).max(80),
    channel: z.enum(["ONLINE", "POS"]),
    merchantCountry: z.string().regex(/^[A-Z]{2}$/).default("IQ"),
    settle: z.boolean().default(true),
  }),
  z.object({ action: z.literal("card_refund"), cardId: z.string().min(1), amount: z.string().min(1).max(24), merchantName: z.string().trim().min(2).max(80) }),
  z.object({ action: z.literal("card_reversal"), paymentTransactionId: z.string().min(1) }),
  z.object({ action: z.literal("kyc_check"), kycApplicationId: z.string().min(1), result: z.enum(["CLEAR", "CONSIDER"]) }),
]);
export type SandboxAction = z.infer<typeof sandboxActionSchema>;

const envelope = (type: ProviderEventInput["type"]) => ({
  id: `sbx_evt_${randomBytes(10).toString("hex")}`,
  type,
  occurredAt: new Date().toISOString(),
});

async function buildEvents(action: SandboxAction): Promise<ProviderEventInput[]> {
  switch (action.action) {
    case "deposit_settle": {
      const d = await prisma.deposit.findUnique({ where: { id: action.depositId } });
      if (!d?.providerReference) throw new AppError("NOT_FOUND", "Deposit with a provider reference not found");
      return [
        action.outcome === "COMPLETED"
          ? { ...envelope("deposit.completed"), type: "deposit.completed", data: { providerReference: d.providerReference, amountMinor: d.amountMinor.toString(), currency: d.currency } }
          : { ...envelope("deposit.failed"), type: "deposit.failed", data: { providerReference: d.providerReference, reason: "Sandbox: simulated bank rejection" } },
      ];
    }
    case "withdrawal_settle": {
      const w = await prisma.withdrawal.findUnique({ where: { id: action.withdrawalId } });
      if (!w?.providerReference) throw new AppError("NOT_FOUND", "Withdrawal with a provider reference not found");
      return [
        action.outcome === "COMPLETED"
          ? { ...envelope("withdrawal.completed"), type: "withdrawal.completed", data: { providerReference: w.providerReference } }
          : { ...envelope("withdrawal.failed"), type: "withdrawal.failed", data: { providerReference: w.providerReference, reason: "Sandbox: simulated beneficiary bank rejection" } },
      ];
    }
    case "card_issue": {
      const r = await prisma.cardRequest.findUnique({ where: { id: action.cardRequestId } });
      if (!r?.providerReference) throw new AppError("NOT_FOUND", "Submitted card request not found");
      return [
        action.outcome === "ISSUED"
          ? {
              ...envelope("card.issued"),
              type: "card.issued",
              // Only a token and 4 random digits: no PAN, expiry or CVV is generated in sandbox.
              data: { providerReference: r.providerReference, cardToken: `sbx_tok_${randomBytes(12).toString("hex")}`, last4: String(randomInt(0, 10_000)).padStart(4, "0"), expiryMonth: null, expiryYear: null },
            }
          : { ...envelope("card.issuance_failed"), type: "card.issuance_failed", data: { providerReference: r.providerReference, reason: "Sandbox: simulated issuer decline" } },
      ];
    }
    case "card_delivery": {
      const card = await prisma.card.findUnique({ where: { id: action.cardId } });
      if (!card?.providerCardToken) throw new AppError("NOT_FOUND", "Issued card not found");
      return [{ ...envelope("card.delivery_updated"), type: "card.delivery_updated", data: { cardToken: card.providerCardToken, status: action.status, trackingReference: `SBX-TRK-${card.id.slice(-6).toUpperCase()}` } }];
    }
    case "card_purchase": {
      const card = await prisma.card.findUnique({ where: { id: action.cardId } });
      if (!card?.providerCardToken) throw new AppError("NOT_FOUND", "Issued card not found");
      const amountMinor = parseAmountToMinor(action.amount, card.currency).toString();
      const authorizationId = `SBX-AUTH-${randomBytes(6).toString("hex").toUpperCase()}`;
      const events: ProviderEventInput[] = [
        {
          ...envelope("card.authorization"),
          type: "card.authorization",
          data: {
            cardToken: card.providerCardToken,
            authorizationId,
            amountMinor,
            currency: card.currency,
            merchantName: action.merchantName,
            merchantCategoryCode: action.channel === "ONLINE" ? "5999" : "5411",
            merchantCountry: action.merchantCountry,
            channel: action.channel,
          },
        },
      ];
      if (action.settle) events.push({ ...envelope("card.settlement"), type: "card.settlement", data: { authorizationId, amountMinor } });
      return events;
    }
    case "card_refund": {
      const card = await prisma.card.findUnique({ where: { id: action.cardId } });
      if (!card?.providerCardToken) throw new AppError("NOT_FOUND", "Issued card not found");
      return [
        {
          ...envelope("card.refund"),
          type: "card.refund",
          data: {
            cardToken: card.providerCardToken,
            refundId: `SBX-RFD-${randomBytes(6).toString("hex").toUpperCase()}`,
            amountMinor: parseAmountToMinor(action.amount, card.currency).toString(),
            currency: card.currency,
            merchantName: action.merchantName,
          },
        },
      ];
    }
    case "card_reversal": {
      const pt = await prisma.paymentTransaction.findUnique({ where: { id: action.paymentTransactionId } });
      if (!pt?.providerReference?.startsWith("auth:") || pt.status !== "PENDING") throw new AppError("NOT_FOUND", "Pending card authorization not found");
      return [{ ...envelope("card.reversal"), type: "card.reversal", data: { authorizationId: pt.providerReference.slice(5) } }];
    }
    case "kyc_check": {
      const app = await prisma.kycApplication.findUnique({ where: { id: action.kycApplicationId } });
      if (!app?.providerReference) throw new AppError("NOT_FOUND", "KYC application with a provider reference not found");
      return [{ ...envelope("kyc.check.completed"), type: "kyc.check.completed", data: { providerReference: app.providerReference, result: action.result } }];
    }
  }
}

/** Mirrors what the partner's own system would record, so reconciliation has an independent view. */
async function recordProviderSideState(event: ProviderEventInput): Promise<void> {
  const map: Partial<Record<ProviderEventInput["type"], string>> = {
    "deposit.completed": "COMPLETED",
    "deposit.failed": "FAILED",
    "withdrawal.completed": "COMPLETED",
    "withdrawal.failed": "FAILED",
  };
  const status = map[event.type];
  const ref = (event.data as { providerReference?: string }).providerReference;
  if (status && ref) {
    await prisma.providerReference.updateMany({ where: { provider: SANDBOX_PROVIDER_NAME, externalId: ref }, data: { status } });
  }
}

export async function runSandboxSimulation(action: SandboxAction, admin: { id: string; email: string }, context: RequestContext) {
  if (!isSandboxMode()) throw new AppError("FORBIDDEN", "The simulator is only available in sandbox mode");
  const secret = getEnv().SANDBOX_WEBHOOK_SECRET!;
  const events = await buildEvents(action);
  const results: Array<Record<string, unknown>> = [];
  for (const event of events) {
    await recordProviderSideState(event);
    const raw = JSON.stringify(event);
    const headers = new Headers({ [SANDBOX_SIGNATURE_HEADER]: signPayload(raw, secret), "content-type": "application/json" });
    const outcome = await receiveProviderWebhook(SANDBOX_PROVIDER_NAME, raw, headers);
    results.push({ type: event.type, ...outcome.body });
    if (event.type === "card.authorization" && outcome.body.decision !== "APPROVED") break;
  }
  await recordAudit(prisma, {
    actorType: "ADMIN",
    actorId: admin.id,
    actorLabel: admin.email,
    action: "sandbox.simulated",
    entityType: "Sandbox",
    metadata: { action: action.action, results },
    context,
  });
  return results;
}
