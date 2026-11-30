import { apiRoute, idempotencyKey, jsonData, parseJson } from "@/lib/http/api";
import { parseAmountField } from "@/lib/http/amount";
import { withdrawalSchema } from "@/lib/validation";
import { prisma } from "@/database/client";
import { requireCustomer } from "@/modules/auth/session.service";
import { withIdempotency } from "@/modules/idempotency/idempotency.service";
import { createWithdrawal } from "@/modules/wallet/withdrawal.service";

/** GET /api/v1/withdrawals — recent withdrawals (destination masked). */
export const GET = apiRoute(async (req) => {
  const { user } = await requireCustomer(req);
  const items = await prisma.withdrawal.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, reference: true, status: true, amountMinor: true, feeMinor: true, currency: true, destinationMasked: true, createdAt: true, completedAt: true },
  });
  return jsonData(items);
});

/** POST /api/v1/withdrawals — withdraw to an Iraqi IBAN (requires Idempotency-Key). */
export const POST = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireKyc: true });
  const input = await parseJson(req, withdrawalSchema);
  const amountMinor = parseAmountField(input.amount, input.currency);
  const key = idempotencyKey(req);
  const result = await withIdempotency({ scope: "withdrawal", actorId: user.id, key, request: input, required: true }, async () => {
    const w = await createWithdrawal({ userId: user.id, currency: input.currency, amountMinor, bankName: input.bankName, accountHolder: input.accountHolder, iban: input.iban, idempotencyKey: key! });
    return { status: 201, body: { id: w.id, reference: w.reference, status: w.status, amountMinor: w.amountMinor, feeMinor: w.feeMinor, currency: w.currency, destination: w.destinationMasked } };
  });
  return jsonData(result.body, result.status, result.replayed ? { "idempotent-replayed": "true" } : undefined);
});
