import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { localeSchema } from "@/lib/validation";
import { LOCALE_COOKIE } from "@/lib/i18n/config";
import { prisma } from "@/database/client";
import { requireCustomer } from "@/modules/auth/session.service";

/** GET /api/v1/me — current customer profile summary. */
export const GET = apiRoute(async (req) => {
  const { user, profile } = await requireCustomer(req, { requireVerified: false });
  return jsonData({
    id: user.id,
    email: user.email,
    phone: user.phone,
    status: user.status,
    phoneVerified: !!user.phoneVerifiedAt,
    emailVerified: !!user.emailVerifiedAt,
    preferredLocale: user.preferredLocale,
    profile: { customerNumber: profile.customerNumber, fullName: profile.fullName, nameAr: profile.nameAr, nameEn: profile.nameEn, kycStatus: profile.kycStatus },
  });
});

/** PATCH /api/v1/me — update preferences (language). */
export const PATCH = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  const { locale } = await parseJson(req, localeSchema);
  await prisma.user.update({ where: { id: user.id }, data: { preferredLocale: locale } });
  const res = jsonData({ locale });
  res.cookies.set(LOCALE_COOKIE, locale, { path: "/", sameSite: "lax", maxAge: 31_536_000 });
  return res;
});
