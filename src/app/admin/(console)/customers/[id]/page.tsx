import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/client/action-button";
import { ApiForm } from "@/components/client/api-form";
import { DataTable, DescriptionList, Money, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDate, formatDateTime } from "@/lib/i18n/format";
import { isAppError } from "@/lib/errors";
import { formatTicketNumber } from "@/lib/ids";
import { requireAdminPage } from "@/modules/auth/guards";
import { getCustomerDetail } from "@/modules/admin/customer-admin.service";

export const metadata: Metadata = { title: "Customer" };

export default async function AdminCustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("customers.read");
  const { id } = await params;
  let detail;
  try {
    detail = await getCustomerDetail(id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const { user, transactions, activeSessions, auditTrail } = detail;
  const p = user.profile!;
  const c = t.admin.customer;
  const can = (perm: Parameters<typeof auth.permissions.has>[0]) => auth.permissions.has(perm);

  return (
    <div className="space-y-6">
      <PageHeader
        title={locale === "ar" ? p.nameAr : p.fullName}
        lead={<span dir="ltr" className="num">{p.customerNumber}</span>}
        back={{ href: "/admin/customers", label: t.admin.nav.customers }}
        actions={
          <>
            <StatusBadge status={user.status} label={t.status.user[user.status]} />
            {can("customers.manage") && user.status !== "SUSPENDED" && (
              <ActionButton endpoint={`/api/v1/admin/customers/${user.id}`} body={{ action: "suspend" }} label={c.suspend} variant="danger" confirm={{ title: c.suspend, body: c.suspendConfirm }} reason={{ field: "reason", label: t.common.reason, required: true }} />
            )}
            {can("customers.manage") && user.status === "SUSPENDED" && (
              <ActionButton endpoint={`/api/v1/admin/customers/${user.id}`} body={{ action: "reactivate" }} label={c.reactivate} variant="primary" reason={{ field: "reason", label: t.common.reason, required: true }} />
            )}
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel>
          <PanelHeader title={c.profile} />
          <DescriptionList
            items={[
              { label: t.auth.fullName, value: p.fullName },
              { label: t.auth.nameAr, value: p.nameAr },
              { label: t.auth.nameEn, value: <span dir="ltr">{p.nameEn}</span> },
              { label: t.auth.phone, value: <span dir="ltr" className="num">{user.phone}</span> },
              { label: t.auth.email, value: <span dir="ltr">{user.email}</span> },
              { label: "KYC", value: <StatusBadge status={p.kycStatus} label={t.status.kyc[p.kycStatus]} /> },
              { label: c.risk, value: <span className="flex flex-wrap justify-end gap-2"><StatusBadge status={p.riskLevel} label={t.status.risk[p.riskLevel]} />{(p.riskFactors as string[]).map((f) => <span key={f} className="text-xs text-mist-400">{f}</span>)}</span> },
              ...(p.dateOfBirth ? [{ label: t.onboarding.dateOfBirth, value: formatDate(p.dateOfBirth, locale) }] : []),
              ...(p.city ? [{ label: t.onboarding.city, value: p.city }] : []),
              { label: c.joined, value: formatDateTime(user.createdAt, locale) },
              { label: c.sessions, value: activeSessions },
              ...(user.suspendedReason ? [{ label: t.common.reason, value: user.suspendedReason }] : []),
            ]}
          />
        </Panel>
        <div className="space-y-6">
          <Panel>
            <PanelHeader title={c.wallets} />
            <DescriptionList
              items={user.wallets.map((w) => ({
                label: w.currency,
                value: (
                  <span className="flex items-center justify-end gap-2">
                    {w.status !== "ACTIVE" && <StatusBadge status={w.status} label={t.status.wallet[w.status]} />}
                    <Money minor={w.ledgerAccount.balanceMinor} currency={w.currency} locale={locale} />
                  </span>
                ),
              }))}
            />
          </Panel>
          {can("compliance.manage") && (
            <Panel>
              <PanelHeader title={c.openCase} />
              <div className="p-5">
                <ApiForm
                  endpoint="/api/v1/admin/compliance/cases"
                  extra={{ userId: user.id }}
                  submitLabel={c.openCase}
                  successMessage={c.caseOpened}
                  fields={[
                    { name: "title", label: c.caseTitle, required: true },
                    { name: "priority", label: t.admin.compliance.priority, type: "select", required: true, defaultValue: "NORMAL", options: (["LOW", "NORMAL", "HIGH", "URGENT"] as const).map((p) => ({ value: p, label: t.priorities[p] })) },
                    { name: "summary", label: c.caseSummary, type: "textarea" },
                  ]}
                />
              </div>
            </Panel>
          )}
          {can("adjustments.create") && (
            <Panel>
              <PanelHeader title={c.adjust} description={t.admin.approvals.lead} />
              <div className="p-5">
                <ApiForm
                  endpoint="/api/v1/admin/approvals"
                  extra={{ type: "FINANCIAL_ADJUSTMENT" }}
                  submitLabel={t.admin.approvals.proposeSettings}
                  successMessage={t.status.approval.PENDING}
                  columns={2}
                  fields={[
                    { name: "walletId", label: t.admin.approvals.walletId, type: "select", required: true, options: user.wallets.map((w) => ({ value: w.id, label: w.currency })) },
                    { name: "direction", label: t.admin.approvals.direction, type: "select", required: true, options: [{ value: "CREDIT", label: t.admin.approvals.credit }, { value: "DEBIT", label: t.admin.approvals.debit }] },
                    { name: "amount", label: t.common.amount, required: true, dir: "ltr", inputMode: "decimal" },
                    { name: "externalReference", label: t.admin.approvals.externalReference, required: true, dir: "ltr" },
                    { name: "reason", label: t.common.reason, type: "textarea", required: true, wide: true },
                  ]}
                />
              </div>
            </Panel>
          )}
        </div>
      </div>

      <Panel>
        <PanelHeader title={c.recentTransactions} action={<Link href={`/admin/transactions?userId=${user.id}`} className="text-sm text-gold-200 hover:text-gold">{t.common.viewAll}</Link>} />
        <DataTable
          rows={transactions}
          rowKey={(tx) => tx.id}
          empty={t.admin.noResults}
          columns={[
            { key: "ref", header: t.common.reference, cell: (tx) => <Link href={`/admin/transactions/${tx.id}`} dir="ltr" className="num text-white hover:text-gold">{tx.reference}</Link> },
            { key: "cat", header: t.common.type, cell: (tx) => `${t.categories[tx.category]} — ${t.transactions.direction[tx.direction]}` },
            { key: "amt", header: t.common.amount, align: "end", cell: (tx) => <Money minor={tx.amountMinor} currency={tx.currency} locale={locale} /> },
            { key: "st", header: t.common.status, cell: (tx) => <StatusBadge status={tx.status} label={t.status.transaction[tx.status]} /> },
            { key: "dt", header: t.common.date, cell: (tx) => formatDateTime(tx.createdAt, locale) },
          ]}
        />
      </Panel>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel>
          <PanelHeader title={c.cards} />
          <ul className="divide-y divide-white/[0.05] text-sm">
            {user.cards.map((card) => (
              <li key={card.id} className="flex items-center justify-between px-5 py-3">
                <span>{t.networks[card.network]} {t.cardForms[card.form]} <span dir="ltr" className="num text-mist-400">•••• {card.last4 ?? "----"}</span></span>
                <StatusBadge status={card.status} label={t.status.card[card.status]} />
              </li>
            ))}
            {user.cards.length === 0 && <li className="px-5 py-4 text-mist-500">{t.admin.noResults}</li>}
          </ul>
        </Panel>
        <Panel>
          <PanelHeader title={c.kyc} />
          <ul className="divide-y divide-white/[0.05] text-sm">
            {user.kycApplications.map((k) => (
              <li key={k.id} className="flex items-center justify-between px-5 py-3">
                <Link href={`/admin/kyc/${k.id}`} dir="ltr" className="num hover:text-gold">{k.reference}</Link>
                <StatusBadge status={k.status} label={t.status.kyc[k.status]} />
              </li>
            ))}
            {user.kycApplications.length === 0 && <li className="px-5 py-4 text-mist-500">{t.admin.noResults}</li>}
          </ul>
        </Panel>
        <Panel>
          <PanelHeader title={new Intl.ListFormat(locale, { type: "conjunction" }).format([c.alerts, c.cases, c.tickets])} />
          <ul className="divide-y divide-white/[0.05] text-sm">
            {user.amlAlerts.map((a) => (
              <li key={a.id} className="flex items-center justify-between px-5 py-3">
                <span>{t.admin.compliance.rules[a.rule]}</span>
                <StatusBadge status={a.status} label={t.status.alert[a.status]} />
              </li>
            ))}
            {user.complianceCases.map((cs) => (
              <li key={cs.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <Link href={`/admin/compliance/cases/${cs.id}`} className="truncate hover:text-gold">{cs.title}</Link>
                <StatusBadge status={cs.status} label={t.status.case[cs.status]} />
              </li>
            ))}
            {user.supportTickets.map((tk) => (
              <li key={tk.id} className="flex items-center justify-between px-5 py-3">
                <Link href={`/admin/support/${tk.id}`} className="truncate hover:text-gold"><span dir="ltr" className="num">{formatTicketNumber(tk.number)}</span> {tk.subject}</Link>
                <StatusBadge status={tk.status} label={t.status.ticket[tk.status]} />
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel>
        <PanelHeader title={c.auditTrail} />
        <DataTable
          rows={auditTrail}
          rowKey={(l) => l.id.toString()}
          empty={t.admin.noResults}
          columns={[
            { key: "action", header: t.admin.audit.action, cell: (l) => <span dir="ltr">{l.action}</span> },
            { key: "actor", header: t.admin.audit.actor, cell: (l) => l.actorLabel ?? l.actorType },
            { key: "at", header: t.common.date, cell: (l) => formatDateTime(l.createdAt, locale) },
          ]}
        />
      </Panel>
    </div>
  );
}
