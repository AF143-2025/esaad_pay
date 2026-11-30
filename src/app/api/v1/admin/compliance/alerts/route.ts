import { z } from "zod";
import { apiRoute, jsonData, parseQuery } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { listAlerts } from "@/modules/compliance/case.service";

/** GET /api/v1/admin/compliance/alerts — AML alert queue. */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "compliance.read");
  const q = parseQuery(req, z.object({ status: z.enum(["OPEN", "DISMISSED", "ESCALATED"]).optional(), page: z.coerce.number().int().min(1).default(1) }));
  return jsonData(await listAlerts(q));
});
