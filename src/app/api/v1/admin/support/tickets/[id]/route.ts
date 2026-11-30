import { z } from "zod";
import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { adminReply, adminUpdateTicket, getTicketAdmin } from "@/modules/support/support.service";

/** GET /api/v1/admin/support/tickets/:id */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  await requireAdmin(req, "support.read");
  return jsonData(await getTicketAdmin(params.id));
});

/** POST /api/v1/admin/support/tickets/:id — reply to the customer or add an internal note. */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req, "support.reply");
  const input = await parseJson(req, z.object({ message: z.string().trim().min(1).max(4000), internal: z.coerce.boolean().default(false) }));
  const message = await adminReply({ id: auth.admin.id, email: auth.admin.email }, params.id, input, context);
  return jsonData({ id: message.id }, 201);
});

/** PATCH /api/v1/admin/support/tickets/:id — status, priority, assignee. */
export const PATCH = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req, "support.reply");
  const input = await parseJson(
    req,
    z.object({
      status: z.enum(["OPEN", "IN_PROGRESS", "WAITING_FOR_CUSTOMER", "RESOLVED", "CLOSED"]).optional(),
      priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
      assignedToId: z.string().nullable().optional(),
    }),
  );
  const ticket = await adminUpdateTicket({ id: auth.admin.id, email: auth.admin.email }, params.id, input, context);
  return jsonData({ id: ticket.id, status: ticket.status });
});
