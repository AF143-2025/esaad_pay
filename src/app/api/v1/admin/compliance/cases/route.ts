import { z } from "zod";
import { apiRoute, jsonData, parseJson, parseQuery } from "@/lib/http/api";
import { actorOf } from "@/lib/http/admin";
import { requireAdmin } from "@/modules/auth/session.service";
import { caseCreateSchema, createCase, listCases } from "@/modules/compliance/case.service";

/** GET /api/v1/admin/compliance/cases */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "compliance.read");
  const q = parseQuery(req, z.object({
    status: z.enum(["OPEN", "INVESTIGATING", "PENDING_DECISION", "CLOSED_NO_ACTION", "CLOSED_REPORTED"]).optional(),
    page: z.coerce.number().int().min(1).default(1),
  }));
  return jsonData(await listCases(q));
});

/** POST /api/v1/admin/compliance/cases — open a case. */
export const POST = apiRoute(async (req, { context }) => {
  const auth = await requireAdmin(req, "compliance.manage");
  const input = await parseJson(req, caseCreateSchema);
  const c = await createCase(actorOf(auth), input, context);
  return jsonData({ id: c.id, reference: c.reference }, 201);
});
