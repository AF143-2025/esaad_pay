"use client";

import { useState } from "react";
import { WedgeField } from "@/components/brand/wedge-field";
import { Money } from "@/components/ui/display";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface WalletView {
  currency: CurrencyCode;
  availableMinor: string;
  onHoldMinor: string;
}

/** The "tablet": the customer's balance, the one place gold display type is used in the app. */
export function BalancePanel({ wallets, initial }: { wallets: WalletView[]; initial?: CurrencyCode }) {
  const { t, locale } = useI18n();
  const [currency, setCurrency] = useState<CurrencyCode>(initial ?? wallets[0]?.currency ?? "IQD");
  const wallet = wallets.find((w) => w.currency === currency) ?? wallets[0];
  if (!wallet) return null;
  return (
    <section aria-label={t.dashboard.totalBalance} className="relative overflow-hidden rounded-3xl border border-gold/20 bg-[#13110D] p-6 shadow-lift sm:p-7">
      <WedgeField width={720} height={64} seed={5} rowGap={12} opacity={0.18} className="pointer-events-none absolute inset-x-0 top-0 w-full" />
      <div className="relative mt-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-mist-300">{t.dashboard.totalBalance}</p>
          <p className="mt-2 font-display text-[2.6rem] font-semibold leading-none text-gold-100 sm:text-[3rem]">
            <Money minor={wallet.availableMinor} currency={wallet.currency} locale={locale} />
          </p>
          {BigInt(wallet.onHoldMinor) > 0n && (
            <p className="mt-3 text-sm text-mist-400">{fmt(t.dashboard.onHold, { amount: formatMoney(BigInt(wallet.onHoldMinor), wallet.currency, locale) })}</p>
          )}
        </div>
        <div role="radiogroup" aria-label={t.dashboard.switchCurrency} className="flex rounded-xl bg-black/40 p-1">
          {wallets.map((w) => (
            <button
              key={w.currency}
              type="button"
              role="radio"
              aria-checked={w.currency === currency}
              onClick={() => setCurrency(w.currency)}
              className={cn("rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors", w.currency === currency ? "bg-gold text-ink" : "text-mist-300 hover:text-white")}
            >
              {w.currency}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
