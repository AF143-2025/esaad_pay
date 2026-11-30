import { apiRoute, jsonData } from "@/lib/http/api";
import { AppError } from "@/lib/errors";
import { revokeCustomerSession } from "@/modules/auth/auth.service";
import { requireCustomer } from "@/modules/auth/session.service";

/** DELETE /api/v1/auth/sessions/:id — sign out another device. */
export const DELETE = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireCustomer(req, { requireVerified: false });
  if (params.id === auth.session.id) throw new AppError("INVALID_STATE", "Use sign out for the current device");
  await revokeCustomerSession(auth.user.id, params.id, context);
  return jsonData({ ok: true });
});
