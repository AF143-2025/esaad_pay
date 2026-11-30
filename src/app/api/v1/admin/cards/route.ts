import { apiRoute, jsonData } from "@/lib/http/api";
import { prisma } from "@/database/client";
import { requireAdmin } from "@/modules/auth/session.service";

/** GET /api/v1/admin/cards — card requests and issued cards (never PAN/CVV; tokens omitted). */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "cards.read");
  const [requests, cards] = await Promise.all([
    prisma.cardRequest.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { user: { select: { email: true, profile: { select: { fullName: true, customerNumber: true } } } } } }),
    prisma.card.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, userId: true, network: true, productType: true, form: true, currency: true, status: true, last4: true, deliveryStatus: true, issuedAt: true, createdAt: true },
    }),
  ]);
  return jsonData({ requests, cards });
});
