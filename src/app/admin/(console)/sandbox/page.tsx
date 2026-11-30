import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { SandboxButton, SandboxForm } from "@/components/admin/sandbox-tools";
import { Money, Notice, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { prisma } from "@/database/client";
import { isSandboxMode } from "@/lib/env";
import { getI18n } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/i18n/format";
import { requireAdminPage } from "@/modules/auth/guards";

export const metadata: Metadata = { title: "Sandbox console" };
const profileSelect = { select: { id: true, profile: { select: { fullName: true, customerNumber: true } } } } as const;

export default async function AdminSandboxPage() {
  const { t, locale } = await getI18n();
  await requireAdminPage("sandbox.simulate");
  const s = t.admin.sandbox;

  if (!isSandboxMode()) {
    return (
      <div className="space-y-6">
        <PageHeader title={s.title} />
        <Notice tone="neutral">{s.disabled}</Notice>
      </div>
    );
  }

  const [deposits, withdrawals, cardRequests, deliveries, cards, authorizations, kycApps] = await Promise.all([
    prisma.deposit.findMany({ where: { status: "PENDING", providerReference: { not: null } }, orderBy: { createdAt: "desc" }, take: 20, include: { user: profileSelect } }),
    prisma.withdrawal.findMany({ where: { status: { in: ["PENDING", "PROCESSING"] }, providerReference: { not: null } }, orderBy: { createdAt: "desc" }, take: 20, include: { user: profileSelect } }),
    prisma.cardRequest.findMany({ where: { status: "SUBMITTED" }, orderBy: { createdAt: "desc" }, take: 20, include: { user: profileSelect } }),
    prisma.card.findMany({ where: { form: "PHYSICAL", providerCardToken: { not: null }, deliveryStatus: { in: ["PREPARING", "SHIPPED", "OUT_FOR_DELIVERY", "RETURNED"] } }, take: 20, include: { user: profileSelect } }),
    prisma.card.findMany({ where: { status: { in: ["ACTIVE", "FROZEN"] }, providerCardToken: { not: null } }, orderBy: { createdAt: "desc" }, take: 20, include: { user: profileSelect } }),
    prisma.paymentTransaction.findMany({ where: { status: "PENDING", providerReference: { startsWith: "auth:" } }, orderBy: { createdAt: "desc" }, take: 20, include: { user: profileSelect } }),
    prisma.kycApplication.findMany({ where: { status: { in: ["PENDING", "UNDER_REVIEW"] }, providerReference: { not: null }, providerCheckStatus: null }, take: 20, include: { user: profileSelect } }),
  ]);

  const who = (u: { id: string; profile: { fullName: string; customerNumber: string } | null }) => (
    <Link href={`/admin/customers/${u.id}`} className="text-mist-200 hover:text-gold">{u.profile?.fullName}</Link>
  );

  return (
    <div className="space-y-6">
      <PageHeader title={s.title} lead={s.lead} />
      <Notice tone="gold" title={t.common.sandboxBanner}>{t.common.sandboxExplainer}</Notice>

      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={s.pendingDeposits} empty={s.nothing} count={deposits.length}>
          {deposits.map((d) => (
            <Row key={d.id} main={<Money minor={d.amountMinor} currency={d.currency} locale={locale} className="text-white" />} meta={<>{who(d.user)} <span dir="ltr" className="num">{d.reference}</span> {t.depositMethods[d.method]}</>}>
              <SandboxButton body={{ action: "deposit_settle", depositId: d.id, outcome: "COMPLETED" }} label={s.settle} variant="primary" />
              <SandboxButton body={{ action: "deposit_settle", depositId: d.id, outcome: "FAILED" }} label={s.fail} variant="ghost" />
            </Row>
          ))}
        </Section>

        <Section title={s.processingWithdrawals} empty={s.nothing} count={withdrawals.length}>
          {withdrawals.map((w) => (
            <Row key={w.id} main={<Money minor={w.amountMinor} currency={w.currency} locale={locale} className="text-white" />} meta={<>{who(w.user)} <span dir="ltr" className="num">{w.destinationMasked}</span></>}>
              <SandboxButton body={{ action: "withdrawal_settle", withdrawalId: w.id, outcome: "COMPLETED" }} label={s.settle} variant="primary" />
              <SandboxButton body={{ action: "withdrawal_settle", withdrawalId: w.id, outcome: "FAILED" }} label={s.fail} variant="ghost" />
            </Row>
          ))}
        </Section>

        <Section title={s.submittedCardRequests} empty={s.nothing} count={cardRequests.length}>
          {cardRequests.map((r) => (
            <Row key={r.id} main={`${t.networks[r.network]} ${t.cardForms[r.form]} ${t.productTypes[r.productType]} ${r.currency}`} meta={<>{who(r.user)} <span dir="ltr" className="num">{r.reference}</span></>}>
              <SandboxButton body={{ action: "card_issue", cardRequestId: r.id, outcome: "ISSUED" }} label={s.issue} variant="primary" />
              <SandboxButton body={{ action: "card_issue", cardRequestId: r.id, outcome: "FAILED" }} label={s.fail} variant="ghost" />
            </Row>
          ))}
        </Section>

        <Section title={s.kycChecks} empty={s.nothing} count={kycApps.length}>
          {kycApps.map((k) => (
            <Row key={k.id} main={<span dir="ltr" className="num">{k.reference}</span>} meta={<>{who(k.user)} {t.status.kyc[k.status]}</>}>
              <SandboxButton body={{ action: "kyc_check", kycApplicationId: k.id, result: "CLEAR" }} label={s.clear} />
              <SandboxButton body={{ action: "kyc_check", kycApplicationId: k.id, result: "CONSIDER" }} label={s.consider} variant="ghost" />
            </Row>
          ))}
        </Section>
      </div>

      <Section title={s.physicalCards} empty={s.nothing} count={deliveries.length}>
        {deliveries.map((c) => (
          <li key={c.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[1fr_2fr] lg:items-end">
            <div>
              <p className="text-white">{t.networks[c.network]} <span dir="ltr" className="num">•••• {c.last4}</span></p>
              <p className="text-xs text-mist-400">{who(c.user)} <StatusBadge status={c.deliveryStatus} label={t.status.delivery[c.deliveryStatus]} /></p>
            </div>
            <SandboxForm
              extra={{ action: "card_delivery", cardId: c.id }}
              submitLabel={s.deliveryStep}
              fields={[{ name: "status", label: t.cards.delivery, type: "select", required: true, defaultValue: c.deliveryStatus === "PREPARING" ? "SHIPPED" : c.deliveryStatus === "SHIPPED" ? "OUT_FOR_DELIVERY" : "DELIVERED", options: (["PREPARING", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "RETURNED"] as const).map((v) => ({ value: v, label: t.status.delivery[v] })) }]}
            />
          </li>
        ))}
      </Section>

      <Section title={s.activeCards} empty={s.nothing} count={cards.length}>
        {cards.map((c) => (
          <li key={c.id} className="space-y-4 px-5 py-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-white">
                {t.networks[c.network]} {t.cardForms[c.form]} <span dir="ltr" className="num">•••• {c.last4}</span> <span className="text-mist-400">{c.currency}</span>
              </p>
              <span className="flex items-center gap-2 text-xs text-mist-400">{who(c.user)} <StatusBadge status={c.status} label={t.status.card[c.status]} /></span>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-white/[0.06] p-4">
                <p className="mb-3 text-sm font-medium text-mist-100">{s.purchase}</p>
                <SandboxForm
                  extra={{ action: "card_purchase", cardId: c.id }}
                  submitLabel={s.purchase}
                  fields={[
                    { name: "amount", label: t.common.amount, required: true, dir: "ltr", inputMode: "decimal", defaultValue: c.currency === "USD" ? "25.00" : "25000" },
                    { name: "merchantName", label: s.merchantName, required: true, defaultValue: "Sandbox Market" },
                    { name: "channel", label: s.channel, type: "select", required: true, defaultValue: "ONLINE", options: [{ value: "ONLINE", label: s.channels.ONLINE }, { value: "POS", label: s.channels.POS }] },
                    { name: "merchantCountry", label: s.merchantCountry, required: true, dir: "ltr", defaultValue: "IQ" },
                    { name: "settle", label: s.settleNow, type: "checkbox", defaultValue: "true" },
                  ]}
                />
              </div>
              <div className="rounded-xl border border-white/[0.06] p-4">
                <p className="mb-3 text-sm font-medium text-mist-100">{s.refund}</p>
                <SandboxForm
                  extra={{ action: "card_refund", cardId: c.id }}
                  submitLabel={s.refund}
                  fields={[
                    { name: "amount", label: t.common.amount, required: true, dir: "ltr", inputMode: "decimal", defaultValue: c.currency === "USD" ? "5.00" : "5000" },
                    { name: "merchantName", label: s.merchantName, required: true, defaultValue: "Sandbox Market" },
                  ]}
                />
              </div>
            </div>
          </li>
        ))}
      </Section>

      <Section title={s.pendingAuthorizations} empty={s.nothing} count={authorizations.length}>
        {authorizations.map((p) => (
          <Row key={p.id} main={<Money minor={p.amountMinor} currency={p.currency} locale={locale} className="text-white" />} meta={<>{who(p.user)} {p.merchantName} {formatDateTime(p.createdAt, locale)}</>}>
            <SandboxButton body={{ action: "card_reversal", paymentTransactionId: p.id }} label={s.reverse} />
          </Row>
        ))}
      </Section>
    </div>
  );
}

function Section({ title, empty, count, children }: { title: string; empty: string; count: number; children: ReactNode }) {
  return (
    <Panel>
      <PanelHeader title={title} action={<span className="num text-sm text-mist-500">{count}</span>} />
      <ul className="divide-y divide-white/[0.05]">{count === 0 ? <li className="px-5 py-4 text-sm text-mist-500">{empty}</li> : children}</ul>
    </Panel>
  );
}

function Row({ main, meta, children }: { main: ReactNode; meta: ReactNode; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm">{main}</p>
        <p className="flex flex-wrap gap-x-2 text-xs text-mist-500">{meta}</p>
      </div>
      <div className="flex gap-2">{children}</div>
    </li>
  );
}
