import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertDetails } from "@/components/admin/alert-details";
import { ActionButton } from "@/components/client/action-button";
import { ApiForm } from "@/components/client/api-form";
import { DescriptionList, Money, Notice, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { fmt } from "@/lib/i18n/config";
import { isAppError } from "@/lib/errors";
import { requireAdminPage } from "@/modules/auth/guards";
import { getCaseDetail } from "@/modules/compliance/case.service";

export const metadata: Metadata = { title: "Compliance case" };
const CASE_STATUSES = ["OPEN", "INVESTIGATING", "PENDING_DECISION", "CLOSED_NO_ACTION", "CLOSED_REPORTED"] as const;

export default async function AdminCaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("compliance.read");
  const { id } = await params;
  let cs;
  try {
    cs = await getCaseDetail(id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const c = t.admin.compliance;
  const endpoint = `/api/v1/admin/compliance/cases/${cs.id}`;
  const canManage = auth.permissions.has("compliance.manage");
  const closed = cs.status === "CLOSED_NO_ACTION" || cs.status === "CLOSED_REPORTED";
  const strActorIds = [cs.strDraftedById, cs.strApprovedById, cs.strFiledById].filter((v): v is string => !!v);
  const [officers, strActors] = await Promise.all([
    canManage && !closed
      ? prisma.adminUser.findMany({
          where: { status: "ACTIVE", deletedAt: null, role: { permissions: { some: { permission: { key: "compliance.manage" } } } } },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
    prisma.adminUser.findMany({ where: { id: { in: strActorIds } }, select: { id: true, name: true } }),
  ]);
  const nameOf = (adminId: string | null) => strActors.find((a) => a.id === adminId)?.name ?? t.common.none;
  const profile = cs.user.profile;

  return (
    <div className="space-y-6">
      <PageHeader
        title={cs.title}
        lead={<span dir="ltr" className="num">{cs.reference}</span>}
        back={{ href: "/admin/compliance?view=cases", label: c.cases }}
        actions={
          <>
            <StatusBadge status={cs.status} label={t.status.case[cs.status]} />
            <StatusBadge status={cs.strStatus} label={`${c.str}: ${t.status.str[cs.strStatus]}`} />
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <div className="space-y-6">
          <Panel>
            <PanelHeader title={t.common.details} />
            <DescriptionList
              items={[
                { label: t.common.customer, value: <Link href={`/admin/customers/${cs.user.id}`} className="hover:text-gold">{profile?.fullName} <span dir="ltr" className="num text-mist-400">{profile?.customerNumber}</span></Link> },
                ...(profile ? [{ label: t.admin.customer.risk, value: <StatusBadge status={profile.riskLevel} label={t.status.risk[profile.riskLevel]} /> }] : []),
                { label: c.priority, value: t.priorities[cs.priority] },
                { label: c.assignee, value: cs.assignedTo?.name ?? c.unassigned },
                ...(cs.summary ? [{ label: t.admin.customer.caseSummary, value: cs.summary }] : []),
                ...(cs.decisionNote ? [{ label: c.decisionNote, value: cs.decisionNote }] : []),
                { label: t.common.created, value: formatDateTime(cs.createdAt, locale) },
              ]}
            />
          </Panel>

          <Panel>
            <PanelHeader title={c.linkedAlerts} />
            <ul className="divide-y divide-white/[0.05]">
              {cs.alerts.map((a) => (
                <li key={a.id} className="grid gap-2 px-5 py-4 sm:grid-cols-[1fr_auto]">
                  <div className="space-y-1">
                    <p className="font-medium text-white">{c.rules[a.rule]}</p>
                    <AlertDetails details={a.details} t={t} locale={locale} />
                    {a.reviewNote && <p className="text-xs text-mist-400">{a.reviewNote}</p>}
                  </div>
                  <div className="space-y-1 text-end text-sm">
                    {a.paymentTransaction && (
                      <>
                        <Money minor={a.paymentTransaction.amountMinor} currency={a.paymentTransaction.currency} locale={locale} className="block" />
                        <span dir="ltr" className="num block text-xs text-mist-500">{a.paymentTransaction.reference}</span>
                      </>
                    )}
                    <StatusBadge status={a.severity} label={t.status.risk[a.severity]} />
                  </div>
                </li>
              ))}
              {cs.alerts.length === 0 && <li className="px-5 py-4 text-sm text-mist-500">{t.admin.noResults}</li>}
            </ul>
          </Panel>

          <Panel>
            <PanelHeader title={c.notes} />
            <ol className="space-y-3 p-5">
              {cs.notes.map((n) => (
                <li key={n.id} className="rounded-xl bg-white/[0.03] px-4 py-3">
                  <p className="whitespace-pre-line text-sm text-mist-100">{n.body}</p>
                  <p className="mt-1 text-xs text-mist-500">{n.author.name} — {formatDateTime(n.createdAt, locale)}</p>
                </li>
              ))}
              {cs.notes.length === 0 && <li className="text-sm text-mist-500">{c.noNotes}</li>}
            </ol>
            {canManage && (
              <div className="border-t border-white/[0.06] p-5">
                <ApiForm endpoint={endpoint} extra={{ action: "note" }} submitLabel={c.addNote} successMessage={c.noteAdded} variant="secondary" fields={[{ name: "body", label: c.addNote, type: "textarea", required: true }]} />
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel>
            <PanelHeader title={c.str} description={c.noAutoFiling} />
            <div className="space-y-4 p-5">
              <DescriptionList
                className="-mx-5 -mt-5"
                items={[
                  { label: t.common.status, value: <StatusBadge status={cs.strStatus} label={t.status.str[cs.strStatus]} /> },
                  ...(cs.strDraftedById ? [{ label: c.saveDraft, value: nameOf(cs.strDraftedById) }] : []),
                  ...(cs.strApprovedById ? [{ label: c.approveStr, value: nameOf(cs.strApprovedById) }] : []),
                  ...(cs.strFiledById ? [{ label: c.recordFiling, value: nameOf(cs.strFiledById) }] : []),
                  ...(cs.strExternalReference ? [{ label: c.externalReference, value: <span dir="ltr" className="num">{cs.strExternalReference}</span> }] : []),
                  ...(cs.strFiledAt ? [{ label: t.status.str.FILED, value: fmt(c.filedOn, { date: formatDateTime(cs.strFiledAt, locale) }) }] : []),
                ]}
              />
              {cs.strNarrative && !(canManage && (cs.strStatus === "NOT_STARTED" || cs.strStatus === "DRAFT") && !closed) && (
                <div>
                  <p className="mb-1 text-xs text-mist-500">{c.strNarrative}</p>
                  <p className="whitespace-pre-line rounded-xl bg-white/[0.03] px-4 py-3 text-sm text-mist-100">{cs.strNarrative}</p>
                </div>
              )}
              {canManage && !closed && (cs.strStatus === "NOT_STARTED" || cs.strStatus === "DRAFT") && (
                <ApiForm
                  endpoint={endpoint}
                  extra={{ action: "str_draft" }}
                  submitLabel={c.saveDraft}
                  successMessage={c.updated}
                  resetOnSuccess={false}
                  variant="secondary"
                  fields={[{ name: "narrative", label: c.strNarrative, type: "textarea", required: true, defaultValue: cs.strNarrative ?? "", hint: c.narrativeHint }]}
                />
              )}
              {canManage && !closed && cs.strStatus === "DRAFT" && (
                <ActionButton endpoint={endpoint} body={{ action: "str_submit" }} label={c.submitStr} variant="primary" confirm={{ title: c.submitStr, body: c.fourEyes }} successMessage={c.updated} />
              )}
              {cs.strStatus === "PENDING_APPROVAL" && (
                <>
                  <Notice tone="caution">{c.fourEyes}</Notice>
                  {auth.permissions.has("compliance.str.approve") && cs.strDraftedById !== auth.admin.id && !closed && (
                    <ActionButton endpoint={endpoint} body={{ action: "str_approve" }} label={c.approveStr} variant="primary" confirm={{ title: c.approveStr, body: c.noAutoFiling }} successMessage={c.updated} />
                  )}
                </>
              )}
              {canManage && !closed && cs.strStatus === "APPROVED_FOR_FILING" && (
                <ApiForm
                  endpoint={endpoint}
                  extra={{ action: "str_record_filing" }}
                  submitLabel={c.recordFiling}
                  successMessage={c.updated}
                  confirm={{ title: c.recordFiling, body: c.noAutoFiling }}
                  fields={[{ name: "externalReference", label: c.externalReference, required: true, dir: "ltr" }]}
                />
              )}
            </div>
          </Panel>

          {canManage && !closed && (
            <Panel>
              <PanelHeader title={c.changeStatus} />
              <div className="space-y-6 p-5">
                <ApiForm
                  endpoint={endpoint}
                  extra={{ action: "status" }}
                  submitLabel={c.changeStatus}
                  successMessage={c.updated}
                  variant="secondary"
                  fields={[
                    { name: "status", label: t.common.status, type: "select", required: true, defaultValue: cs.status, options: CASE_STATUSES.map((s) => ({ value: s, label: t.status.case[s] })) },
                    { name: "decisionNote", label: c.decisionNote, type: "textarea" },
                  ]}
                />
                {officers.length > 0 && (
                  <ApiForm
                    endpoint={endpoint}
                    extra={{ action: "assign" }}
                    submitLabel={c.assign}
                    successMessage={c.updated}
                    variant="secondary"
                    fields={[{ name: "adminId", label: c.assignee, type: "select", required: true, defaultValue: cs.assignedTo?.id ?? officers[0]?.id, options: officers.map((o) => ({ value: o.id, label: o.name })) }]}
                  />
                )}
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
