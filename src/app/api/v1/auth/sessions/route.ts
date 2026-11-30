import { apiRoute, jsonData } from "@/lib/http/api";
import { listCustomerSessions } from "@/modules/auth/auth.service";
import { requireCustomer } from "@/modules/auth/session.service";

/** GET /api/v1/auth/sessions — signed-in devices. */
export const GET = apiRoute(async (req) => {
  const auth = await requireCustomer(req, { requireVerified: false });
  const sessions = await listCustomerSessions(auth.user.id);
  return jsonData(sessions.map((s) => ({ ...s, current: s.id === auth.session.id })));
});
