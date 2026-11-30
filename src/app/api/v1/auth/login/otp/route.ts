import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { AppError } from "@/lib/errors";
import { loginOtpSchema } from "@/lib/validation";
import { completeLoginOtp } from "@/modules/auth/auth.service";
import { requireCustomer, setSessionCookie } from "@/modules/auth/session.service";

/** POST /api/v1/auth/login/otp — second login step (SMS code). Rotates the session token. */
export const POST = apiRoute(async (req, { context }) => {
  const auth = await requireCustomer(req, { allowPendingOtp: true, requireVerified: false });
  if (auth.session.stage !== "PENDING_OTP") throw new AppError("INVALID_STATE", "No sign-in code is pending");
  const { code } = await parseJson(req, loginOtpSchema);
  const created = await completeLoginOtp({ id: auth.session.id, userId: auth.user.id }, code, context);
  const res = jsonData({ next: auth.user.phoneVerifiedAt && auth.user.emailVerifiedAt ? "/dashboard" : "/verify" });
  setSessionCookie(res, "CUSTOMER", created.token, created.session.expiresAt);
  return res;
});
