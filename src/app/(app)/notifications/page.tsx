import type { Metadata } from "next";
import { BellOff } from "lucide-react";
import { ActionButton } from "@/components/client/action-button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { cn } from "@/lib/utils";
import { requireCustomerPage } from "@/modules/auth/guards";
import { listInAppNotifications } from "@/modules/notifications/notification.service";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const { t, locale } = await getI18n();
  const { user } = await requireCustomerPage();
  const items = await listInAppNotifications(user.id, { take: 100 });
  const unread = items.some((n) => !n.readAt);
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title={t.notifications.title}
        actions={unread ? <ActionButton endpoint="/api/v1/notifications/read" body={{}} label={t.notifications.markAllRead} variant="secondary" /> : undefined}
      />
      <Panel>
        {items.length === 0 ? (
          <EmptyState icon={<BellOff className="h-5 w-5" />} title={t.notifications.empty} />
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {items.map((n) => (
              <li key={n.id} className="flex gap-3 px-5 py-4">
                <span aria-hidden className={cn("mt-2 h-2 w-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-gold")} />
                <div className="min-w-0">
                  <p className={cn("text-[0.95rem]", n.readAt ? "text-mist-200" : "font-medium text-white")}>
                    {n.title}
                    {!n.readAt && <span className="sr-only"> ({t.notifications.unread})</span>}
                  </p>
                  <p className="mt-0.5 text-sm text-mist-400">{n.body}</p>
                  <p className="mt-1 text-xs text-mist-500">{formatDateTime(n.createdAt, locale)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
