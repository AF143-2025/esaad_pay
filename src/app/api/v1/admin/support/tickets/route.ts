import { z } from "zod";
import { apiRoute, jsonData, parseQuery } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { listTicketsAdmin } from "@/modules/support/support.service";

/** GET /api/v1/admin/support/tickets */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "support.read");
  const q = parseQuery(req, z.object({
    status: z.enum(["OPEN", "IN_PROGRESS", "WAITING_FOR_CUSTOMER", "RESOLVED", "CLOSED"]).optional(),
    priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
  }));
  return jsonData(await listTicketsAdmin(q));
});
