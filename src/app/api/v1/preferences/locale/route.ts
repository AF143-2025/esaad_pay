import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { localeSchema } from "@/lib/validation";
import { LOCALE_COOKIE } from "@/lib/i18n/config";
import { prisma } from "@/database/client";
import { customerCookieName, loadCustomerSession } from "@/modules/auth/session.service";

/** POST /api/v1/preferences/locale — switch language (works signed in or out). */
export const POST = apiRoute(async (req) => {
  const { locale } = await parseJson(req, localeSchema);
  const session = await loadCustomerSession(req.cookies.get(customerCookieName())?.value);
  if (session?.userId && session.stage === "ACTIVE") {
    await prisma.user.update({ where: { id: session.userId }, data: { preferredLocale: locale } });
  }
  const res = jsonData({ locale });
  res.cookies.set(LOCALE_COOKIE, locale, { path: "/", sameSite: "lax", maxAge: 31_536_000 });
  return res;
});
