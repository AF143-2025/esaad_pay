import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiForm } from "@/components/client/api-form";
import { DescriptionList, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { isAppError } from "@/lib/errors";
import { formatTicketNumber } from "@/lib/ids";
import { cn } from "@/lib/utils";
import { requireAdminPage } from "@/modules/auth/guards";
import { getTicketAdmin } from "@/modules/support/support.service";

export const metadata: Metadata = { title: "Support ticket" };
const STATUSES = ["OPEN", "IN_PROGRESS", "WAITING_FOR_CUSTOMER", "RESOLVED", "CLOSED"] as const;
const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;

export default async function AdminTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("support.read");
  const { id } = await params;
  let ticket;
  try {
    ticket = await getTicketAdmin(id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const s = t.admin.support;
  const canReply = auth.permissions.has("support.reply");
  const agents = canReply
    ? await prisma.adminUser.findMany({
        where: { status: "ACTIVE", deletedAt: null, role: { permissions: { some: { permission: { key: "support.reply" } } } } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const statusLabel = (v: (typeof STATUSES)[number]) => (v === "WAITING_FOR_CUSTOMER" ? s.waitingForCustomer : t.status.ticket[v]);
  const endpoint = `/api/v1/admin/support/tickets/${ticket.id}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={ticket.subject}
        lead={<span dir="ltr" className="num">{formatTicketNumber(ticket.number)}</span>}
        back={{ href: "/admin/support", label: s.queue }}
        actions={<StatusBadge status={ticket.status} label={statusLabel(ticket.status)} />}
      />
      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <Panel>
          <PanelHeader title={s.thread} />
          <ol className="space-y-3 p-5">
            {ticket.messages.map((m) => {
              const fromStaff = m.authorType === "ADMIN" || m.authorType === "SYSTEM";
              return (
                <li key={m.id} className={cn("flex", fromStaff ? "justify-end" : "justify-start")}>
                  <div
                    className={cn(
                      "max-w-[85%] rounded-2xl px-4 py-3",
                      m.isInternal ? "border border-dashed border-caution/40 bg-caution-soft" : fromStaff ? "bg-gold/10" : "bg-white/[0.04]",
                    )}
                  >
                    <p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-mist-400">
                      <span className="text-mist-200">{m.authorAdmin?.name ?? s.authors[m.authorType]}</span>
                      {m.isInternal && <StatusBadge tone="caution" label={s.internalBadge} />}
                      <span>{formatDateTime(m.createdAt, locale)}</span>
                    </p>
                    <p className="whitespace-pre-line text-sm text-mist-50">{m.body}</p>
                    {m.attachmentIds.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-2 text-xs">
                        {m.attachmentIds.map((fileId, i) => (
                          <li key={fileId}>
                            <a href={`/api/v1/admin/files/${fileId}`} target="_blank" rel="noopener" className="text-gold-200 underline-offset-2 hover:underline">
                              {t.support.attachments} {i + 1}
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {canReply && ticket.status !== "CLOSED" && (
            <div className="border-t border-white/[0.06] p-5">
              <ApiForm
                endpoint={endpoint}
                submitLabel={s.send}
                successMessage={s.sent}
                fields={[
                  { name: "message", label: s.reply, type: "textarea", required: true },
                  { name: "internal", label: s.internalNote, type: "checkbox" },
                ]}
              />
            </div>
          )}
        </Panel>

        <div className="space-y-6">
          <Panel>
            <PanelHeader title={t.common.details} />
            <DescriptionList
              items={[
                ticket.user
                  ? { label: t.common.customer, value: <Link href={`/admin/customers/${ticket.user.id}`} className="hover:text-gold">{ticket.user.profile?.fullName ?? ticket.user.email}</Link> }
                  : { label: s.guestContact, value: <span className="flex flex-col items-end"><span>{ticket.guestName}</span><span dir="ltr" className="text-xs text-mist-400">{ticket.guestEmail}</span>{ticket.guestPhone && <span dir="ltr" className="num text-xs text-mist-400">{ticket.guestPhone}</span>}</span> },
                ...(ticket.user ? [{ label: t.auth.phone, value: <span dir="ltr" className="num">{ticket.user.phone}</span> }] : []),
                ...(ticket.user?.profile ? [{ label: "KYC", value: <StatusBadge status={ticket.user.profile.kycStatus} label={t.status.kyc[ticket.user.profile.kycStatus]} /> }] : []),
                { label: s.category, value: t.ticketCategories[ticket.category] },
                { label: s.priority, value: t.priorities[ticket.priority] },
                { label: s.assignee, value: ticket.assignedTo?.name ?? s.unassigned },
                { label: t.common.created, value: formatDateTime(ticket.createdAt, locale) },
              ]}
            />
          </Panel>
          {canReply && (
            <Panel>
              <PanelHeader title={s.update} />
              <div className="p-5">
                <ApiForm
                  endpoint={endpoint}
                  method="PATCH"
                  submitLabel={s.update}
                  successMessage={s.updated}
                  resetOnSuccess={false}
                  variant="secondary"
                  fields={[
                    { name: "status", label: t.common.status, type: "select", required: true, defaultValue: ticket.status, options: STATUSES.map((v) => ({ value: v, label: statusLabel(v) })) },
                    { name: "priority", label: s.priority, type: "select", required: true, defaultValue: ticket.priority, options: PRIORITIES.map((v) => ({ value: v, label: t.priorities[v] })) },
                    { name: "assignedToId", label: s.assignee, type: "select", defaultValue: ticket.assignedTo?.id ?? "", options: agents.map((a) => ({ value: a.id, label: a.name })) },
                  ]}
                />
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
