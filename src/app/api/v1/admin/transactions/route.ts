import { apiRoute, jsonData } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { listTransactions, parseTransactionQuery } from "@/modules/transactions/transaction.service";

/** GET /api/v1/admin/transactions — all transactions with filters. */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "transactions.read");
  const params = Object.fromEntries(req.nextUrl.searchParams.entries());
  return jsonData(await listTransactions(parseTransactionQuery(params), { userId: params.userId || undefined }));
});
