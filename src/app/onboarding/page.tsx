import type { Metadata } from "next";
import { CheckCircle2, Clock3, SearchCheck } from "lucide-react";
import { AuthShell } from "@/components/layout/auth-shell";
import { KycWizard } from "@/components/forms/kyc-wizard";
import { ButtonLink } from "@/components/ui/button";
import { Notice, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { requireCustomerPage } from "@/modules/auth/guards";
import { getKycOverview } from "@/modules/kyc/kyc.service";

export const metadata: Metadata = { title: "Identity verification" };

export default async function OnboardingPage() {
  const { t } = await getI18n();
  const { user, profile } = await requireCustomerPage();
  const overview = await getKycOverview(user.id);
  const status = overview.status;
  const inReview = status === "PENDING" || status === "UNDER_REVIEW";

  return (
    <AuthShell wide>
      <h1 className="font-display text-[2rem] font-semibold text-white">{t.onboarding.title}</h1>
      <p className="mt-2 text-mist-300">{t.onboarding.lead}</p>

      {(inReview || status === "APPROVED") && (
        <div className="mt-8 rounded-2xl border border-white/[0.07] bg-ink-700 p-6">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 font-medium text-white">
              {status === "APPROVED" ? <CheckCircle2 aria-hidden className="h-5 w-5 text-positive" /> : status === "UNDER_REVIEW" ? <SearchCheck aria-hidden className="h-5 w-5 text-gold" /> : <Clock3 aria-hidden className="h-5 w-5 text-gold" />}
              {t.onboarding.statusTitle}
            </p>
            <StatusBadge status={status} label={t.status.kyc[status]} />
          </div>
          <p className="mt-3 text-sm leading-relaxed text-mist-300">
            {status === "APPROVED" ? t.onboarding.approvedBody : status === "UNDER_REVIEW" ? t.onboarding.underReviewBody : t.onboarding.pendingBody}
          </p>
          {overview.latest && <p dir="ltr" className="num mt-2 text-xs text-mist-500">{overview.latest.reference}</p>}
          <ButtonLink href="/dashboard" variant="secondary" className="mt-5">
            {t.nav.home}
          </ButtonLink>
        </div>
      )}

      {overview.canSubmit && (
        <div className="mt-8 space-y-6">
          {status === "REJECTED" && (
            <Notice tone="negative" title={t.status.kyc.REJECTED}>
              {t.onboarding.rejectedBody}
              {overview.latest?.decisionReason && <span className="mt-1 block">{overview.latest.decisionReason}</span>}
            </Notice>
          )}
          {status === "ADDITIONAL_INFO_REQUIRED" && (
            <Notice tone="caution" title={t.onboarding.messageFromTeam}>
              {overview.latest?.customerMessage ?? t.onboarding.infoBody}
            </Notice>
          )}
          <KycWizard names={{ fullName: profile.fullName, nameAr: profile.nameAr, nameEn: profile.nameEn }} initial={overview.profile} />
        </div>
      )}
    </AuthShell>
  );
}
