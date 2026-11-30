import type { Metadata } from "next";
import { SearchX } from "lucide-react";
import { TransactionRow } from "@/components/app/transaction-row";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { EmptyState, PageHeader, Pagination, Panel } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { requireCustomerPage } from "@/modules/auth/guards";
import { listTransactions, parseTransactionQuery } from "@/modules/transactions/transaction.service";

export const metadata: Metadata = { title: "Transactions" };

const CATEGORIES = ["ONLINE_SHOPPING", "POS_PURCHASE", "TRANSFER", "DEPOSIT", "WITHDRAWAL", "FEE", "REFUND", "ADJUSTMENT"] as const;
const STATUSES = ["PENDING", "PROCESSING", "COMPLETED", "FAILED", "REVERSED"] as const;

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t, locale } = await getI18n();
  const { user } = await requireCustomerPage();
  const query = parseTransactionQuery(await searchParams);
  const result = await listTransactions(query, { userId: user.id });
  const hrefFor = (page: number) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && k !== "page" && k !== "pageSize") p.set(k, String(v));
    p.set("page", String(page));
    return `/transactions?${p.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t.transactions.title} lead={t.transactions.lead} />
      <Panel className="p-4">
        <form method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="sr-only" htmlFor="q">{t.common.search}</label>
          <Input id="q" name="q" defaultValue={query.q} placeholder={t.transactions.searchPlaceholder} className="lg:col-span-2" />
          <label className="sr-only" htmlFor="category">{t.transactions.category}</label>
          <Select id="category" name="category" defaultValue={query.category ?? ""}>
            <option value="">{t.transactions.category}: {t.common.all}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{t.categories[c]}</option>
            ))}
          </Select>
          <label className="sr-only" htmlFor="status">{t.transactions.status}</label>
          <Select id="status" name="status" defaultValue={query.status ?? ""}>
            <option value="">{t.transactions.status}: {t.common.all}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{t.status.transaction[s]}</option>
            ))}
          </Select>
          <label className="sr-only" htmlFor="currency">{t.transactions.currency}</label>
          <Select id="currency" name="currency" defaultValue={query.currency ?? ""}>
            <option value="">{t.transactions.currency}: {t.common.all}</option>
            <option value="IQD">IQD</option>
            <option value="USD">USD</option>
          </Select>
          <div className="grid grid-cols-2 gap-3 sm:col-span-2 lg:col-span-1 lg:grid-cols-1">
            <label className="sr-only" htmlFor="from">{t.transactions.from}</label>
            <Input id="from" type="date" name="from" dir="ltr" defaultValue={query.from} aria-label={t.transactions.from} />
          </div>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-6">
            <label className="sr-only" htmlFor="to">{t.transactions.to}</label>
            <Input id="to" type="date" name="to" dir="ltr" defaultValue={query.to} aria-label={t.transactions.to} className="max-w-[12rem]" />
            <Button type="submit" variant="secondary">{t.common.apply}</Button>
            <ButtonLink href="/transactions" variant="ghost">{t.common.reset}</ButtonLink>
          </div>
        </form>
      </Panel>
      <Panel>
        {result.items.length === 0 ? (
          <EmptyState icon={<SearchX className="h-5 w-5" />} title={t.transactions.empty} />
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {result.items.map((tx) => (
              <TransactionRow key={tx.id} tx={tx} t={t} locale={locale} />
            ))}
          </div>
        )}
        <Pagination page={result.page} pages={result.pages} hrefFor={hrefFor} labels={{ previous: t.common.previous, next: t.common.nextPage, pageOf: t.common.pageOf }} />
      </Panel>
    </div>
  );
}
