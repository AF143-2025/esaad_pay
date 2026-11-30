import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { DataTable, Money, Notice, PageHeader, Pagination, Panel, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { requireAdminPage } from "@/modules/auth/guards";
import { listTransactions, parseTransactionQuery } from "@/modules/transactions/transaction.service";

export const metadata: Metadata = { title: "Transactions" };
const CATEGORIES = ["ONLINE_SHOPPING", "POS_PURCHASE", "TRANSFER", "DEPOSIT", "WITHDRAWAL", "FEE", "REFUND", "ADJUSTMENT"] as const;
const STATUSES = ["PENDING", "PROCESSING", "COMPLETED", "FAILED", "REVERSED"] as const;

export default async function AdminTransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  await requireAdminPage("transactions.read");
  const sp = await searchParams;
  const query = parseTransactionQuery({ ...sp, pageSize: "25" });
  const userId = sp.userId && /^[a-z0-9]{10,40}$/i.test(sp.userId) ? sp.userId : undefined;
  const result = await listTransactions(query, { userId });
  const keep = Object.fromEntries(
    Object.entries({ q: query.q, category: query.category, status: query.status, currency: query.currency, from: query.from, to: query.to, userId }).filter((e): e is [string, string] => !!e[1]),
  );

  return (
    <div className="space-y-6">
      <PageHeader title={t.admin.nav.transactions} />
      {userId && (
        <Notice tone="info" action={<Link href="/admin/transactions" className="text-sm text-gold-200 hover:text-gold">{t.admin.tx.clearCustomer}</Link>}>
          {t.admin.tx.filterByCustomer}
        </Notice>
      )}
      <Panel className="p-4">
        <form method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
          {userId && <input type="hidden" name="userId" value={userId} />}
          <Input name="q" defaultValue={query.q} placeholder={t.transactions.searchPlaceholder} aria-label={t.common.search} className="lg:col-span-2" />
          <Select name="category" defaultValue={query.category ?? ""} aria-label={t.transactions.category}>
            <option value="">{t.transactions.category}: {t.common.all}</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t.categories[c]}</option>)}
          </Select>
          <Select name="status" defaultValue={query.status ?? ""} aria-label={t.common.status}>
            <option value="">{t.common.status}: {t.common.all}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t.status.transaction[s]}</option>)}
          </Select>
          <Select name="currency" defaultValue={query.currency ?? ""} aria-label={t.common.currency}>
            <option value="">{t.common.currency}: {t.common.all}</option>
            <option value="IQD">IQD</option>
            <option value="USD">USD</option>
          </Select>
          <Input type="date" name="from" dir="ltr" defaultValue={query.from} aria-label={t.transactions.from} />
          <div className="flex gap-2">
            <Input type="date" name="to" dir="ltr" defaultValue={query.to} aria-label={t.transactions.to} />
            <Button type="submit" variant="secondary">{t.common.apply}</Button>
          </div>
        </form>
      </Panel>
      <Panel>
        <DataTable
          rows={result.items}
          rowKey={(tx) => tx.id}
          empty={t.transactions.empty}
          columns={[
            { key: "ref", header: t.common.reference, cell: (tx) => <Link href={`/admin/transactions/${tx.id}`} dir="ltr" className="num font-medium text-white hover:text-gold">{tx.reference}</Link> },
            ...(userId
              ? []
              : [
                  {
                    key: "customer",
                    header: t.common.customer,
                    cell: (tx: (typeof result.items)[number]) => {
                      // The list includes the customer only for the all-customers view.
                      const u = (tx as unknown as { user?: { id: string; profile: { fullName: string } | null } }).user;
                      return u ? <Link href={`/admin/customers/${u.id}`} className="hover:text-gold">{u.profile?.fullName}</Link> : null;
                    },
                  },
                ]),
            { key: "type", header: t.common.type, cell: (tx) => <span>{t.categories[tx.category]} <span className="text-mist-500">— {t.transactions.direction[tx.direction]}</span></span> },
            { key: "detail", header: t.common.details, cell: (tx) => <span className="text-mist-300">{tx.merchantName ?? tx.counterpartyName ?? tx.description ?? t.common.none}</span> },
            { key: "amount", header: t.common.amount, align: "end", cell: (tx) => <Money minor={tx.amountMinor} currency={tx.currency} locale={locale} /> },
            { key: "fee", header: t.common.fee, align: "end", cell: (tx) => (tx.feeMinor > 0n ? <Money minor={tx.feeMinor} currency={tx.currency} locale={locale} className="text-mist-300" /> : <span className="text-mist-500">{t.common.none}</span>) },
            { key: "status", header: t.common.status, cell: (tx) => <StatusBadge status={tx.status} label={t.status.transaction[tx.status]} /> },
            { key: "date", header: t.common.date, cell: (tx) => formatDateTime(tx.createdAt, locale) },
          ]}
        />
        <Pagination page={result.page} pages={result.pages} hrefFor={(p) => `/admin/transactions?${new URLSearchParams({ ...keep, page: String(p) })}`} labels={{ previous: t.common.previous, next: t.common.nextPage, pageOf: t.common.pageOf }} />
      </Panel>
    </div>
  );
}
