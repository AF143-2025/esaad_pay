import { apiRoute, jsonData } from "@/lib/http/api";
import { requireCustomer } from "@/modules/auth/session.service";
import { listTransactions, parseTransactionQuery } from "@/modules/transactions/transaction.service";

/** GET /api/v1/transactions — search, category/status/currency filters, date range, pagination. */
export const GET = apiRoute(async (req) => {
  const { user } = await requireCustomer(req);
  const query = parseTransactionQuery(Object.fromEntries(req.nextUrl.searchParams.entries()));
  return jsonData(await listTransactions(query, { userId: user.id }));
});
