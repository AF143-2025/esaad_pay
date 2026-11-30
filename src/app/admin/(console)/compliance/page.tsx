import type { Metadata } from "next";
import Link from "next/link";
import { AlertDetails } from "@/components/admin/alert-details";
import { ActionButton } from "@/components/client/action-button";
import { DataTable, Money, Notice, PageHeader, Pagination, Panel, StatusBadge, Tabs } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { clampInt } from "@/lib/utils";
import { requireAdminPage } from "@/modules/auth/guards";
import { listAlerts, listCases } from "@/modules/compliance/case.service";

export const metadata: Metadata = { title: "Compliance" };
const ALERT_STATUSES = ["OPEN", "ESCALATED", "DISMISSED"] as const;

export default async function AdminCompliancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("compliance.read");
  const sp = await searchParams;
  const c = t.admin.compliance;
  const view = sp.view === "cases" || sp.view === "closed" ? sp.view : "alerts";
  const alertStatus = ALERT_STATUSES.find((s) => s === sp.status) ?? "OPEN";
  const page = clampInt(sp.page, 1, 10_000, 1);
  const canManage = auth.permissions.has("compliance.manage");

  const tabs = (
    <Tabs
      label={t.admin.nav.compliance}
      items={[
        { href: "/admin/compliance", label: c.alerts, active: view === "alerts" && alertStatus === "OPEN" },
        { href: "/admin/compliance?status=ESCALATED", label: c.escalatedAlerts, active: view === "alerts" && alertStatus === "ESCALATED" },
        { href: "/admin/compliance?status=DISMISSED", label: c.dismissedAlerts, active: view === "alerts" && alertStatus === "DISMISSED" },
        { href: "/admin/compliance?view=cases", label: c.openCases, active: view === "cases" },
        { href: "/admin/compliance?view=closed", label: c.closedCases, active: view === "closed" },
      ]}
    />
  );

  if (view === "alerts") {
    const alerts = await listAlerts({ status: alertStatus, page });
    return (
      <div className="space-y-6">
        <PageHeader title={t.admin.nav.compliance} lead={c.noAutoFiling} />
        {tabs}
        <Panel>
          <DataTable
            rows={alerts.items}
            rowKey={(a) => a.id}
            empty={t.admin.noResults}
            columns={[
              { key: "rule", header: c.rule, cell: (a) => <span className="font-medium text-white">{c.rules[a.rule]}</span> },
              { key: "sev", header: c.severity, cell: (a) => <StatusBadge status={a.severity} label={t.status.risk[a.severity]} /> },
              { key: "customer", header: t.common.customer, cell: (a) => <Link href={`/admin/customers/${a.user.id}`} className="hover:text-gold">{a.user.profile?.fullName}</Link> },
              {
                key: "tx",
                header: c.transaction,
                cell: (a) =>
                  a.paymentTransaction ? (
                    <span className="flex flex-col">
                      <span dir="ltr" className="num text-xs text-mist-400">{a.paymentTransaction.reference}</span>
                      <Money minor={a.paymentTransaction.amountMinor} currency={a.paymentTransaction.currency} locale={locale} />
                    </span>
                  ) : (
                    <span className="text-mist-500">{t.common.none}</span>
                  ),
              },
              { key: "details", header: c.riskIndicators, cell: (a) => (a.reviewNote ? <span className="text-xs text-mist-300">{a.reviewNote}</span> : <AlertDetails details={a.details} t={t} locale={locale} />) },
              { key: "date", header: t.common.date, cell: (a) => formatDateTime(a.createdAt, locale) },
              {
                key: "actions",
                header: t.common.actions,
                cell: (a) =>
                  a.status === "OPEN" && canManage ? (
                    <div className="flex gap-2">
                      <ActionButton endpoint={`/api/v1/admin/compliance/alerts/${a.id}`} body={{ action: "escalate" }} label={c.escalate} variant="primary" reason={{ field: "note", label: c.reviewNote, required: true }} confirm={{ title: c.escalate, body: c.reviewHint }} successMessage={c.alertDone} />
                      <ActionButton endpoint={`/api/v1/admin/compliance/alerts/${a.id}`} body={{ action: "dismiss" }} label={c.dismiss} reason={{ field: "note", label: c.reviewNote, required: true }} confirm={{ title: c.dismiss, body: c.reviewHint }} successMessage={c.alertDone} />
                    </div>
                  ) : a.caseId ? (
                    <Link href={`/admin/compliance/cases/${a.caseId}`} className="text-sm text-gold-200 hover:text-gold">{t.admin.open}</Link>
                  ) : (
                    <StatusBadge status={a.status} label={t.status.alert[a.status]} />
                  ),
              },
            ]}
          />
          <Pagination page={alerts.page} pages={alerts.pages} hrefFor={(p) => `/admin/compliance?status=${alertStatus}&page=${p}`} labels={{ previous: t.common.previous, next: t.common.nextPage, pageOf: t.common.pageOf }} />
        </Panel>
      </div>
    );
  }

  const cases = await listCases({ status: view === "closed" ? (sp.status === "CLOSED_REPORTED" ? "CLOSED_REPORTED" : "CLOSED_NO_ACTION") : undefined, page });
  return (
    <div className="space-y-6">
      <PageHeader title={t.admin.nav.compliance} lead={c.noAutoFiling} />
      {tabs}
      {view === "closed" && (
        <Notice tone="neutral">
          <span className="flex flex-wrap gap-3">
            <Link href="/admin/compliance?view=closed" className="hover:text-gold">{t.status.case.CLOSED_NO_ACTION}</Link>
            <Link href="/admin/compliance?view=closed&status=CLOSED_REPORTED" className="hover:text-gold">{t.status.case.CLOSED_REPORTED}</Link>
          </span>
        </Notice>
      )}
      <Panel>
        <DataTable
          rows={cases.items}
          rowKey={(cs) => cs.id}
          empty={t.admin.noResults}
          columns={[
            { key: "ref", header: t.common.reference, cell: (cs) => <Link href={`/admin/compliance/cases/${cs.id}`} dir="ltr" className="num font-medium text-white hover:text-gold">{cs.reference}</Link> },
            { key: "title", header: t.admin.customer.caseTitle, cell: (cs) => cs.title },
            { key: "customer", header: t.common.customer, cell: (cs) => cs.user.profile?.fullName },
            { key: "priority", header: c.priority, cell: (cs) => t.priorities[cs.priority] },
            { key: "status", header: t.common.status, cell: (cs) => <StatusBadge status={cs.status} label={t.status.case[cs.status]} /> },
            { key: "str", header: c.str, cell: (cs) => <StatusBadge status={cs.strStatus} label={t.status.str[cs.strStatus]} /> },
            { key: "assignee", header: c.assignee, cell: (cs) => cs.assignedTo?.name ?? <span className="text-mist-500">{c.unassigned}</span> },
            { key: "alerts", header: c.linkedAlerts, align: "end", cell: (cs) => <span className="num">{cs._count.alerts}</span> },
            { key: "updated", header: t.common.date, cell: (cs) => formatDateTime(cs.updatedAt, locale) },
          ]}
        />
        <Pagination page={cases.page} pages={cases.pages} hrefFor={(p) => `/admin/compliance?view=${view}${sp.status ? `&status=${sp.status}` : ""}&page=${p}`} labels={{ previous: t.common.previous, next: t.common.nextPage, pageOf: t.common.pageOf }} />
      </Panel>
    </div>
  );
}
