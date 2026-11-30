import { apiRoute, jsonData } from "@/lib/http/api";
import { requireCustomer } from "@/modules/auth/session.service";
import { countUnread, listInAppNotifications } from "@/modules/notifications/notification.service";

/** GET /api/v1/notifications — in-app notifications and unread count. */
export const GET = apiRoute(async (req) => {
  const { user } = await requireCustomer(req, { requireVerified: false });
  const [items, unread] = await Promise.all([listInAppNotifications(user.id), countUnread(user.id)]);
  return jsonData({ items, unread });
});
