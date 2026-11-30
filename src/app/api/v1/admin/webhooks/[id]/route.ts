import { apiRoute, jsonData } from "@/lib/http/api";
import { requireAdmin } from "@/modules/auth/session.service";
import { retryWebhookEvent } from "@/modules/webhooks/webhook.service";

/** POST /api/v1/admin/webhooks/:id — retry a failed event (idempotent processing). */
export const POST = apiRoute<{ id: string }>(async (req, { params, context }) => {
  const auth = await requireAdmin(req, "webhooks.manage");
  const outcome = await retryWebhookEvent(params.id, { id: auth.admin.id, email: auth.admin.email }, context);
  return jsonData(outcome.body);
});
