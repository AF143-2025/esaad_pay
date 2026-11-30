import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { DataTable, PageHeader, Pagination, Panel, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { formatTicketNumber } from "@/lib/ids";
import { clampInt } from "@/lib/utils";
import { requireAdminPage } from "@/modules/auth/guards";
import { listTicketsAdmin } from "@/modules/support/support.service";

export const metadata: Metadata = { title: "Support" };
const STATUSES = ["OPEN", "IN_PROGRESS", "WAITING_FOR_CUSTOMER", "RESOLVED", "CLOSED"] as const;
const PRIORITIES = ["URGENT", "HIGH", "NORMAL", "LOW"] as const;

export default async function AdminSupportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  await requireAdminPage("support.read");
  const sp = await searchParams;
  const s = t.admin.support;
  const status = STATUSES.find((v) => v === sp.status);
  const priority = PRIORITIES.find((v) => v === sp.priority);
  const q = sp.q?.trim().slice(0, 80) || undefined;
  const page = clampInt(sp.page, 1, 10_000, 1);
  const result = await listTicketsAdmin({ status, priority, q, page });
  const keep = Object.fromEntries(Object.entries({ status, priority, q }).filter((e): e is [string, string] => !!e[1]));

  return (
    <div className="space-y-6">
      <PageHeader title={s.queue} lead={status ? undefined : s.openOnly} />
      <Panel className="p-4">
        <form method="get" className="flex flex-wrap gap-3">
          <Input name="q" defaultValue={q} placeholder={s.searchPlaceholder} aria-label={t.common.search} className="min-w-[14rem] flex-1" />
          <Select name="status" defaultValue={status ?? ""} aria-label={t.common.status} className="w-52">
            <option value="">{t.common.status}: {t.common.all}</option>
            {STATUSES.map((v) => <option key={v} value={v}>{v === "WAITING_FOR_CUSTOMER" ? s.waitingForCustomer : t.status.ticket[v]}</option>)}
          </Select>
          <Select name="priority" defaultValue={priority ?? ""} aria-label={s.priority} className="w-44">
            <option value="">{s.priority}: {t.common.all}</option>
            {PRIORITIES.map((v) => <option key={v} value={v}>{t.priorities[v]}</option>)}
          </Select>
          <Button type="submit" variant="secondary">{t.common.search}</Button>
        </form>
      </Panel>
      <Panel>
        <DataTable
          rows={result.items}
          rowKey={(tk) => tk.id}
          empty={t.admin.noResults}
          columns={[
            { key: "no", header: "#", cell: (tk) => <Link href={`/admin/support/${tk.id}`} dir="ltr" className="num font-medium text-white hover:text-gold">{formatTicketNumber(tk.number)}</Link> },
            { key: "subject", header: t.support.subject, cell: (tk) => <Link href={`/admin/support/${tk.id}`} className="hover:text-gold">{tk.subject}</Link> },
            { key: "from", header: t.common.customer, cell: (tk) => (tk.user ? tk.user.profile?.fullName ?? tk.user.email : <span>{tk.guestName} <span className="text-xs text-mist-500">({s.guest})</span></span>) },
            { key: "cat", header: s.category, cell: (tk) => t.ticketCategories[tk.category] },
            { key: "priority", header: s.priority, cell: (tk) => <StatusBadge tone={tk.priority === "URGENT" || tk.priority === "HIGH" ? "negative" : "neutral"} label={t.priorities[tk.priority]} /> },
            { key: "status", header: t.common.status, cell: (tk) => <StatusBadge status={tk.status} label={tk.status === "WAITING_FOR_CUSTOMER" ? s.waitingForCustomer : t.status.ticket[tk.status]} /> },
            { key: "assignee", header: s.assignee, cell: (tk) => tk.assignedTo?.name ?? <span className="text-mist-500">{s.unassigned}</span> },
            { key: "last", header: s.lastMessage, cell: (tk) => formatDateTime(tk.lastMessageAt, locale) },
          ]}
        />
        <Pagination page={result.page} pages={result.pages} hrefFor={(p) => `/admin/support?${new URLSearchParams({ ...keep, page: String(p) })}`} labels={{ previous: t.common.previous, next: t.common.nextPage, pageOf: t.common.pageOf }} />
      </Panel>
    </div>
  );
}
