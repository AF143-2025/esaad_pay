import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckSquare, FileText } from "lucide-react";
import { ActionButton } from "@/components/client/action-button";
import { ApiForm } from "@/components/client/api-form";
import { DescriptionList, Notice, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { formatDate, formatDateTime } from "@/lib/i18n/format";
import { isAppError } from "@/lib/errors";
import { requireAdminPage } from "@/modules/auth/guards";
import { getKycApplicationDetail } from "@/modules/kyc/kyc.service";

export const metadata: Metadata = { title: "KYC review" };

export default async function AdminKycDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await getI18n();
  const auth = await requireAdminPage("kyc.read");
  const { id } = await params;
  let detail;
  try {
    detail = await getKycApplicationDetail(id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const { app, history, previous, duplicateIdentityMatches } = detail;
  const profile = app.user.profile!;
  const k = t.admin.kyc;
  const doc = app.documents[0];
  const fileIds = doc ? [doc.frontFileId, doc.backFileId, doc.selfieFileId].filter((f): f is string => !!f) : [];
  const files = await prisma.storedFile.findMany({ where: { id: { in: fileIds } }, select: { id: true, mimeType: true } });
  const fileLabels: Record<string, string> = doc ? { [doc.frontFileId]: t.onboarding.front, ...(doc.backFileId ? { [doc.backFileId]: t.onboarding.back } : {}), ...(doc.selfieFileId ? { [doc.selfieFileId]: t.onboarding.selfie } : {}) } : {};
  const endpoint = `/api/v1/admin/kyc/${app.id}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={profile.fullName}
        lead={<span dir="ltr" className="num">{app.reference}</span>}
        back={{ href: "/admin/kyc", label: k.queue }}
        actions={<StatusBadge status={app.status} label={t.status.kyc[app.status]} />}
      />
      {duplicateIdentityMatches > 0 && <Notice tone="negative" title={k.duplicates}>{duplicateIdentityMatches}</Notice>}
      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <div className="space-y-6">
          <Panel>
            <PanelHeader title={k.documents} />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              {files.map((f) => (
                <figure key={f.id} className="space-y-2">
                  {f.mimeType.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/v1/admin/files/${f.id}`} alt={fileLabels[f.id]} className="w-full rounded-xl border border-white/10 bg-black object-contain" />
                  ) : (
                    <a href={`/api/v1/admin/files/${f.id}`} target="_blank" rel="noopener" className="flex h-32 items-center justify-center gap-2 rounded-xl border border-white/10 bg-ink-800 text-sm text-gold-200">
                      <FileText aria-hidden className="h-5 w-5" /> PDF
                    </a>
                  )}
                  <figcaption className="text-xs text-mist-400">{fileLabels[f.id]}</figcaption>
                </figure>
              ))}
            </div>
            {doc && (
              <DescriptionList
                items={[
                  { label: t.onboarding.documentType, value: t.documentTypes[doc.type] },
                  { label: t.onboarding.documentNumber, value: <span dir="ltr" className="num">•••• {doc.documentNumberLast4}</span> },
                  { label: t.onboarding.issuingCountry, value: doc.issuingCountry },
                  ...(doc.expiryDate ? [{ label: t.onboarding.expiryDate, value: formatDate(doc.expiryDate, locale) }] : []),
                ]}
              />
            )}
          </Panel>
          <Panel>
            <PanelHeader title={t.admin.customer.profile} />
            <DescriptionList
              items={[
                { label: t.auth.nameAr, value: profile.nameAr },
                { label: t.auth.nameEn, value: <span dir="ltr">{profile.nameEn}</span> },
                ...(profile.dateOfBirth ? [{ label: t.onboarding.dateOfBirth, value: formatDate(profile.dateOfBirth, locale) }] : []),
                { label: t.onboarding.nationality, value: profile.nationality ?? t.common.none },
                { label: t.onboarding.city, value: profile.city ?? t.common.none },
                { label: t.onboarding.addressLine, value: profile.addressLine ?? t.common.none },
                { label: t.admin.customer.risk, value: <StatusBadge status={profile.riskLevel} label={t.status.risk[profile.riskLevel]} /> },
                { label: k.providerCheck, value: app.providerCheckStatus ?? t.common.none },
                { label: t.profile.customerNumber, value: <Link href={`/admin/customers/${app.userId}`} dir="ltr" className="num hover:text-gold">{profile.customerNumber}</Link> },
              ]}
            />
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel className="p-5">
            <h2 className="flex items-center gap-2 font-semibold text-white">
              <CheckSquare aria-hidden className="h-4 w-4 text-gold" />
              {k.checklist}
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-mist-300">
              {k.checklistItems.map((item) => (
                <li key={item} className="flex gap-2">
                  <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold/70" />
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-mist-500">{k.noAutoApproval}</p>
          </Panel>

          {app.status === "PENDING" && auth.permissions.has("kyc.review") && (
            <Panel className="p-5">
              <ActionButton endpoint={endpoint} body={{ action: "start_review" }} label={k.startReview} variant="primary" size="md" />
            </Panel>
          )}

          {app.status === "UNDER_REVIEW" && auth.permissions.has("kyc.decide") && (
            <>
              <Panel className="p-5">
                <h3 className="mb-3 font-semibold text-white">{k.approve}</h3>
                <ApiForm endpoint={endpoint} extra={{ action: "approve" }} submitLabel={k.approve} confirm={{ title: k.approve, body: k.noAutoApproval }} fields={[{ name: "reason", label: k.decisionReason, type: "textarea" }]} />
              </Panel>
              <Panel className="p-5">
                <h3 className="mb-3 font-semibold text-white">{k.requestInfo}</h3>
                <ApiForm endpoint={endpoint} extra={{ action: "request_info" }} submitLabel={k.requestInfo} variant="secondary" fields={[{ name: "customerMessage", label: k.customerMessage, type: "textarea", required: true }, { name: "reason", label: k.decisionReason }]} />
              </Panel>
              <Panel className="p-5">
                <h3 className="mb-3 font-semibold text-white">{k.reject}</h3>
                <ApiForm endpoint={endpoint} extra={{ action: "reject" }} submitLabel={k.reject} variant="danger" confirm={{ title: k.reject }} fields={[{ name: "reason", label: k.decisionReason, type: "textarea", required: true }, { name: "customerMessage", label: k.customerMessage }]} />
              </Panel>
            </>
          )}

          <Panel>
            <PanelHeader title={k.history} />
            <ul className="divide-y divide-white/[0.05] text-sm">
              {history.map((h) => (
                <li key={h.id.toString()} className="px-5 py-3">
                  <p dir="ltr" className="text-white">{h.action}</p>
                  <p className="text-xs text-mist-500">{h.actorLabel ?? h.actorType} — {formatDateTime(h.createdAt, locale)}</p>
                </li>
              ))}
            </ul>
            {previous.length > 0 && (
              <div className="border-t border-white/[0.06] px-5 py-3 text-sm">
                <p className="mb-2 text-mist-400">{k.previous}</p>
                {previous.map((p) => (
                  <Link key={p.id} href={`/admin/kyc/${p.id}`} className="flex justify-between py-1 hover:text-gold">
                    <span dir="ltr" className="num">{p.reference}</span>
                    <StatusBadge status={p.status} label={t.status.kyc[p.status]} />
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
