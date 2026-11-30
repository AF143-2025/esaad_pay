import { z } from "zod";
import { apiRoute, jsonData, parseJson } from "@/lib/http/api";
import { requireCustomer } from "@/modules/auth/session.service";
import { markNotificationsRead } from "@/modules/notifications/notification.service";

/** POST /api/v1/notifications/read — mark some ({ ids }) or all ({}) notifications as read. */
export const POST = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  const { ids } = await parseJson(req, z.object({ ids: z.array(z.string()).max(200).optional() }));
  return jsonData({ updated: await markNotificationsRead(user.id, ids) });
});
