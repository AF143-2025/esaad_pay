import type { Metadata } from "next";
import Link from "next/link";
import { Metric, Notice, PageHeader, Panel, PanelHeader } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { requireAdminPage } from "@/modules/auth/guards";
import { getDashboardMetrics } from "@/modules/reports/report.service";

export const metadata: Metadata = { title: "Admin dashboard" };

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  await requireAdminPage("dashboard.view");
  const params = await searchParams;
  const m = await getDashboardMetrics();
  const a = t.admin.metrics;
  const money = (rec: Record<string, { amountMinor: bigint }>, currency: CurrencyCode) => formatMoney(rec[currency]?.amountMinor ?? 0n, currency, locale);

  // Small dependency-free bar chart of completed volume per day (IQD and USD shown separately).
  // Full 14-day window in Baghdad time (UTC+3), including days without activity.
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() + 3 * 3_600_000 - (13 - i) * 86_400_000).toISOString().slice(0, 10));
  const series = (["IQD", "USD"] as const).map((currency) => {
    const values = days.map((day) => m.daily.find((d) => d.day === day && d.currency === currency)?.totalMinor ?? 0n);
    const max = values.reduce((acc, v) => (v > acc ? v : acc), 0n);
    return { currency, values, max };
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t.admin.nav.dashboard} />
      {params.forbidden && <Notice tone="negative">{t.errors.FORBIDDEN}</Notice>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Metric label={a.totalCustomers} value={m.totalCustomers} />
        <Metric label={a.verifiedCustomers} value={m.verifiedCustomers} />
        <Metric label={a.pendingKyc} value={<Link href="/admin/kyc" className="hover:text-gold">{m.pendingKyc}</Link>} />
        <Metric label={a.activeCards} value={m.activeCards} />
        <Metric label={a.pendingCardRequests} value={<Link href="/admin/cards" className="hover:text-gold">{m.pendingCardRequests}</Link>} />
        <Metric label={`${a.volume} (IQD)`} value={money(m.volume30d, "IQD")} />
        <Metric label={`${a.volume} (USD)`} value={money(m.volume30d, "USD")} />
        <Metric label={a.failures} value={m.failures30d} />
        <Metric label={`${a.liabilities} (IQD)`} value={money(m.walletLiabilities, "IQD")} emphasis />
        <Metric label={`${a.liabilities} (USD)`} value={money(m.walletLiabilities, "USD")} emphasis />
        <Metric label={`${a.revenue} (IQD)`} value={money(m.revenue, "IQD")} />
        <Metric label={`${a.revenue} (USD)`} value={money(m.revenue, "USD")} />
        <Metric label={a.alerts} value={<Link href="/admin/compliance" className="hover:text-gold">{m.openAlerts}</Link>} />
        <Metric label={a.approvals} value={<Link href="/admin/approvals" className="hover:text-gold">{m.pendingApprovals}</Link>} />
        <Metric label={a.webhooks} value={m.failedWebhooks} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Panel>
          <PanelHeader title={a.dailyVolume} />
          <div className="space-y-6 p-5">
            {series.map((s) => (
              <figure key={s.currency}>
                <figcaption className="mb-2 flex items-baseline justify-between text-xs text-mist-400">
                  <span>{s.currency}</span>
                  {s.max > 0n && <span dir="ltr" className="num">{formatMoney(s.max, s.currency, locale)}</span>}
                </figcaption>
                {days.length === 0 ? (
                  <p className="text-sm text-mist-500">{t.admin.noResults}</p>
                ) : (
                  <>
                    <div className="flex h-28 items-end gap-1.5 border-b border-white/10" dir="ltr">
                      {s.values.map((v, i) => {
                        const height = s.max === 0n || v === 0n ? 2 : Math.max(4, Number((v * 100n) / s.max));
                        return (
                          <div key={days[i]} className="group flex h-full flex-1 items-end" title={`${days[i]}: ${formatMoney(v, s.currency, locale)}`}>
                            <div className={v === 0n ? "w-full rounded-t bg-white/10" : "w-full rounded-t bg-gold/70 group-hover:bg-gold"} style={{ height: `${height}%` }} />
                          </div>
                        );
                      })}
                    </div>
                    <div dir="ltr" className="num mt-1.5 flex justify-between text-[11px] text-mist-500">
                      <span>{days[0]}</span>
                      <span>{days[days.length - 1]}</span>
                    </div>
                  </>
                )}
              </figure>
            ))}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title={a.recentActivity} action={<Link href="/admin/audit-logs" className="text-sm text-gold-200 hover:text-gold">{t.common.viewAll}</Link>} />
          <ul className="divide-y divide-white/[0.05]">
            {m.recentAudit.map((log) => (
              <li key={log.id.toString()} className="px-5 py-3 text-sm">
                <p className="text-white" dir="ltr">{log.action}</p>
                <p className="mt-0.5 text-xs text-mist-500">
                  {log.actorLabel ?? log.actorType} — {formatDateTime(log.createdAt, locale)}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
