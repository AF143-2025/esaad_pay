import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { ticketCreateSchema } from "@/lib/validation";
import { requireCustomer } from "@/modules/auth/session.service";
import { createTicket, listCustomerTickets } from "@/modules/support/support.service";

/** GET /api/v1/support/tickets — the customer's tickets. */
export const GET = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  return jsonData(await listCustomerTickets(user.id));
});

/** POST /api/v1/support/tickets — open a ticket. */
export const POST = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  const input = await parseJson(req, ticketCreateSchema);
  const ticket = await createTicket(user.id, input);
  return jsonData({ id: ticket.id, number: ticket.number }, 201);
});
