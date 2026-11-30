import type { Metadata } from "next";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { DataTable, Metric, PageHeader, Panel, PanelHeader, Tabs } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { fmt } from "@/lib/i18n/config";
import { requireAdminPage } from "@/modules/auth/guards";
import { getReport, REPORT_TYPES, reportQuerySchema, type ReportType } from "@/modules/reports/report.service";

export const metadata: Metadata = { title: "Reports" };
const SCREEN_ROWS = 200;

export default async function AdminReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("reports.read");
  const sp = await searchParams;
  const r = t.admin.reports;
  const type: ReportType = (REPORT_TYPES as readonly string[]).includes(sp.type ?? "") ? (sp.type as ReportType) : "deposits";
  const parsed = reportQuerySchema.safeParse({ from: sp.from || undefined, to: sp.to || undefined, currency: sp.currency || undefined });
  const query = parsed.success ? parsed.data : {};
  const report = await getReport(type, query);
  const filterParams = Object.fromEntries(Object.entries(query).filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1]));
  const csvHref = `/api/v1/admin/reports/${type}?${new URLSearchParams({ ...filterParams, format: "csv" })}`;

  const enumCell = (column: string, value: string) => {
    if (column === "Category") return (t.categories as Record<string, string>)[value] ?? value;
    if (column === "Status") return (t.status.transaction as Record<string, string>)[value] ?? value;
    if (column === "Date") return formatDateTime(value, locale);
    return value;
  };
  const numeric = new Set(["Amount", "Fees", "Fee", "Count"]);
  const ltr = new Set(["Reference", "Customer", "Provider reference", "Period", "Amount", "Fees", "Fee", "Count", "Currency"]);
  const rows = report.rows.slice(0, SCREEN_ROWS).map((cells, index) => ({ cells, index }));

  return (
    <div className="space-y-6">
      <PageHeader
        title={r.title}
        actions={
          auth.permissions.has("reports.export") ? (
            <a href={csvHref} download className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-sm font-medium text-white hover:border-gold/40 hover:text-gold-100">
              <Download aria-hidden className="h-4 w-4" />
              {r.exportCsv}
            </a>
          ) : null
        }
      />
      <Tabs label={r.title} items={REPORT_TYPES.map((k) => ({ href: `/admin/reports?${new URLSearchParams({ ...filterParams, type: k })}`, label: r.types[k], active: k === type }))} />
      <Panel className="p-4">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="type" value={type} />
          <label className="grid gap-1 text-xs text-mist-400">
            {t.common.from}
            <Input type="date" name="from" dir="ltr" defaultValue={query.from} className="w-44" />
          </label>
          <label className="grid gap-1 text-xs text-mist-400">
            {t.common.to}
            <Input type="date" name="to" dir="ltr" defaultValue={query.to} className="w-44" />
          </label>
          <label className="grid gap-1 text-xs text-mist-400">
            {t.common.currency}
            <Select name="currency" defaultValue={query.currency ?? ""} className="w-36">
              <option value="">{t.common.all}</option>
              <option value="IQD">IQD</option>
              <option value="USD">USD</option>
            </Select>
          </label>
          <Button type="submit" variant="secondary">{r.run}</Button>
          <p className="basis-full text-xs text-mist-500">{r.defaultRange}</p>
        </form>
      </Panel>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {report.summary.map((s) => (
          <Metric key={`${s.key}-${s.currency ?? ""}`} label={fmt(r.summaryLabels[s.key], { currency: s.currency ?? "" })} value={<span dir="ltr" className="num">{s.value}</span>} />
        ))}
      </div>

      <Panel>
        <PanelHeader title={r.types[type]} description={report.rows.length > SCREEN_ROWS ? fmt(r.truncated, { count: SCREEN_ROWS }) : undefined} />
        <DataTable
          rows={rows}
          rowKey={(row) => String(row.index)}
          empty={t.admin.noResults}
          columns={report.columns.map((col, i) => ({
            key: col,
            header: r.columns[col] ?? col,
            align: numeric.has(col) ? ("end" as const) : undefined,
            cell: (row: (typeof rows)[number]) => {
              const value = enumCell(col, row.cells[i] ?? "");
              return ltr.has(col) ? <span dir="ltr" className="num">{value}</span> : value;
            },
          }))}
        />
      </Panel>
    </div>
  );
}
