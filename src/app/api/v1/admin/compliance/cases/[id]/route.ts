import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { actorOf } from "@/lib/http/admin";
import { requireAdmin } from "@/modules/auth/session.service";
import { caseActionSchema, getCaseDetail, performCaseAction } from "@/modules/compliance/case.service";

/** GET /api/v1/admin/compliance/cases/:id */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  await requireAdmin(req, "compliance.read");
  return jsonData(await getCaseDetail(params.id));
});

/** POST /api/v1/admin/compliance/cases/:id — note | status | assign | str_draft | str_submit | str_approve | str_record_filing. */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req, "compliance.manage");
  const action = await parseJson(req, caseActionSchema);
  return jsonData(await performCaseAction(actorOf(auth), params.id, action, context));
});
