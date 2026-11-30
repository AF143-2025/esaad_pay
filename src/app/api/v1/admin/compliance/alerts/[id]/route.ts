import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { actorOf } from "@/lib/http/admin";
import { requireAdmin } from "@/modules/auth/session.service";
import { alertReviewSchema, reviewAlert } from "@/modules/compliance/case.service";

/** POST /api/v1/admin/compliance/alerts/:id — { action: dismiss | escalate, note, caseId? }. */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req, "compliance.manage");
  const input = await parseJson(req, alertReviewSchema);
  return jsonData(await reviewAlert(actorOf(auth), params.id, input, context));
});
