import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, PageHeader, Pagination, Panel, StatusBadge, Tabs } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { clampInt } from "@/lib/utils";
import { requireAdminPage } from "@/modules/auth/guards";
import { listKycApplications } from "@/modules/kyc/kyc.service";

export const metadata: Metadata = { title: "KYC reviews" };
const STATUSES = ["PENDING", "UNDER_REVIEW", "ADDITIONAL_INFO_REQUIRED", "APPROVED", "REJECTED"] as const;

export default async function AdminKycPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  await requireAdminPage("kyc.read");
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status);
  const page = clampInt(sp.page, 1, 10_000, 1);
  const result = await listKycApplications({ status, page });

  return (
    <div className="space-y-6">
      <PageHeader title={t.admin.kyc.queue} lead={t.admin.kyc.noAutoApproval} />
      <Tabs
        label={t.common.status}
        items={[
          { href: "/admin/kyc", label: t.common.all, active: !status },
          ...STATUSES.map((s) => ({ href: `/admin/kyc?status=${s}`, label: t.status.kyc[s], active: status === s })),
        ]}
      />
      <Panel>
        <DataTable
          rows={result.items}
          rowKey={(a) => a.id}
          empty={t.admin.noResults}
          columns={[
            { key: "ref", header: t.common.reference, cell: (a) => <Link href={`/admin/kyc/${a.id}`} dir="ltr" className="num font-medium text-white hover:text-gold">{a.reference}</Link> },
            { key: "customer", header: t.common.customer, cell: (a) => a.user.profile?.fullName },
            { key: "number", header: t.profile.customerNumber, cell: (a) => <span dir="ltr" className="num text-mist-300">{a.user.profile?.customerNumber}</span> },
            { key: "risk", header: t.admin.customer.risk, cell: (a) => a.user.profile && <StatusBadge status={a.user.profile.riskLevel} label={t.status.risk[a.user.profile.riskLevel]} /> },
            { key: "status", header: t.common.status, cell: (a) => <StatusBadge status={a.status} label={t.status.kyc[a.status]} /> },
            { key: "reviewer", header: t.admin.kyc.reviewer, cell: (a) => a.reviewer?.name ?? t.common.none },
            { key: "submitted", header: t.admin.kyc.submitted, cell: (a) => formatDateTime(a.submittedAt, locale) },
          ]}
        />
        <Pagination page={result.page} pages={result.pages} hrefFor={(p) => `/admin/kyc?${new URLSearchParams({ ...(status ? { status } : {}), page: String(p) })}`} labels={{ previous: t.common.previous, next: t.common.nextPage, pageOf: t.common.pageOf }} />
      </Panel>
    </div>
  );
}
