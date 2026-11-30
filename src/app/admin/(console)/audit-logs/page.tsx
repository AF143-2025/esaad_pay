import type { Metadata } from "next";
import { AuditChainVerifier } from "@/components/admin/integrity-tools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { DataTable, PageHeader, Pagination, Panel } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { clampInt } from "@/lib/utils";
import { requireAdminPage } from "@/modules/auth/guards";

export const metadata: Metadata = { title: "Audit log" };
const PAGE_SIZE = 50;

export default async function AdminAuditLogPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  await requireAdminPage("audit.read");
  const sp = await searchParams;
  const a = t.admin.audit;
  const clean = (v?: string) => v?.trim().slice(0, 80) || undefined;
  const filters = { action: clean(sp.action), actorId: clean(sp.actorId), entityId: clean(sp.entityId) };
  const page = clampInt(sp.page, 1, 100_000, 1);
  const where = {
    ...(filters.action ? { action: { contains: filters.action } } : {}),
    ...(filters.actorId ? { actorId: filters.actorId } : {}),
    ...(filters.entityId ? { entityId: filters.entityId } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.auditLog.findMany({ where, orderBy: { id: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.auditLog.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const keep = Object.fromEntries(Object.entries(filters).filter((e): e is [string, string] => !!e[1]));

  return (
    <div className="space-y-6">
      <PageHeader title={a.title} lead={a.lead} actions={<AuditChainVerifier />} />
      <Panel className="p-4">
        <form method="get" className="flex flex-wrap gap-3">
          <Input name="action" defaultValue={filters.action} placeholder={a.filterAction} aria-label={a.filterAction} dir="ltr" className="min-w-[12rem] flex-1" />
          <Input name="actorId" defaultValue={filters.actorId} placeholder={a.filterActor} aria-label={a.filterActor} dir="ltr" className="min-w-[12rem] flex-1" />
          <Input name="entityId" defaultValue={filters.entityId} placeholder={a.filterEntity} aria-label={a.filterEntity} dir="ltr" className="min-w-[12rem] flex-1" />
          <Button type="submit" variant="secondary">{t.common.search}</Button>
        </form>
      </Panel>
      <Panel>
        <DataTable
          rows={items}
          rowKey={(l) => l.id.toString()}
          empty={t.admin.noResults}
          columns={[
            { key: "id", header: a.record, cell: (l) => <span dir="ltr" className="num text-mist-400">{l.id.toString()}</span> },
            { key: "at", header: t.common.date, cell: (l) => formatDateTime(l.createdAt, locale) },
            { key: "actor", header: a.actor, cell: (l) => <span className="flex flex-col"><span>{l.actorLabel ?? l.actorType}</span><span className="text-xs text-mist-500">{l.actorType}</span></span> },
            { key: "action", header: a.action, cell: (l) => <span dir="ltr" className="text-white">{l.action}</span> },
            { key: "entity", header: a.entity, cell: (l) => (l.entityType ? <span dir="ltr" className="flex flex-col text-start"><span>{l.entityType}</span><span className="num text-xs text-mist-500">{l.entityId}</span></span> : null) },
            { key: "ip", header: a.ip, cell: (l) => <span dir="ltr" className="num text-xs text-mist-400">{l.ipAddress ?? ""}</span> },
            {
              key: "meta",
              header: a.metadata,
              cell: (l) =>
                l.metadata && Object.keys(l.metadata as object).length > 0 ? (
                  <details>
                    <summary className="cursor-pointer text-xs text-gold-200">{t.common.details}</summary>
                    <pre dir="ltr" className="mt-2 max-h-56 max-w-[28rem] overflow-auto whitespace-pre-wrap break-all text-start text-[11px] leading-relaxed text-mist-300">{JSON.stringify(l.metadata, null, 2)}</pre>
                  </details>
                ) : null,
            },
          ]}
        />
        <Pagination page={page} pages={pages} hrefFor={(p) => `/admin/audit-logs?${new URLSearchParams({ ...keep, page: String(p) })}`} labels={{ previous: t.common.previous, next: t.common.nextPage, pageOf: t.common.pageOf }} />
      </Panel>
    </div>
  );
}
