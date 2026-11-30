import type { Metadata } from "next";
import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { TicketForm } from "@/components/forms/ticket-form";
import { EmptyState, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { formatTicketNumber } from "@/lib/ids";
import { requireCustomerPage } from "@/modules/auth/guards";
import { listCustomerTickets } from "@/modules/support/support.service";

export const metadata: Metadata = { title: "Support" };

export default async function SupportPage() {
  const { t, locale } = await getI18n();
  const { user } = await requireCustomerPage();
  const tickets = await listCustomerTickets(user.id);
  return (
    <div className="space-y-6">
      <PageHeader title={t.support.title} lead={t.support.lead} />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <Panel>
          <PanelHeader title={t.support.title} />
          {tickets.length === 0 ? (
            <EmptyState icon={<MessagesSquare className="h-5 w-5" />} title={t.support.empty} />
          ) : (
            <ul className="divide-y divide-white/[0.05]">
              {tickets.map((ticket) => (
                <li key={ticket.id}>
                  <Link href={`/support/${ticket.id}`} className="flex items-start justify-between gap-3 px-5 py-4 hover:bg-white/[0.02]">
                    <span className="min-w-0">
                      <span className="block truncate text-[0.95rem] font-medium text-white">{ticket.subject}</span>
                      <span className="mt-0.5 block text-xs text-mist-500">
                        <span dir="ltr" className="num">{formatTicketNumber(ticket.number)}</span> — {t.ticketCategories[ticket.category]} — {formatDateTime(ticket.lastMessageAt, locale)}
                      </span>
                    </span>
                    <StatusBadge status={ticket.status} label={t.status.ticket[ticket.status]} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel>
          <PanelHeader title={t.support.newTicket} />
          <div className="p-5">
            <TicketForm />
          </div>
        </Panel>
      </div>
    </div>
  );
}
