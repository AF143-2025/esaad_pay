import { apiRoute, idempotencyKey, jsonData, parseJson } from "@/lib/http/api";
import { parseAmountField } from "@/lib/http/amount";
import { depositSchema } from "@/lib/validation";
import { prisma } from "@/database/client";
import { requireCustomer } from "@/modules/auth/session.service";
import { withIdempotency } from "@/modules/idempotency/idempotency.service";
import { createDeposit } from "@/modules/wallet/deposit.service";

/** GET /api/v1/deposits — recent deposit requests. */
export const GET = apiRoute(async (req) => {
  const { user } = await requireCustomer(req);
  const deposits = await prisma.deposit.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 20 });
  return jsonData(deposits);
});

/**
 * POST /api/v1/deposits — create a deposit request (requires Idempotency-Key).
 * The balance changes only when the licensed partner confirms settlement via a signed webhook.
 */
export const POST = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireKyc: true });
  const input = await parseJson(req, depositSchema);
  const amountMinor = parseAmountField(input.amount, input.currency);
  const key = idempotencyKey(req);
  const result = await withIdempotency({ scope: "deposit", actorId: user.id, key, request: input, required: true }, async () => {
    const d = await createDeposit({ userId: user.id, currency: input.currency, amountMinor, method: input.method, idempotencyKey: key! });
    return {
      status: 201,
      body: { id: d.id, reference: d.reference, status: d.status, amountMinor: d.amountMinor, currency: d.currency, method: d.method, instructions: d.instructions, expiresAt: d.expiresAt },
    };
  });
  return jsonData(result.body, result.status, result.replayed ? { "idempotent-replayed": "true" } : undefined);
});
