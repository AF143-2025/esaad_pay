import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiForm } from "@/components/client/api-form";
import { DataTable, DescriptionList, Money, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { isAppError } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import { requireAdminPage } from "@/modules/auth/guards";
import { getTransactionDetail } from "@/modules/transactions/transaction.service";

export const metadata: Metadata = { title: "Transaction" };

export default async function AdminTransactionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("transactions.read");
  const { id } = await params;
  const canLedger = auth.permissions.has("ledger.read");
  let tx;
  try {
    tx = await getTransactionDetail(id, {});
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const profile = tx.user.profile;
  const ledgerTransactions = canLedger
    ? await prisma.ledgerTransaction.findMany({
        where: { paymentTransactionId: tx.id },
        orderBy: { postedAt: "asc" },
        include: { entries: { include: { ledgerAccount: { select: { code: true, name: true } } } } },
      })
    : [];
  const feeBase = tx.category === "FEE" ? tx.amountMinor : tx.feeMinor;
  const canRefund = auth.permissions.has("refunds.create") && tx.status === "COMPLETED" && feeBase > 0n;

  return (
    <div className="space-y-6">
      <PageHeader
        title={<span dir="ltr" className="num">{tx.reference}</span>}
        lead={`${t.categories[tx.category]} — ${t.transactions.direction[tx.direction]}`}
        back={{ href: "/admin/transactions", label: t.admin.nav.transactions }}
        actions={<StatusBadge status={tx.status} label={t.status.transaction[tx.status]} />}
      />
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Panel>
          <PanelHeader title={t.common.details} />
          <DescriptionList
            items={[
              { label: t.common.amount, value: <Money minor={tx.amountMinor} currency={tx.currency} locale={locale} className="text-lg text-white" /> },
              { label: t.common.fee, value: <Money minor={tx.feeMinor} currency={tx.currency} locale={locale} /> },
              { label: t.common.customer, value: <Link href={`/admin/customers/${tx.user.id}`} className="hover:text-gold">{profile?.fullName} <span dir="ltr" className="num text-mist-400">{profile?.customerNumber}</span></Link> },
              ...(tx.merchantName ? [{ label: t.common.merchant, value: `${tx.merchantName}${tx.merchantCountry ? ` (${tx.merchantCountry})` : ""}` }] : []),
              ...(tx.channel ? [{ label: t.transactions.channel, value: tx.channel }] : []),
              ...(tx.counterpartyName ? [{ label: t.transactions.counterparty, value: tx.counterpartyName }] : []),
              ...(tx.card ? [{ label: t.transactions.card, value: <span>{t.networks[tx.card.network]} <span dir="ltr" className="num">•••• {tx.card.last4 ?? "----"}</span></span> }] : []),
              ...(tx.description ? [{ label: t.common.note, value: tx.description }] : []),
              ...(tx.transfer?.note ? [{ label: t.common.note, value: tx.transfer.note }] : []),
              ...(tx.withdrawal ? [{ label: t.admin.tx.destination, value: <span dir="ltr" className="num">{tx.withdrawal.destinationMasked}</span> }] : []),
              ...(tx.deposit ? [{ label: t.wallet.method, value: t.depositMethods[tx.deposit.method] }] : []),
              ...(tx.providerReference ? [{ label: t.transactions.providerReference, value: <span dir="ltr" className="num">{tx.providerReference}</span> }] : []),
              ...(tx.failureReason ? [{ label: t.transactions.failureReason, value: tx.failureReason }] : []),
              ...(tx.relatedTransaction ? [{ label: t.admin.tx.related, value: <Link href={`/admin/transactions/${tx.relatedTransaction.id}`} dir="ltr" className="num hover:text-gold">{tx.relatedTransaction.reference}</Link> }] : []),
              { label: t.common.created, value: formatDateTime(tx.createdAt, locale) },
              ...(tx.completedAt ? [{ label: t.transactions.completedAt, value: formatDateTime(tx.completedAt, locale) }] : []),
              { label: t.transactions.id, value: <span dir="ltr" className="num text-xs text-mist-400">{tx.id}</span> },
            ]}
          />
        </Panel>
        {canRefund && (
          <Panel>
            <PanelHeader title={t.admin.tx.refundTitle} description={t.admin.tx.refundHint} />
            <div className="p-5">
              <ApiForm
                endpoint="/api/v1/admin/approvals"
                extra={{ type: "REFUND", paymentTransactionId: tx.id }}
                submitLabel={t.admin.approvals.proposeSettings}
                successMessage={t.admin.approvals.submitted}
                fields={[
                  { name: "amount", label: t.common.amount, required: true, dir: "ltr", inputMode: "decimal", hint: formatMoney(feeBase, tx.currency, locale) },
                  { name: "reason", label: t.common.reason, type: "textarea", required: true, hint: t.admin.approvals.reasonHint },
                  { name: "externalReference", label: t.admin.approvals.externalReference, dir: "ltr" },
                ]}
              />
            </div>
          </Panel>
        )}
      </div>

      {ledgerTransactions.map((lt) => (
          <Panel key={lt.id}>
            <PanelHeader title={`${t.admin.tx.ledgerPostings}: ${lt.description}`} description={<span dir="ltr" className="num">{lt.reference} — {formatDateTime(lt.postedAt, locale)}</span>} />
            <DataTable
              rows={lt.entries}
              rowKey={(e) => e.id}
              empty={t.admin.noResults}
              columns={[
                { key: "acc", header: t.admin.ledger.account, cell: (e) => <span><span dir="ltr" className="num text-white">{e.ledgerAccount.code}</span> <span className="text-mist-500">{e.ledgerAccount.name}</span></span> },
                { key: "dr", header: t.admin.ledger.debit, align: "end", cell: (e) => (e.direction === "DEBIT" ? <Money minor={e.amountMinor} currency={e.currency} locale={locale} /> : null) },
                { key: "cr", header: t.admin.ledger.credit, align: "end", cell: (e) => (e.direction === "CREDIT" ? <Money minor={e.amountMinor} currency={e.currency} locale={locale} /> : null) },
                { key: "after", header: t.admin.ledger.balanceAfter, align: "end", cell: (e) => <Money minor={e.balanceAfterMinor} currency={e.currency} locale={locale} className="text-mist-400" /> },
              ]}
            />
          </Panel>
        ))}
    </div>
  );
}
