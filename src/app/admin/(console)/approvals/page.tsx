import type { Metadata } from "next";
import type { ApprovalType } from "@prisma/client";
import { ActionButton } from "@/components/client/action-button";
import { ExchangeRateProposalForm } from "@/components/admin/proposal-forms";
import { EmptyState, PageHeader, Pagination, Panel, PanelHeader, StatusBadge, Tabs } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { clampInt } from "@/lib/utils";
import type { PermissionKey } from "@/modules/admin/rbac";
import { requireAdminPage } from "@/modules/auth/guards";
import { listApprovalRequests } from "@/modules/approvals/approval.service";

export const metadata: Metadata = { title: "Approvals" };
const STATUSES = ["PENDING", "EXECUTED", "REJECTED", "FAILED"] as const;
const CHECKER: Record<ApprovalType, PermissionKey> = {
  FINANCIAL_ADJUSTMENT: "adjustments.approve",
  REFUND: "refunds.approve",
  SETTINGS_CHANGE: "settings.approve",
  EXCHANGE_RATE: "rates.approve",
};

export default async function AdminApprovalsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage(["adjustments.create", "adjustments.approve", "refunds.create", "refunds.approve", "settings.propose", "settings.approve", "rates.propose", "rates.approve", "audit.read"]);
  const sp = await searchParams;
  const a = t.admin.approvals;
  const status = sp.status === "all" ? undefined : (STATUSES.find((s) => s === sp.status) ?? "PENDING");
  const page = clampInt(sp.page, 1, 10_000, 1);
  const result = await listApprovalRequests({ status, page });
  const tabKey = status ?? "all";

  return (
    <div className="space-y-6">
      <PageHeader title={a.title} lead={a.lead} />
      <Tabs
        label={t.common.status}
        items={[
          ...STATUSES.map((s) => ({ href: `/admin/approvals?status=${s}`, label: t.status.approval[s], active: tabKey === s })),
          { href: "/admin/approvals?status=all", label: t.common.all, active: tabKey === "all" },
        ]}
      />

      {result.items.length === 0 ? (
        <Panel>
          <EmptyState title={t.admin.noResults} />
        </Panel>
      ) : (
        <ul className="space-y-4">
          {result.items.map((r) => {
            const own = r.makerId === auth.admin.id;
            const canDecide = auth.permissions.has(CHECKER[r.type]);
            const payload = r.payload as Record<string, unknown>;
            return (
              <li key={r.id}>
                <Panel className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs text-mist-400">
                        {a.types[r.type]} <span dir="ltr" className="num">{r.reference}</span>
                      </p>
                      <p dir="ltr" className="text-start font-medium text-white">{r.summary}</p>
                    </div>
                    <StatusBadge status={r.status} label={t.status.approval[r.status]} />
                  </div>
                  <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                    <div><dt className="text-xs text-mist-500">{t.common.reason}</dt><dd className="text-mist-200">{r.reason}</dd></div>
                    {r.externalReference && <div><dt className="text-xs text-mist-500">{a.externalReference}</dt><dd dir="ltr" className="num text-start text-mist-200">{r.externalReference}</dd></div>}
                    <div><dt className="text-xs text-mist-500">{a.maker}</dt><dd className="text-mist-200">{r.maker.name} — {formatDateTime(r.createdAt, locale)}</dd></div>
                    {r.checker && <div><dt className="text-xs text-mist-500">{a.checker}</dt><dd className="text-mist-200">{r.checker.name}{r.decidedAt ? ` — ${formatDateTime(r.decidedAt, locale)}` : ""}</dd></div>}
                    {r.checkerNote && <div><dt className="text-xs text-mist-500">{a.decisionNote}</dt><dd className="text-mist-200">{r.checkerNote}</dd></div>}
                    {r.errorMessage && <div><dt className="text-xs text-mist-500">{a.executionError}</dt><dd className="text-negative">{r.errorMessage}</dd></div>}
                  </dl>
                  {r.type === "SETTINGS_CHANGE" && (
                    <details className="mt-4 rounded-xl border border-white/[0.06] bg-ink-950/40">
                      <summary className="cursor-pointer px-4 py-2.5 text-sm text-gold-200">{t.common.details}</summary>
                      <pre dir="ltr" className="max-h-80 overflow-auto px-4 pb-4 text-start text-xs leading-relaxed text-mist-300">{JSON.stringify(payload.value, null, 2)}</pre>
                    </details>
                  )}
                  {r.status === "PENDING" && (
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4">
                      {own ? (
                        <p className="text-sm text-mist-400">{a.ownRequest}</p>
                      ) : canDecide ? (
                        <>
                          <ActionButton
                            endpoint={`/api/v1/admin/approvals/${r.id}`}
                            body={{ decision: "APPROVE" }}
                            label={a.approve}
                            variant="primary"
                            reason={{ field: "note", label: a.decisionNote }}
                            confirm={{ title: a.approve, body: r.summary }}
                            successMessage={a.approvedToast}
                          />
                          <ActionButton
                            endpoint={`/api/v1/admin/approvals/${r.id}`}
                            body={{ decision: "REJECT" }}
                            label={a.reject}
                            variant="danger"
                            reason={{ field: "note", label: a.decisionNote, required: true }}
                            successMessage={a.rejectedToast}
                          />
                        </>
                      ) : (
                        <p className="text-sm text-mist-400">{a.cannotDecide}</p>
                      )}
                    </div>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}
      <Pagination page={result.page} pages={result.pages} hrefFor={(p) => `/admin/approvals?status=${tabKey}&page=${p}`} labels={{ previous: t.common.previous, next: t.common.nextPage, pageOf: t.common.pageOf }} />

      {auth.permissions.has("rates.propose") && (
        <Panel>
          <PanelHeader title={a.newRate} description={a.rateHint} />
          <div className="p-5">
            <ExchangeRateProposalForm t={t} />
          </div>
        </Panel>
      )}
    </div>
  );
}
