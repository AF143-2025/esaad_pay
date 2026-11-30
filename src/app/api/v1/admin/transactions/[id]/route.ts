import { apiRoute, jsonData } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { getTransactionDetail } from "@/modules/transactions/transaction.service";

/** GET /api/v1/admin/transactions/:id — detail including ledger postings. */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  const auth = await requireAdmin(req, "transactions.read");
  return jsonData(await getTransactionDetail(params.id, { includeLedger: auth.permissions.has("ledger.read") }));
});
