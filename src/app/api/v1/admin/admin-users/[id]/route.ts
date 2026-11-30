import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { adminUpdateSchema, updateAdmin } from "@/modules/admin/admin-user.service";

/** PATCH /api/v1/admin/admin-users/:id — change role or enable/disable. */
export const PATCH = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req, "admins.manage");
  const input = await parseJson(req, adminUpdateSchema);
  return jsonData(await updateAdmin({ id: auth.admin.id, email: auth.admin.email }, params.id, input, context));
});
