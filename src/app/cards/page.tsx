import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CreditCard, Plus } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { PublicShell } from "@/components/layout/public-shell";
import { PublicCards } from "@/components/app/public-cards";
import { BankCardVisual } from "@/components/cards/bank-card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Notice, PageHeader, Panel, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { getCustomerSession } from "@/modules/auth/current";
import { listCustomerCards } from "@/modules/cards/card.service";

export const metadata: Metadata = { title: "Cards" };

/**
 * /cards is listed both as a public website page and as a customer page in the product brief.
 * Signed-in customers see their cards; everyone else sees the public card information page.
 */
export default async function CardsPage() {
  const { t } = await getI18n();
  const session = await getCustomerSession();
  const user = session?.stage === "ACTIVE" && session.user && session.user.status !== "SUSPENDED" && session.user.status !== "CLOSED" ? session.user : null;
  if (!user) {
    return (
      <PublicShell>
        <PublicCards t={t} />
      </PublicShell>
    );
  }
  if (!user.phoneVerifiedAt || !user.emailVerifiedAt) redirect("/verify");
  const cards = await listCustomerCards(user.id);
  const approved = user.profile?.kycStatus === "APPROVED";

  return (
    <AppShell userId={user.id}>
      <div className="space-y-6">
        <PageHeader
          title={t.cards.title}
          lead={t.cards.lead}
          actions={
            approved ? (
              <ButtonLink href="/cards/request" size="sm">
                <Plus aria-hidden className="h-4 w-4" />
                {t.cards.requestCard}
              </ButtonLink>
            ) : undefined
          }
        />
        {!approved && <Notice tone="gold" title={t.cards.kycRequired} action={<ButtonLink href="/onboarding" size="sm">{t.dashboard.kycBannerAction}</ButtonLink>} />}
        {cards.length === 0 ? (
          <Panel>
            <EmptyState icon={<CreditCard className="h-5 w-5" />} title={t.cards.noCards} action={approved ? <ButtonLink href="/cards/request" size="sm">{t.cards.requestCard}</ButtonLink> : undefined} />
          </Panel>
        ) : (
          <ul className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {cards.map((card) => (
              <li key={card.id}>
                <Link href={`/cards/${card.id}`} className="group block space-y-3">
                  <BankCardVisual
                    network={card.network}
                    form={card.form}
                    productType={card.productType}
                    status={card.status}
                    last4={card.last4}
                    nameOnCard={card.nameOnCard}
                    isSandbox={card.isSandbox}
                    expiryMonth={card.expiryMonth}
                    expiryYear={card.expiryYear}
                    labels={{ form: t.cardForms[card.form], product: t.productTypes[card.productType], status: t.status.card[card.status], validThru: t.cards.validThru, sandbox: t.cards.sandboxCard, frozen: t.cards.frozenOverlay }}
                    className="transition-transform duration-200 group-hover:-translate-y-0.5"
                  />
                  <div className="flex items-center justify-between px-1">
                    <span className="text-sm text-mist-200">
                      {t.networks[card.network]} — {t.cardForms[card.form]} — {card.currency}
                    </span>
                    <StatusBadge status={card.status} label={t.status.card[card.status]} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-mist-500">{t.cards.issuerNote}</p>
      </div>
    </AppShell>
  );
}
