import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { cardActionSchema } from "@/lib/validation";
import { requireCustomer } from "@/modules/auth/session.service";
import { customerCardAction } from "@/modules/cards/card.service";

/** POST /api/v1/cards/:id/actions — { action: freeze | unfreeze | activate | replace }. */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const { user } = await requireCustomer(req, { requireKyc: true });
  const action = await parseJson(req, cardActionSchema);
  const result = await customerCardAction(user.id, params.id, action, context);
  return jsonData({ id: result.id, status: result.status });
});
