import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { DataTable, PageHeader, Pagination, Panel, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDate } from "@/lib/i18n/format";
import { clampInt } from "@/lib/utils";
import { requireAdminPage } from "@/modules/auth/guards";
import { searchCustomers } from "@/modules/admin/customer-admin.service";

export const metadata: Metadata = { title: "Customers" };
const USER_STATUSES = ["PENDING_VERIFICATION", "ACTIVE", "SUSPENDED", "CLOSED"] as const;
const KYC_STATUSES = ["NOT_SUBMITTED", "PENDING", "UNDER_REVIEW", "APPROVED", "REJECTED", "ADDITIONAL_INFO_REQUIRED"] as const;

export default async function AdminCustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  await requireAdminPage("customers.read");
  const sp = await searchParams;
  const status = USER_STATUSES.find((s) => s === sp.status);
  const kycStatus = KYC_STATUSES.find((s) => s === sp.kycStatus);
  const page = clampInt(sp.page, 1, 10_000, 1);
  const result = await searchCustomers({ q: sp.q?.slice(0, 100), status, kycStatus, page });
  const hrefFor = (p: number) => `/admin/customers?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(status ? { status } : {}), ...(kycStatus ? { kycStatus } : {}), page: String(p) })}`;

  return (
    <div className="space-y-6">
      <PageHeader title={t.admin.nav.customers} />
      <Panel className="p-4">
        <form method="get" className="flex flex-wrap gap-3">
          <Input name="q" defaultValue={sp.q} placeholder={t.admin.searchCustomers} className="min-w-[16rem] flex-1" aria-label={t.admin.search} />
          <Select name="status" defaultValue={status ?? ""} aria-label={t.common.status} className="w-48">
            <option value="">{t.common.status}: {t.common.all}</option>
            {USER_STATUSES.map((s) => <option key={s} value={s}>{t.status.user[s]}</option>)}
          </Select>
          <Select name="kycStatus" defaultValue={kycStatus ?? ""} aria-label="KYC" className="w-56">
            <option value="">KYC: {t.common.all}</option>
            {KYC_STATUSES.map((s) => <option key={s} value={s}>{t.status.kyc[s]}</option>)}
          </Select>
          <Button type="submit" variant="secondary">{t.common.search}</Button>
        </form>
      </Panel>
      <Panel>
        <DataTable
          rows={result.items}
          rowKey={(u) => u.id}
          empty={t.admin.noResults}
          columns={[
            { key: "name", header: t.common.customer, cell: (u) => <Link href={`/admin/customers/${u.id}`} className="font-medium text-white hover:text-gold">{locale === "ar" ? u.profile?.nameAr : u.profile?.fullName}</Link> },
            { key: "number", header: t.profile.customerNumber, cell: (u) => <span dir="ltr" className="num">{u.profile?.customerNumber}</span> },
            { key: "contact", header: t.auth.phone, cell: (u) => <span dir="ltr" className="num text-mist-300">{u.phone}</span> },
            { key: "status", header: t.common.status, cell: (u) => <StatusBadge status={u.status} label={t.status.user[u.status]} /> },
            { key: "kyc", header: "KYC", cell: (u) => u.profile && <StatusBadge status={u.profile.kycStatus} label={t.status.kyc[u.profile.kycStatus]} /> },
            { key: "risk", header: t.admin.customer.risk, cell: (u) => u.profile && <StatusBadge status={u.profile.riskLevel} label={t.status.risk[u.profile.riskLevel]} /> },
            { key: "joined", header: t.admin.customer.joined, cell: (u) => formatDate(u.createdAt, locale) },
          ]}
        />
        <Pagination page={result.page} pages={result.pages} hrefFor={hrefFor} labels={{ previous: t.common.previous, next: t.common.nextPage, pageOf: t.common.pageOf }} />
      </Panel>
    </div>
  );
}
