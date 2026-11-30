import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { CardRequestForm } from "@/components/forms/card-forms";
import { ButtonLink } from "@/components/ui/button";
import { Notice, PageHeader, Panel } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { roundHalfUpToUnit, smallestUsableUnit } from "@/lib/money";
import { requireCustomerPage } from "@/modules/auth/guards";
import { getSetting } from "@/modules/settings/settings.service";

export const metadata: Metadata = { title: "Request a card" };

export default async function RequestCardPage() {
  const { t } = await getI18n();
  const { user, profile } = await requireCustomerPage();
  const [cards, fees] = await Promise.all([getSetting("cards"), getSetting("fees")]);
  const flat = (minor: bigint, currency: "IQD" | "USD") => (minor > 0n ? roundHalfUpToUnit(minor, smallestUsableUnit(currency)).toString() : "0");
  return (
    <AppShell userId={user.id}>
      <div className="max-w-2xl">
        <PageHeader title={t.cards.requestTitle} back={{ href: "/cards", label: t.cards.title }} />
        {profile.kycStatus === "APPROVED" ? (
          <Panel className="p-5 sm:p-6">
            <CardRequestForm
              options={{ networks: cards.networks, productTypes: cards.productTypes, forms: cards.forms, currencies: cards.currencies }}
              fees={{
                VIRTUAL: { IQD: flat(fees.cardVirtual.IQD.fixedMinor, "IQD"), USD: flat(fees.cardVirtual.USD.fixedMinor, "USD") },
                PHYSICAL: { IQD: flat(fees.cardPhysical.IQD.fixedMinor, "IQD"), USD: flat(fees.cardPhysical.USD.fixedMinor, "USD") },
              }}
            />
          </Panel>
        ) : (
          <Notice tone="gold" title={t.cards.kycRequired} action={<ButtonLink href="/onboarding" size="sm">{t.dashboard.kycBannerAction}</ButtonLink>} />
        )}
      </div>
    </AppShell>
  );
}
