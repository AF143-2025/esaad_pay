import { apiRoute, jsonData } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { runReconciliation } from "@/modules/reports/report.service";

/** POST /api/v1/admin/ledger/reconciliation — compare our statuses with the provider's view. */
export const POST = apiRoute(async (req, { context }) => {
  const auth = await requireAdmin(req, "reconciliation.run");
  return jsonData(await runReconciliation({ id: auth.admin.id, email: auth.admin.email }, context));
});
