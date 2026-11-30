import type { Metadata } from "next";
import Link from "next/link";
import { ReconciliationPanel } from "@/components/admin/integrity-tools";
import { DataTable, Money, Notice, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { fmt } from "@/lib/i18n/config";
import { requireAdminPage } from "@/modules/auth/guards";
import { checkLedgerIntegrity } from "@/modules/ledger/ledger.service";

export const metadata: Metadata = { title: "Ledger" };

export default async function AdminLedgerPage() {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("ledger.read");
  const l = t.admin.ledger;
  const [integrity, systemAccounts, recent] = await Promise.all([
    checkLedgerIntegrity(),
    prisma.ledgerAccount.findMany({ where: { purpose: { not: "CUSTOMER_WALLET" } }, orderBy: [{ currency: "asc" }, { code: "asc" }] }),
    prisma.ledgerTransaction.findMany({
      orderBy: { postedAt: "desc" },
      take: 20,
      include: { entries: { include: { ledgerAccount: { select: { code: true } } } }, paymentTransaction: { select: { id: true } } },
    }),
  ]);
  const balancedBadge = (ok: boolean) => <StatusBadge tone={ok ? "positive" : "negative"} label={ok ? l.balanced : l.notBalanced} />;

  return (
    <div className="space-y-6">
      <PageHeader title={t.admin.nav.ledger} lead={l.noBalanceEdits} />
      <Notice tone={integrity.ok ? "positive" : "negative"} title={l.integrity}>
        {integrity.ok ? l.integrityOk : l.integrityFail} {fmt(l.checkedAt, { time: formatDateTime(integrity.checkedAt, locale) })}
      </Notice>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <PanelHeader title={l.integrity} />
          <DataTable
            rows={integrity.totals}
            rowKey={(r) => r.currency}
            empty={t.admin.noResults}
            columns={[
              { key: "cur", header: t.common.currency, cell: (r) => r.currency },
              { key: "dr", header: l.debits, align: "end", cell: (r) => <Money minor={r.debits} currency={r.currency} locale={locale} /> },
              { key: "cr", header: l.credits, align: "end", cell: (r) => <Money minor={r.credits} currency={r.currency} locale={locale} /> },
              { key: "ok", header: t.common.status, cell: (r) => balancedBadge(r.balanced) },
            ]}
          />
          <ul className="divide-y divide-white/[0.05] border-t border-white/[0.06] text-sm">
            <li className="flex justify-between px-5 py-3"><span className="text-mist-400">{l.cachedMismatch}</span><span className="num">{integrity.balanceMismatches.length}</span></li>
            <li className="flex justify-between px-5 py-3"><span className="text-mist-400">{l.unbalanced}</span><span className="num">{integrity.unbalancedTransactions.length}</span></li>
          </ul>
        </Panel>
        <Panel>
          <PanelHeader title={l.equation} />
          <DataTable
            rows={integrity.equation}
            rowKey={(r) => r.currency}
            empty={t.admin.noResults}
            columns={[
              { key: "cur", header: t.common.currency, cell: (r) => r.currency },
              { key: "dn", header: l.debitNormal, align: "end", cell: (r) => <Money minor={r.debitNormal} currency={r.currency} locale={locale} /> },
              { key: "cn", header: l.creditNormal, align: "end", cell: (r) => <Money minor={r.creditNormal} currency={r.currency} locale={locale} /> },
              { key: "ok", header: t.common.status, cell: (r) => balancedBadge(r.balanced) },
            ]}
          />
        </Panel>
      </div>

      {integrity.balanceMismatches.length > 0 && (
        <Panel>
          <PanelHeader title={l.cachedMismatch} />
          <DataTable
            rows={integrity.balanceMismatches}
            rowKey={(m) => m.id}
            empty={t.admin.noResults}
            columns={[
              { key: "code", header: l.account, cell: (m) => <span dir="ltr" className="num">{m.code}</span> },
              { key: "cached", header: l.balance, align: "end", cell: (m) => <span dir="ltr" className="num">{m.cached.toString()}</span> },
              { key: "computed", header: l.computed, align: "end", cell: (m) => <span dir="ltr" className="num">{m.computed.toString()}</span> },
            ]}
          />
        </Panel>
      )}

      <Panel>
        <PanelHeader title={l.systemAccounts} />
        <DataTable
          rows={systemAccounts}
          rowKey={(a) => a.id}
          empty={t.admin.noResults}
          columns={[
            { key: "code", header: l.account, cell: (a) => <span><span dir="ltr" className="num text-white">{a.code}</span> <span className="text-mist-500">{a.name}</span></span> },
            { key: "purpose", header: l.purpose, cell: (a) => <span dir="ltr" className="text-xs text-mist-300">{a.purpose}</span> },
            { key: "normal", header: l.normalBalance, cell: (a) => (a.normalBalance === "DEBIT" ? l.debit : l.credit) },
            { key: "bal", header: l.balance, align: "end", cell: (a) => <Money minor={a.balanceMinor} currency={a.currency} locale={locale} /> },
          ]}
        />
      </Panel>

      <Panel>
        <PanelHeader title={l.recentPostings} />
        <ul className="divide-y divide-white/[0.05]">
          {recent.map((lt) => (
            <li key={lt.id} className="px-5 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm text-white">
                  {lt.paymentTransaction ? <Link href={`/admin/transactions/${lt.paymentTransaction.id}`} className="hover:text-gold">{lt.description}</Link> : lt.description}
                </p>
                <p className="text-xs text-mist-500"><span dir="ltr" className="num">{lt.reference}</span> — {formatDateTime(lt.postedAt, locale)}</p>
              </div>
              <ul className="mt-2 grid gap-1 text-xs">
                {lt.entries.map((e) => (
                  <li key={e.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-3">
                    <span dir="ltr" className="num truncate text-start text-mist-300">{e.ledgerAccount.code}</span>
                    <span className={e.direction === "DEBIT" ? "text-mist-400" : "text-gold-200"}>{e.direction === "DEBIT" ? l.debit : l.credit}</span>
                    <Money minor={e.amountMinor} currency={e.currency} locale={locale} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </Panel>

      {auth.permissions.has("reconciliation.run") && (
        <Panel>
          <PanelHeader title={l.reconciliation} />
          <ReconciliationPanel />
        </Panel>
      )}
    </div>
  );
}
