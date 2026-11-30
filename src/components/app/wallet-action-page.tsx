import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Notice, PageHeader, Panel } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";

/** Frame for add / withdraw / transfer screens: KYC gate + consistent header. */
export async function WalletActionPage({ title, lead, kycApproved, children }: { title: string; lead: string; kycApproved: boolean; children: ReactNode }) {
  const { t } = await getI18n();
  return (
    <div className="max-w-2xl">
      <PageHeader title={title} lead={lead} back={{ href: "/wallet", label: t.wallet.title }} />
      {kycApproved ? (
        <Panel className="p-5 sm:p-6">{children}</Panel>
      ) : (
        <Notice tone="gold" title={t.wallet.kycRequired} action={<ButtonLink href="/onboarding" size="sm">{t.dashboard.kycBannerAction}</ButtonLink>} />
      )}
    </div>
  );
}
