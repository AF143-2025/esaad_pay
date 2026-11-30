import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { loginSchema } from "@/lib/validation";
import { LOCALE_COOKIE } from "@/lib/i18n/config";
import { prisma } from "@/database/client";
import { loginCustomer } from "@/modules/auth/auth.service";
import { setSessionCookie } from "@/modules/auth/session.service";

function safeNext(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/api") ? value : "/dashboard";
}

/** POST /api/v1/auth/login — password step. Returns stage PENDING_OTP when an SMS code is required. */
export const POST = apiRoute(async (req, { context }) => {
  const input = await parseJson(req, loginSchema);
  const result = await loginCustomer(input, context);
  const next = result.stage === "PENDING_OTP" ? null : result.verified ? safeNext(req.nextUrl.searchParams.get("next")) : "/verify";
  const res = jsonData({
    stage: result.stage,
    next,
    otp: result.otp ? { destination: result.otp.destination, expiresAt: result.otp.expiresAt, sandboxCode: result.otp.sandboxCode } : undefined,
  });
  setSessionCookie(res, "CUSTOMER", result.token, result.session.expiresAt);
  const user = await prisma.user.findUnique({ where: { id: result.session.userId! }, select: { preferredLocale: true } });
  if (user) res.cookies.set(LOCALE_COOKIE, user.preferredLocale === "en" ? "en" : "ar", { path: "/", sameSite: "lax", maxAge: 31_536_000 });
  return res;
});
