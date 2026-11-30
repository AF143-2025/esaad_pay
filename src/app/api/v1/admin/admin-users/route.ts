import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { adminCreateSchema, createAdmin, listAdmins } from "@/modules/admin/admin-user.service";

/** GET /api/v1/admin/admin-users */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "admins.manage");
  return jsonData(await listAdmins());
});

/** POST /api/v1/admin/admin-users — create an administrator (must enroll MFA on first sign-in). */
export const POST = apiRoute(async (req, { context }) => {
  const auth = await requireAdmin(req, "admins.manage");
  const input = await parseJson(req, adminCreateSchema);
  return jsonData(await createAdmin({ id: auth.admin.id, email: auth.admin.email }, input, context), 201);
});
