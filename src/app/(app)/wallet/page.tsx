import type { Metadata } from "next";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Inbox } from "lucide-react";
import { TransactionRow } from "@/components/app/transaction-row";
import { WedgeField } from "@/components/brand/wedge-field";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Money, Notice, PageHeader, Panel, PanelHeader, Tabs } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { isCurrencyCode, type CurrencyCode } from "@/lib/money";
import { requireCustomerPage } from "@/modules/auth/guards";
import { getSetting } from "@/modules/settings/settings.service";
import { getWalletSummaries } from "@/modules/wallet/wallet.service";

export const metadata: Metadata = { title: "Wallet" };

export default async function WalletPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { t, locale } = await getI18n();
  const { user, profile } = await requireCustomerPage();
  const params = await searchParams;
  const currency: CurrencyCode = isCurrencyCode(params.currency) ? params.currency : "IQD";
  const [wallets, currencies] = await Promise.all([getWalletSummaries(user.id), getSetting("currencies")]);
  const wallet = wallets.find((w) => w.currency === currency)!;
  const activity = await prisma.paymentTransaction.findMany({ where: { walletId: wallet.id }, orderBy: { createdAt: "desc" }, take: 15 });
  const enabled = currencies.enabled.includes(currency);
  const approved = profile.kycStatus === "APPROVED";

  return (
    <div className="space-y-6">
      <PageHeader title={t.wallet.title} />
      <Tabs label={t.dashboard.switchCurrency} items={wallets.map((w) => ({ href: `/wallet?currency=${w.currency}`, label: w.currency, active: w.currency === currency }))} />
      {!approved && (
        <Notice tone="gold" title={t.wallet.kycRequired} action={<ButtonLink href="/onboarding" size="sm">{t.dashboard.kycBannerAction}</ButtonLink>} />
      )}
      {!enabled && <Notice tone="caution">{t.wallet.unavailableCurrency}</Notice>}

      <section className="relative overflow-hidden rounded-3xl border border-gold/20 bg-[#13110D] p-6 sm:p-7">
        <WedgeField width={720} height={56} seed={currency === "IQD" ? 5 : 8} rowGap={12} opacity={0.16} className="pointer-events-none absolute inset-x-0 top-0 w-full" />
        <div className="relative mt-5 grid gap-6 sm:grid-cols-3">
          <div>
            <p className="text-sm text-mist-300">{t.wallet.available}</p>
            <p className="mt-2 font-display text-[2.3rem] font-semibold leading-none text-gold-100">
              <Money minor={wallet.availableMinor} currency={currency} locale={locale} />
            </p>
          </div>
          <div>
            <p className="text-sm text-mist-400">{t.wallet.onHold}</p>
            <p className="mt-2 text-lg font-semibold text-white">
              <Money minor={wallet.onHoldMinor} currency={currency} locale={locale} />
            </p>
          </div>
          <div>
            <p className="text-sm text-mist-400">{t.wallet.pendingIn}</p>
            <p className="mt-2 text-lg font-semibold text-white">
              <Money minor={wallet.pendingIncomingMinor} currency={currency} locale={locale} />
            </p>
          </div>
        </div>
        <div className="relative mt-6 flex flex-wrap gap-2">
          <ButtonLink href={`/wallet/add?currency=${currency}`} size="sm">
            <ArrowDownToLine aria-hidden className="h-4 w-4" />
            {t.dashboard.addMoney}
          </ButtonLink>
          <ButtonLink href={`/wallet/withdraw?currency=${currency}`} size="sm" variant="secondary">
            <ArrowUpFromLine aria-hidden className="h-4 w-4" />
            {t.dashboard.withdraw}
          </ButtonLink>
          <ButtonLink href={`/wallet/transfer?currency=${currency}`} size="sm" variant="secondary">
            <ArrowLeftRight aria-hidden className="h-4 w-4" />
            {t.dashboard.transfer}
          </ButtonLink>
        </div>
      </section>

      <Panel>
        <PanelHeader title={t.wallet.activity} />
        {activity.length === 0 ? (
          <EmptyState icon={<Inbox className="h-5 w-5" />} title={t.dashboard.noTransactions} />
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {activity.map((tx) => (
              <TransactionRow key={tx.id} tx={tx} t={t} locale={locale} />
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
