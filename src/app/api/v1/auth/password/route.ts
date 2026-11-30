import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { changePasswordSchema } from "@/lib/validation";
import { changeCustomerPassword } from "@/modules/auth/auth.service";
import { requireCustomer } from "@/modules/auth/session.service";

/** POST /api/v1/auth/password — change password; signs out every other device. */
export const POST = apiRoute(async (req, { context }) => {
  const auth = await requireCustomer(req, { requireVerified: false });
  const input = await parseJson(req, changePasswordSchema);
  await changeCustomerPassword({ userId: auth.user.id, sessionId: auth.session.id, email: auth.user.email, phone: auth.user.phone }, input, context);
  return jsonData({ ok: true });
});
