import { z } from "zod";
import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { approveCardRequest, rejectCardRequest } from "@/modules/cards/card.service";

/** POST /api/v1/admin/card-requests/:id — { action: approve (submit to issuer) | reject }. */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req, "cards.manage");
  const input = await parseJson(
    req,
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("approve"), note: z.string().trim().max(500).optional() }),
      z.object({ action: z.literal("reject"), reason: z.string().trim().min(5).max(500) }),
    ]),
  );
  const base = { adminId: auth.admin.id, adminEmail: auth.admin.email, requestId: params.id, context };
  const result = input.action === "approve" ? await approveCardRequest({ ...base, note: input.note }) : await rejectCardRequest({ ...base, reason: input.reason });
  return jsonData({ id: result.id, status: result.status, providerReference: result.providerReference });
});
