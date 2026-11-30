import { z } from "zod";
import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { actorOf } from "@/lib/http/admin";
import { requireAdmin } from "@/modules/auth/session.service";
import { decideApprovalRequest } from "@/modules/approvals/approval.service";

/** POST /api/v1/admin/approvals/:id — { decision: APPROVE | REJECT, note } (checker ≠ maker). */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req);
  const input = await parseJson(req, z.object({ decision: z.enum(["APPROVE", "REJECT"]), note: z.string().trim().max(1000).optional() }));
  const result = await decideApprovalRequest(actorOf(auth), params.id, input.decision, input.note, context);
  return jsonData({ id: result.id, status: result.status, result: result.result });
});
