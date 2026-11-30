import { z } from "zod";
import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { adminLogin } from "@/modules/admin/admin-auth.service";
import { setSessionCookie } from "@/modules/auth/session.service";

/** POST /api/v1/admin/auth/login — password step; TOTP verification or enrollment follows. */
export const POST = apiRoute(async (req, { context }) => {
  const input = await parseJson(req, z.object({ email: z.string().trim().min(3).max(254), password: z.string().min(1).max(128) }));
  const result = await adminLogin(input, context);
  const res = jsonData({ stage: result.stage, next: result.stage === "PENDING_MFA" ? "/admin/mfa" : "/admin/mfa?enroll=1" });
  setSessionCookie(res, "ADMIN", result.token, result.session.expiresAt);
  return res;
});
