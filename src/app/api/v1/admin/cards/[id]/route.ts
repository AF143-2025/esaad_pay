import { z } from "zod";
import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { adminCardAction } from "@/modules/cards/card.service";

/** POST /api/v1/admin/cards/:id — { action: freeze | unfreeze | block, reason }. */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req, "cards.manage");
  const input = await parseJson(req, z.object({ action: z.enum(["freeze", "unfreeze", "block"]), reason: z.string().trim().min(5).max(300) }));
  const card = await adminCardAction({ adminId: auth.admin.id, adminEmail: auth.admin.email, cardId: params.id, ...input, context });
  return jsonData({ id: card.id, status: card.status });
});
