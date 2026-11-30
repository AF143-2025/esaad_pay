import { apiRoute, jsonData } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { verifyAuditChain } from "@/modules/audit/audit.service";

/** POST /api/v1/admin/audit-logs/verify — recompute the hash chain. */
export const POST = apiRoute(async (req) => {
  await requireAdmin(req, "audit.read");
  return jsonData(await verifyAuditChain());
});
