import { z } from "zod";
import { apiRoute, jsonData, parseQuery } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { listKycApplications } from "@/modules/kyc/kyc.service";

/** GET /api/v1/admin/kyc — review queue. */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "kyc.read");
  const q = parseQuery(req, z.object({
    status: z.enum(["PENDING", "UNDER_REVIEW", "APPROVED", "REJECTED", "ADDITIONAL_INFO_REQUIRED"]).optional(),
    page: z.coerce.number().int().min(1).default(1),
  }));
  return jsonData(await listKycApplications(q));
});
