import { apiRoute, jsonData } from "@/lib/http/api";
import { adminLogout } from "@/modules/admin/admin-auth.service";
import { adminCookieName, clearSessionCookie, loadAdminSession } from "@/modules/auth/session.service";

/** POST /api/v1/admin/auth/logout */
export const POST = apiRoute(async (req, { context }) => {
  const session = await loadAdminSession(req.cookies.get(adminCookieName())?.value);
  if (session) await adminLogout(session, context);
  const res = jsonData({ next: "/admin/login" });
  clearSessionCookie(res, "ADMIN");
  return res;
});
