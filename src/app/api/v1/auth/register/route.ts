import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { registerSchema } from "@/lib/validation";
import { LOCALE_COOKIE } from "@/lib/i18n/config";
import { registerCustomer } from "@/modules/auth/auth.service";
import { setSessionCookie } from "@/modules/auth/session.service";
import type { IssuedOtp } from "@/modules/auth/otp.service";

const otpView = (o: IssuedOtp) => ({ destination: o.destination, expiresAt: o.expiresAt, sandboxCode: o.sandboxCode });

/** POST /api/v1/auth/register — create a customer account and start phone + e-mail verification. */
export const POST = apiRoute(async (req, { context }) => {
  const input = await parseJson(req, registerSchema);
  const result = await registerCustomer(input, context);
  const res = jsonData({ userId: result.user.id, next: "/verify", otp: { phone: otpView(result.otp.phone), email: otpView(result.otp.email) } }, 201);
  setSessionCookie(res, "CUSTOMER", result.token, result.session.expiresAt);
  res.cookies.set(LOCALE_COOKIE, input.locale ?? "ar", { path: "/", sameSite: "lax", maxAge: 31_536_000 });
  return res;
});
