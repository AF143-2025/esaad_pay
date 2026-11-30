import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Check } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { TransactionRow } from "@/components/app/transaction-row";
import { BankCardVisual } from "@/components/cards/bank-card";
import { CardControls } from "@/components/forms/card-forms";
import { DescriptionList, PageHeader, Panel, PanelHeader, StatusBadge } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { formatDate } from "@/lib/i18n/format";
import { isAppError } from "@/lib/errors";
import { minorToDecimalString, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requireCustomerPage } from "@/modules/auth/guards";
import { getCustomerCard } from "@/modules/cards/card.service";

export const metadata: Metadata = { title: "Card" };

const DELIVERY_STEPS = ["PREPARING", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

export default async function CardDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { t, locale } = await getI18n();
  const { user } = await requireCustomerPage();
  const { id } = await params;
  let card;
  try {
    card = await getCustomerCard(user.id, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const currency = card.currency as CurrencyCode;
  const limit = (v: bigint | null) => (v === null ? "" : minorToDecimalString(v, currency));
  const deliveryIndex = DELIVERY_STEPS.indexOf(card.deliveryStatus as (typeof DELIVERY_STEPS)[number]);

  return (
    <AppShell userId={user.id}>
      <div className="space-y-6">
        <PageHeader
          title={`${t.networks[card.network]} — ${t.cardForms[card.form]}`}
          back={{ href: "/cards", label: t.cards.title }}
          actions={<StatusBadge status={card.status} label={t.status.card[card.status]} />}
        />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
          <div className="space-y-6">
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
            <Panel>
              <DescriptionList
                items={[
                  { label: t.cards.network, value: t.networks[card.network] },
                  { label: t.cards.productType, value: t.productTypes[card.productType] },
                  { label: t.cards.currency, value: card.currency },
                  ...(card.request ? [{ label: t.cards.requestStatus, value: <StatusBadge status={card.request.status} label={t.status.cardRequest[card.request.status]} /> }] : []),
                  ...(card.request ? [{ label: t.common.reference, value: <span dir="ltr" className="num">{card.request.reference}</span> }] : []),
                  ...(card.issuedAt ? [{ label: t.status.cardRequest.ISSUED, value: formatDate(card.issuedAt, locale) }] : []),
                  ...(card.request?.failureReason || card.request?.reviewNote ? [{ label: t.common.reason, value: card.request.failureReason ?? card.request.reviewNote }] : []),
                ]}
              />
            </Panel>
          </div>

          <div className="space-y-6">
            <CardControls
              card={{
                id: card.id,
                status: card.status,
                form: card.form,
                currency,
                deliveryStatus: card.deliveryStatus,
                onlinePaymentsEnabled: card.onlinePaymentsEnabled,
                internationalPaymentsEnabled: card.internationalPaymentsEnabled,
                perTransactionLimit: limit(card.perTransactionLimitMinor),
                dailyLimit: limit(card.dailyLimitMinor),
                monthlyLimit: limit(card.monthlyLimitMinor),
                canReplace: ["ACTIVE", "FROZEN", "AWAITING_ACTIVATION"].includes(card.status) && !card.replacedBy,
                frozenByAdmin: !!card.blockedReason?.startsWith("ADMIN:"),
              }}
            />

            {card.form === "PHYSICAL" && card.deliveryStatus !== "NOT_APPLICABLE" && (
              <Panel>
                <PanelHeader title={t.cards.delivery} description={card.deliveryTrackingRef ? `${t.cards.tracking}: ${card.deliveryTrackingRef}` : undefined} />
                <ol className="grid grid-cols-4 gap-2 px-5 py-5">
                  {DELIVERY_STEPS.map((step, i) => {
                    const done = deliveryIndex >= i;
                    return (
                      <li key={step} className="flex flex-col items-center gap-2 text-center">
                        <span className={cn("grid h-8 w-8 place-items-center rounded-full border text-xs", done ? "border-gold bg-gold text-ink" : "border-white/15 text-mist-500")}>
                          {done ? <Check aria-hidden className="h-4 w-4" /> : <span className="num">{i + 1}</span>}
                        </span>
                        <span className={cn("text-[0.7rem] sm:text-xs", done ? "text-white" : "text-mist-500")}>{t.status.delivery[step]}</span>
                      </li>
                    );
                  })}
                </ol>
                {card.deliveryStatus === "RETURNED" && <p className="px-5 pb-4 text-sm text-negative">{t.status.delivery.RETURNED}</p>}
              </Panel>
            )}

            <Panel>
              <PanelHeader title={t.cards.activity} />
              {card.paymentTransactions.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-mist-400">{t.cards.noActivity}</p>
              ) : (
                <div className="divide-y divide-white/[0.05]">
                  {card.paymentTransactions.map((tx) => (
                    <TransactionRow key={tx.id} tx={tx} t={t} locale={locale} />
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
