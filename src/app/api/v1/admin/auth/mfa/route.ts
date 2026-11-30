import { z } from "zod";
import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { otpCodeSchema } from "@/lib/validation";
import { confirmMfaEnrollment, startMfaEnrollment, verifyAdminMfa } from "@/modules/admin/admin-auth.service";
import { adminCookieName, assertAdminAccess, loadAdminSession, setSessionCookie } from "@/modules/auth/session.service";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("verify"), code: otpCodeSchema }),
  z.object({ action: z.literal("enroll_start") }),
  z.object({ action: z.literal("enroll_confirm"), code: otpCodeSchema }),
]);

/** POST /api/v1/admin/auth/mfa — verify a TOTP code, or enroll an authenticator on first sign-in. */
export const POST = apiRoute(async (req, { context }) => {
  const session = await loadAdminSession(req.cookies.get(adminCookieName())?.value);
  assertAdminAccess(session, undefined, { allowStages: ["PENDING_MFA", "PENDING_MFA_ENROLLMENT"] });
  const input = await parseJson(req, schema);
  if (input.action === "enroll_start") return jsonData(await startMfaEnrollment(session!));
  const created = input.action === "verify" ? await verifyAdminMfa(session!, input.code, context) : await confirmMfaEnrollment(session!, input.code, context);
  const res = jsonData({ next: "/admin" });
  setSessionCookie(res, "ADMIN", created.token, created.session.expiresAt);
  return res;
});
