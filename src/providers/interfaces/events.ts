import { z } from "zod";

/**
 * Normalized provider events. Every production adapter maps its partner's webhook payloads to
 * these shapes; business logic only ever sees normalized, validated events.
 * Amounts travel as integer strings (minor units) to stay exact.
 */
const minor = z.string().regex(/^\d{1,18}$/).transform((v) => BigInt(v));
const currency = z.enum(["IQD", "USD"]);
const reference = z.string().min(4).max(120);
const reason = z.string().max(240);
const base = { id: z.string().min(8).max(120), occurredAt: z.string().datetime() };

export const providerEventSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("deposit.completed"), data: z.object({ providerReference: reference, amountMinor: minor, currency }) }),
  z.object({ ...base, type: z.literal("deposit.failed"), data: z.object({ providerReference: reference, reason }) }),
  z.object({ ...base, type: z.literal("withdrawal.completed"), data: z.object({ providerReference: reference }) }),
  z.object({ ...base, type: z.literal("withdrawal.failed"), data: z.object({ providerReference: reference, reason }) }),
  z.object({ ...base, type: z.literal("kyc.check.completed"), data: z.object({ providerReference: reference, result: z.enum(["CLEAR", "CONSIDER"]) }) }),
  z.object({
    ...base,
    type: z.literal("card.issued"),
    data: z.object({
      providerReference: reference,
      cardToken: z.string().min(8).max(120),
      last4: z.string().regex(/^\d{4}$/),
      expiryMonth: z.number().int().min(1).max(12).nullable(),
      expiryYear: z.number().int().min(2024).max(2100).nullable(),
    }),
  }),
  z.object({ ...base, type: z.literal("card.issuance_failed"), data: z.object({ providerReference: reference, reason }) }),
  z.object({
    ...base,
    type: z.literal("card.delivery_updated"),
    data: z.object({
      cardToken: z.string().min(8).max(120),
      status: z.enum(["PREPARING", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "RETURNED"]),
      trackingReference: z.string().max(120).optional(),
    }),
  }),
  z.object({
    ...base,
    type: z.literal("card.authorization"),
    data: z.object({
      cardToken: z.string().min(8).max(120),
      authorizationId: reference,
      amountMinor: minor,
      currency,
      merchantName: z.string().min(1).max(120),
      merchantCategoryCode: z.string().regex(/^\d{4}$/),
      merchantCountry: z.string().regex(/^[A-Z]{2}$/),
      channel: z.enum(["ONLINE", "POS"]),
    }),
  }),
  z.object({ ...base, type: z.literal("card.settlement"), data: z.object({ authorizationId: reference, amountMinor: minor }) }),
  z.object({ ...base, type: z.literal("card.reversal"), data: z.object({ authorizationId: reference }) }),
  z.object({
    ...base,
    type: z.literal("card.refund"),
    data: z.object({ cardToken: z.string().min(8).max(120), refundId: reference, amountMinor: minor, currency, merchantName: z.string().min(1).max(120) }),
  }),
]);

export type NormalizedProviderEvent = z.infer<typeof providerEventSchema>;
export type ProviderEventInput = z.input<typeof providerEventSchema>;
export type ProviderEventType = NormalizedProviderEvent["type"];
