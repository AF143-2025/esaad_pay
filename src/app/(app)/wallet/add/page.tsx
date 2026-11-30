import type { Metadata } from "next";
import { WalletActionPage } from "@/components/app/wallet-action-page";
import { DepositForm } from "@/components/forms/wallet-forms";
import { getI18n } from "@/lib/i18n/server";
import { isCurrencyCode } from "@/lib/money";
import { requireCustomerPage } from "@/modules/auth/guards";
import { getSetting } from "@/modules/settings/settings.service";

export const metadata: Metadata = { title: "Add money" };

export default async function AddMoneyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t } = await getI18n();
  const { profile } = await requireCustomerPage();
  const params = await searchParams;
  const { enabled } = await getSetting("currencies");
  const initial = isCurrencyCode(params.currency) && enabled.includes(params.currency) ? params.currency : enabled[0];
  return (
    <WalletActionPage title={t.wallet.addTitle} lead={t.wallet.addLead} kycApproved={profile.kycStatus === "APPROVED"}>
      <DepositForm enabled={enabled} initialCurrency={initial} />
    </WalletActionPage>
  );
}
