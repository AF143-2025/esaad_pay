import type { Metadata } from "next";
import { WalletActionPage } from "@/components/app/wallet-action-page";
import { TransferForm } from "@/components/forms/wallet-forms";
import { getI18n } from "@/lib/i18n/server";
import { feeRuleToView, isCurrencyCode } from "@/lib/money";
import { requireCustomerPage } from "@/modules/auth/guards";
import { getSetting } from "@/modules/settings/settings.service";

export const metadata: Metadata = { title: "Transfer" };

export default async function TransferPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t } = await getI18n();
  const { profile } = await requireCustomerPage();
  const params = await searchParams;
  const [{ enabled }, fees] = await Promise.all([getSetting("currencies"), getSetting("fees")]);
  const initial = isCurrencyCode(params.currency) && enabled.includes(params.currency) ? params.currency : enabled[0];
  return (
    <WalletActionPage title={t.wallet.transferTitle} lead={t.wallet.transferLead} kycApproved={profile.kycStatus === "APPROVED"}>
      <TransferForm enabled={enabled} initialCurrency={initial} feeRules={{ IQD: feeRuleToView(fees.transfer.IQD), USD: feeRuleToView(fees.transfer.USD) }} />
    </WalletActionPage>
  );
}
