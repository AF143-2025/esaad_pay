import { apiRoute, jsonData } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { getDashboardMetrics } from "@/modules/reports/report.service";

/** GET /api/v1/admin/metrics — dashboard metrics. */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "dashboard.view");
  return jsonData(await getDashboardMetrics());
});
