import { apiRoute, jsonData } from "@/lib/http/api";
import { prisma } from "@/database/client";
import { requireAdmin } from "@/modules/auth/session.service";

/** GET /api/v1/admin/webhooks — recent provider webhook events. */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "webhooks.manage");
  const status = req.nextUrl.searchParams.get("status");
  const events = await prisma.webhookEvent.findMany({
    where: status === "FAILED" || status === "PROCESSED" || status === "RECEIVED" ? { status } : undefined,
    orderBy: { receivedAt: "desc" },
    take: 100,
  });
  return jsonData(events);
});
