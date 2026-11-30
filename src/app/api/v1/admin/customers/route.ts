import { z } from "zod";
import { apiRoute, jsonData, parseQuery } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { searchCustomers } from "@/modules/admin/customer-admin.service";

const querySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["PENDING_VERIFICATION", "ACTIVE", "SUSPENDED", "CLOSED"]).optional(),
  kycStatus: z.enum(["NOT_SUBMITTED", "PENDING", "UNDER_REVIEW", "APPROVED", "REJECTED", "ADDITIONAL_INFO_REQUIRED"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

/** GET /api/v1/admin/customers — search customers. */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "customers.read");
  const result = await searchCustomers(parseQuery(req, querySchema));
  return jsonData({ ...result, items: result.items.map(({ passwordHash: _p, ...u }) => u) });
});
