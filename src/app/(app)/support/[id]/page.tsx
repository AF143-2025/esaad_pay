import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Paperclip } from "lucide-react";
import { ActionButton } from "@/components/client/action-button";
import { ApiForm } from "@/components/client/api-form";
import { Notice, PageHeader, Panel, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/config";
import { formatDateTime } from "@/lib/i18n/format";
import { formatTicketNumber } from "@/lib/ids";
import { isAppError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { requireCustomerPage } from "@/modules/auth/guards";
import { getCustomerTicket } from "@/modules/support/support.service";

export const metadata: Metadata = { title: "Ticket" };

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await getI18n();
  const { user } = await requireCustomerPage();
  const { id } = await params;
  let ticket;
  try {
    ticket = await getCustomerTicket(user.id, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const closed = ticket.status === "CLOSED";
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title={ticket.subject}
        lead={fmt(t.support.ticketNumber, { number: formatTicketNumber(ticket.number) })}
        back={{ href: "/support", label: t.support.title }}
        actions={
          <>
            <StatusBadge status={ticket.status} label={t.status.ticket[ticket.status]} />
            {!closed && <ActionButton endpoint={`/api/v1/support/tickets/${ticket.id}`} method="PATCH" label={t.support.closeTicket} variant="ghost" confirm={{ title: t.support.closeTicket }} />}
          </>
        }
      />
      <ol className="space-y-3">
        {ticket.messages.map((m) => {
          const mine = m.authorType === "CUSTOMER";
          return (
            <li key={m.id} className={cn("flex", mine ? "justify-start" : "justify-end")}>
              <div className={cn("max-w-[85%] rounded-2xl px-4 py-3", mine ? "bg-ink-600" : "border border-gold/25 bg-ink-700")}>
                <p className="text-xs font-medium text-mist-400">{mine ? t.support.you : t.support.team}</p>
                <p className="mt-1 whitespace-pre-wrap text-[0.95rem] leading-relaxed text-white">{m.body}</p>
                {m.attachmentIds.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {m.attachmentIds.map((fileId, i) => (
                      <li key={fileId}>
                        <a href={`/api/v1/files/${fileId}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-md bg-black/30 px-2 py-1 text-xs text-gold-200">
                          <Paperclip aria-hidden className="h-3 w-3" />
                          {t.support.attachments} {i + 1}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1.5 text-[0.7rem] text-mist-500">{formatDateTime(m.createdAt, locale)}</p>
              </div>
            </li>
          );
        })}
      </ol>
      {closed ? (
        <Notice tone="neutral">{t.support.closed}</Notice>
      ) : (
        <Panel className="p-5">
          <ApiForm endpoint={`/api/v1/support/tickets/${ticket.id}`} submitLabel={t.support.sendReply} fields={[{ name: "message", label: t.support.reply, type: "textarea", required: true }]} />
        </Panel>
      )}
    </div>
  );
}
