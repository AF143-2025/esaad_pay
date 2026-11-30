import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { transactionTitle } from "@/components/app/transaction-row";
import { PrintButton } from "@/components/client/widgets";
import { buttonClasses } from "@/components/ui/button";
import { DescriptionList, Money, Notice, PageHeader, Panel, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { isAppError } from "@/lib/errors";
import { requireCustomerPage } from "@/modules/auth/guards";
import { getTransactionDetail } from "@/modules/transactions/transaction.service";

export const metadata: Metadata = { title: "Receipt" };

export default async function TransactionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await getI18n();
  const { user } = await requireCustomerPage();
  const { id } = await params;
  let tx;
  try {
    tx = await getTransactionDetail(id, { userId: user.id });
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const instructions = tx.deposit?.instructions as { bankName?: string; accountIban?: string; paymentReference?: string; note?: string } | null;
  const decline = tx.failureReason ? (t.declineReasons as Record<string, string>)[tx.failureReason] ?? tx.failureReason : null;
  const items = [
    { label: t.transactions.id, value: <span dir="ltr" className="num">{tx.reference}</span> },
    { label: t.common.date, value: formatDateTime(tx.createdAt, locale) },
    { label: t.common.type, value: `${t.categories[tx.category]} — ${t.transactions.direction[tx.direction]}` },
    { label: t.common.amount, value: <Money minor={tx.amountMinor} currency={tx.currency} locale={locale} /> },
    { label: t.common.fee, value: <Money minor={tx.feeMinor} currency={tx.currency} locale={locale} /> },
    { label: t.common.currency, value: tx.currency },
    ...(tx.merchantName ? [{ label: t.common.merchant, value: tx.merchantName }] : []),
    ...(!tx.merchantName && (tx.counterpartyName || tx.metadata) ? [{ label: t.transactions.counterparty, value: transactionTitle(tx, t, locale) }] : []),
    ...(tx.card?.last4 ? [{ label: t.transactions.card, value: <span dir="ltr" className="num">•••• {tx.card.last4}</span> }] : []),
    ...(tx.channel ? [{ label: t.transactions.channel, value: tx.channel }] : []),
    ...(tx.providerReference ? [{ label: t.transactions.providerReference, value: <span dir="ltr" className="num">{tx.providerReference}</span> }] : []),
    ...(tx.completedAt ? [{ label: t.transactions.completedAt, value: formatDateTime(tx.completedAt, locale) }] : []),
    ...(tx.description ? [{ label: t.common.note, value: tx.description }] : []),
    ...(decline ? [{ label: t.transactions.failureReason, value: decline }] : []),
  ];

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title={t.transactions.receipt} back={{ href: "/transactions", label: t.transactions.title }} />
      <Panel>
        <div className="flex flex-col items-center border-b border-white/[0.06] px-5 py-8 text-center">
          <p className="text-sm text-mist-400">{transactionTitle(tx, t, locale)}</p>
          <p className="mt-2 font-display text-[2.2rem] font-semibold text-white">
            <Money minor={tx.direction === "OUT" ? -tx.amountMinor : tx.amountMinor} currency={tx.currency} locale={locale} sign="always" />
          </p>
          <StatusBadge status={tx.status} label={t.status.transaction[tx.status]} className="mt-3" />
        </div>
        <DescriptionList items={items} />
      </Panel>
      {tx.category === "DEPOSIT" && tx.status === "PENDING" && instructions && (
        <Notice tone="caution" title={t.wallet.depositInstructions}>
          <span className="block">{t.wallet.awaitingConfirmation}</span>
          {instructions.paymentReference && (
            <span className="mt-1 block">
              {t.wallet.paymentReference}: <span dir="ltr" className="num text-white">{instructions.paymentReference}</span>
            </span>
          )}
        </Notice>
      )}
      <div className="no-print flex flex-wrap gap-2">
        <a href={`/api/v1/transactions/${tx.id}/receipt?locale=${locale}`} download className={buttonClasses("primary", "sm")}>
          <Download aria-hidden className="h-4 w-4" />
          {t.transactions.downloadReceipt}
        </a>
        <PrintButton />
      </div>
    </div>
  );
}
