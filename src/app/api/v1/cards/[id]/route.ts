import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { cardControlsSchema } from "@/lib/validation";
import { requireCustomer } from "@/modules/auth/session.service";
import { getCustomerCard, updateCardControls } from "@/modules/cards/card.service";

/** GET /api/v1/cards/:id — card detail with recent activity. */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  const { user } = await requireCustomer(req);
  const { providerCardToken: _token, ...card } = await getCustomerCard(user.id, params.id);
  return jsonData(card);
});

/** PATCH /api/v1/cards/:id — online/international toggles and spending limits. */
export const PATCH = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const { user } = await requireCustomer(req, { requireKyc: true });
  const input = await parseJson(req, cardControlsSchema);
  const { providerCardToken: _token, ...card } = await updateCardControls(user.id, params.id, input, context);
  return jsonData(card);
});
