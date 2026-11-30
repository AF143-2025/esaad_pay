import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { contactSchema } from "@/lib/validation";
import { createGuestTicket } from "@/modules/support/support.service";

/** POST /api/v1/contact — public contact form (rate limited, honeypot protected). */
export const POST = apiRoute(async (req, { context }) => {
  const input = await parseJson(req, contactSchema);
  if (input.website) return jsonData({ ok: true }, 202);
  await createGuestTicket(input, context);
  return jsonData({ ok: true }, 201);
});
