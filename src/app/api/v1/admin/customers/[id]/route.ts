import { z } from "zod";
import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { getCustomerDetail, setCustomerSuspension } from "@/modules/admin/customer-admin.service";

/** GET /api/v1/admin/customers/:id — full customer profile for operations. */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  await requireAdmin(req, "customers.read");
  return jsonData(await getCustomerDetail(params.id));
});

/** POST /api/v1/admin/customers/:id — { action: suspend | reactivate, reason }. */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req, "customers.manage");
  const input = await parseJson(req, z.object({ action: z.enum(["suspend", "reactivate"]), reason: z.string().trim().min(10, "min_10").max(500) }));
  return jsonData(await setCustomerSuspension({ id: auth.admin.id, email: auth.admin.email }, params.id, input.action, input.reason, context));
});
