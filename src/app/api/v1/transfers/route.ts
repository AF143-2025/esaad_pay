import { apiRoute, idempotencyKey, jsonData, parseJson } from "@/lib/http/api";
import { parseAmountField } from "@/lib/http/amount";
import { transferSchema } from "@/lib/validation";
import { requireCustomer } from "@/modules/auth/session.service";
import { withIdempotency } from "@/modules/idempotency/idempotency.service";
import { createTransfer } from "@/modules/wallet/transfer.service";

/** POST /api/v1/transfers — instant internal transfer by recipient phone number (requires Idempotency-Key). */
export const POST = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireKyc: true });
  const input = await parseJson(req, transferSchema);
  const amountMinor = parseAmountField(input.amount, input.currency);
  const key = idempotencyKey(req);
  const result = await withIdempotency({ scope: "transfer", actorId: user.id, key, request: input, required: true }, async () => {
    const t = await createTransfer({ senderUserId: user.id, recipientPhone: input.recipientPhone, currency: input.currency, amountMinor, note: input.note, idempotencyKey: key! });
    return { status: 201, body: { id: t.id, reference: t.reference, status: t.status, amountMinor: t.amountMinor, feeMinor: t.feeMinor, currency: t.currency } };
  });
  return jsonData(result.body, result.status, result.replayed ? { "idempotent-replayed": "true" } : undefined);
});
