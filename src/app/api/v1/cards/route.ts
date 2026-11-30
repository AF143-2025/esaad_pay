import { apiRoute, idempotencyKey, jsonData, parseJson } from "@/lib/http/api";
import { cardRequestSchema } from "@/lib/validation";
import { requireCustomer } from "@/modules/auth/session.service";
import { withIdempotency } from "@/modules/idempotency/idempotency.service";
import { listCustomerCards, requestCard } from "@/modules/cards/card.service";

/** GET /api/v1/cards — customer cards (masked: last 4 digits only, never PAN/CVV). */
export const GET = apiRoute(async (req) => {
  const { user } = await requireCustomer(req);
  const cards = await listCustomerCards(user.id);
  return jsonData(cards.map(({ providerCardToken: _token, ...card }) => card));
});

/** POST /api/v1/cards — request a virtual or physical card (requires approved KYC and Idempotency-Key). */
export const POST = apiRoute(async (req, { context }) => {
  const { user } = await requireCustomer(req, { requireKyc: true });
  const input = await parseJson(req, cardRequestSchema);
  const key = idempotencyKey(req);
  const result = await withIdempotency({ scope: "card-request", actorId: user.id, key, request: input, required: true }, async () => {
    const request = await requestCard({ userId: user.id, ...input, idempotencyKey: key!, context });
    return { status: 201, body: { requestId: request.id, reference: request.reference, cardId: request.cardId, status: request.status, feeMinor: request.feeMinor, currency: request.currency } };
  });
  return jsonData(result.body, result.status);
});
