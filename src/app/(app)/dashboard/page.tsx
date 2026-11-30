import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, CreditCard, Headset, History, Inbox } from "lucide-react";
import { BalancePanel } from "@/components/app/balance-panel";
import { TransactionRow } from "@/components/app/transaction-row";
import { BankCardVisual } from "@/components/cards/bank-card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Notice, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/config";
import { formatDateTime } from "@/lib/i18n/format";
import { requireCustomerPage } from "@/modules/auth/guards";
import { getWalletSummaries } from "@/modules/wallet/wallet.service";
import { listInAppNotifications } from "@/modules/notifications/notification.service";

export const metadata: Metadata = { title: "Home" };

export default async function DashboardPage() {
  const { t, locale } = await getI18n();
  const { user, profile } = await requireCustomerPage();
  const [wallets, recent, cards, notifications, txCount] = await Promise.all([
    getWalletSummaries(user.id),
    prisma.paymentTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 6 }),
    prisma.card.findMany({ where: { userId: user.id, status: { notIn: ["CANCELLED", "BLOCKED", "EXPIRED"] } }, orderBy: { createdAt: "desc" } }),
    listInAppNotifications(user.id, { take: 3 }),
    prisma.paymentTransaction.count({ where: { userId: user.id } }),
  ]);
  const approved = profile.kycStatus === "APPROVED";
  const firstName = (locale === "ar" ? profile.nameAr : profile.nameEn).split(" ")[0];
  const actions = [
    { href: "/wallet/add", label: t.dashboard.addMoney, icon: ArrowDownToLine },
    { href: "/wallet/withdraw", label: t.dashboard.withdraw, icon: ArrowUpFromLine },
    { href: "/wallet/transfer", label: t.dashboard.transfer, icon: ArrowLeftRight },
    { href: "/cards", label: t.dashboard.myCards, icon: CreditCard },
    { href: "/transactions", label: t.dashboard.history, icon: History },
    { href: "/support", label: t.dashboard.support, icon: Headset },
  ];
  const activeCards = cards.filter((c) => c.status === "ACTIVE").length;
  const card = cards[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-[1.8rem] font-semibold text-white">{fmt(t.dashboard.greeting, { name: firstName })}</h1>
        <StatusBadge status={profile.kycStatus} label={`${t.onboarding.statusTitle}: ${t.status.kyc[profile.kycStatus]}`} />
      </div>

      {!approved && (
        <Notice
          tone={profile.kycStatus === "PENDING" || profile.kycStatus === "UNDER_REVIEW" ? "info" : "gold"}
          title={profile.kycStatus === "PENDING" || profile.kycStatus === "UNDER_REVIEW" ? t.dashboard.kycPendingTitle : t.dashboard.kycBannerTitle}
          action={
            profile.kycStatus === "PENDING" || profile.kycStatus === "UNDER_REVIEW" ? undefined : (
              <ButtonLink href="/onboarding" size="sm">
                {t.dashboard.kycBannerAction}
              </ButtonLink>
            )
          }
        >
          {profile.kycStatus === "PENDING" || profile.kycStatus === "UNDER_REVIEW" ? t.dashboard.kycPendingBody : t.dashboard.kycBannerBody}
        </Notice>
      )}

      <BalancePanel wallets={wallets.map((w) => ({ currency: w.currency, availableMinor: w.availableMinor.toString(), onHoldMinor: w.onHoldMinor.toString() }))} />

      <nav aria-label={t.dashboard.quickActions}>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {actions.map((a) => (
            <li key={a.href}>
              <Link href={a.href} className="flex flex-col items-center gap-2 rounded-2xl px-1 py-3 text-center text-[0.8rem] text-mist-200 transition-colors hover:bg-white/[0.03] hover:text-white">
                <span className="grid h-12 w-12 place-items-center rounded-full border border-gold/25 bg-ink-700 text-gold">
                  <a.icon aria-hidden className="h-5 w-5" />
                </span>
                {a.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <Panel>
          <PanelHeader
            title={t.dashboard.recent}
            action={
              <Link href="/transactions" className="text-sm text-gold-200 hover:text-gold">
                {t.common.viewAll}
              </Link>
            }
          />
          {recent.length === 0 ? (
            <EmptyState icon={<Inbox className="h-5 w-5" />} title={t.dashboard.noTransactions} action={approved ? <ButtonLink href="/wallet/add" size="sm">{t.dashboard.addMoney}</ButtonLink> : undefined} />
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {recent.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} t={t} locale={locale} />
              ))}
            </div>
          )}
        </Panel>

        <div className="space-y-6">
          <Panel className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold text-white">{t.dashboard.myCards}</h2>
              <Link href="/cards" className="text-sm text-gold-200 hover:text-gold">
                {t.common.viewAll}
              </Link>
            </div>
            {card ? (
              <Link href={`/cards/${card.id}`} className="block">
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
                />
              </Link>
            ) : (
              <EmptyState icon={<CreditCard className="h-5 w-5" />} title={t.dashboard.noCards} action={approved ? <ButtonLink href="/cards/request" size="sm">{t.dashboard.requestCard}</ButtonLink> : undefined} />
            )}
            <dl className="mt-5 grid grid-cols-3 gap-3 text-center">
              {[
                [t.dashboard.activeCards, String(activeCards)],
                [t.dashboard.totalTransactions, String(txCount)],
                [t.dashboard.accountStatus, t.status.user[user.status]],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-ink-800 px-2 py-3">
                  <dt className="text-[0.7rem] text-mist-400">{label}</dt>
                  <dd className="num mt-1 text-sm font-semibold text-white">{value}</dd>
                </div>
              ))}
            </dl>
          </Panel>

          <Panel>
            <PanelHeader
              title={t.dashboard.notificationsTitle}
              action={
                <Link href="/notifications" className="text-sm text-gold-200 hover:text-gold">
                  {t.common.viewAll}
                </Link>
              }
            />
            {notifications.length === 0 ? (
              <p className="px-5 py-6 text-sm text-mist-400">{t.notifications.empty}</p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {notifications.map((n) => (
                  <li key={n.id} className="px-5 py-3">
                    <p className="text-sm font-medium text-white">{n.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-mist-400">{n.body}</p>
                    <p className="mt-1 text-[0.7rem] text-mist-500">{formatDateTime(n.createdAt, locale)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
