import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { ticketReplySchema } from "@/lib/validation";
import { requireCustomer } from "@/modules/auth/session.service";
import { customerCloseTicket, customerReply, getCustomerTicket } from "@/modules/support/support.service";

/** GET /api/v1/support/tickets/:id — ticket thread (internal notes excluded). */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  return jsonData(await getCustomerTicket(user.id, params.id));
});

/** POST /api/v1/support/tickets/:id — reply. */
export const POST = apiRoute<{ id: string }>(async (req, { params }) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  const input = await parseJson(req, ticketReplySchema);
  await customerReply(user.id, params.id, input);
  return jsonData({ ok: true }, 201);
});

/** PATCH /api/v1/support/tickets/:id — close the ticket. */
export const PATCH = apiRoute<{ id: string }>(async (req, { params }) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  await customerCloseTicket(user.id, params.id);
  return jsonData({ ok: true });
});
