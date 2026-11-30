import { apiRoute, jsonData } from "@/lib/http/api";
import { prisma } from "@/database/client";
import { requireAdmin } from "@/modules/auth/session.service";
import { getProviderStatus } from "@/providers/registry";

/** GET /api/v1/admin/settings — current settings, provider status and approved exchange rates. */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "settings.read");
  const [settings, rates] = await Promise.all([
    prisma.systemSetting.findMany({ orderBy: { key: "asc" } }),
    prisma.exchangeRate.findMany({ orderBy: { effectiveAt: "desc" }, take: 20 }),
  ]);
  return jsonData({ provider: getProviderStatus(), settings, rates });
});
