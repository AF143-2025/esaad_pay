import { apiRoute, jsonData } from "@/lib/http/api";
import { logoutCustomer } from "@/modules/auth/auth.service";
import { clearSessionCookie, customerCookieName, loadCustomerSession } from "@/modules/auth/session.service";

/** POST /api/v1/auth/logout — revoke the current session. */
export const POST = apiRoute(async (req, { context }) => {
  const session = await loadCustomerSession(req.cookies.get(customerCookieName())?.value);
  if (session?.userId) await logoutCustomer(session.id, session.userId, context);
  const res = jsonData({ next: "/login" });
  clearSessionCookie(res, "CUSTOMER");
  return res;
});
