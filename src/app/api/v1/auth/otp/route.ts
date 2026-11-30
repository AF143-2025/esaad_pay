import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { AppError } from "@/lib/errors";
import { otpSendSchema } from "@/lib/validation";
import { issueOtp } from "@/modules/auth/otp.service";
import { requireCustomer } from "@/modules/auth/session.service";

/** POST /api/v1/auth/otp — send (or resend) a one-time code for phone, e-mail or login verification. */
export const POST = apiRoute(async (req, { context }) => {
  const { purpose } = await parseJson(req, otpSendSchema);
  const auth = await requireCustomer(req, { allowPendingOtp: purpose === "LOGIN", requireVerified: false });
  if (purpose === "LOGIN" && auth.session.stage !== "PENDING_OTP") throw new AppError("INVALID_STATE", "No sign-in is pending");
  if (purpose !== "LOGIN" && auth.session.stage !== "ACTIVE") throw new AppError("UNAUTHENTICATED", "Sign in first");
  if (purpose === "PHONE_VERIFICATION" && auth.user.phoneVerifiedAt) throw new AppError("INVALID_STATE", "Phone already verified");
  if (purpose === "EMAIL_VERIFICATION" && auth.user.emailVerifiedAt) throw new AppError("INVALID_STATE", "E-mail already verified");
  const otp = await issueOtp({ userId: auth.user.id, purpose, sessionId: purpose === "LOGIN" ? auth.session.id : undefined, ip: context.ip });
  return jsonData({ destination: otp.destination, expiresAt: otp.expiresAt, sandboxCode: otp.sandboxCode });
});
