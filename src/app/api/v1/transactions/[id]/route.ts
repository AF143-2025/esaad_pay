import { apiRoute, jsonData } from "@/lib/http/api";
import { requireCustomer } from "@/modules/auth/session.service";
import { getTransactionDetail } from "@/modules/transactions/transaction.service";

/** GET /api/v1/transactions/:id — transaction detail. */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  const { user } = await requireCustomer(req);
  const { user: _owner, ...tx } = await getTransactionDetail(params.id, { userId: user.id });
  return jsonData(tx);
});
