import type { Metadata } from "next";
import { PageIntro } from "@/components/public/page-intro";
import { Money } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/config";
import { formatMoney, type CurrencyCode, type FeeRule } from "@/lib/money";
import { getSetting } from "@/modules/settings/settings.service";

export const metadata: Metadata = { title: "Fees" };

export default async function FeesPage() {
  const { t, locale } = await getI18n();
  const [fees, limits] = await Promise.all([getSetting("fees"), getSetting("limits")]);

  const describe = (rule: FeeRule, currency: CurrencyCode) => {
    if (rule.fixedMinor === 0n && rule.bps === 0) return t.public.feeFree;
    const fixed = rule.fixedMinor > 0n ? formatMoney(rule.fixedMinor, currency, locale) : null;
    if (rule.bps === 0) return fixed;
    const percent = fmt(rule.maxMinor !== null ? t.public.feePercent : t.public.feePercentNoMax, {
      percent: (rule.bps / 100).toString(),
      min: formatMoney(rule.minMinor, currency, locale),
      max: rule.maxMinor !== null ? formatMoney(rule.maxMinor, currency, locale) : "",
    });
    return fixed ? `${fixed} + ${percent}` : percent;
  };
  const feeKeys = ["transfer", "withdrawal", "deposit", "cardVirtual", "cardPhysical", "cardReplacement"] as const;
  const limitKeys = ["minTransactionMinor", "perTransactionMaxMinor", "dailyOutgoingMaxMinor", "monthlyOutgoingMaxMinor", "maxBalanceMinor"] as const;

  return (
    <>
      <PageIntro title={t.public.feesTitle} lead={t.public.feesLead} />
      <div className="mx-auto max-w-4xl space-y-14 px-4 py-14 sm:px-6">
        <div className="overflow-x-auto rounded-2xl border border-white/[0.07]">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-ink-700 text-mist-400">
              <tr>
                <th className="px-5 py-3.5 text-start font-medium">{t.public.feeColumns.service}</th>
                <th className="px-5 py-3.5 text-start font-medium">{t.public.feeColumns.iqd}</th>
                <th className="px-5 py-3.5 text-start font-medium">{t.public.feeColumns.usd}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {feeKeys.map((key) => (
                <tr key={key}>
                  <th scope="row" className="px-5 py-4 text-start font-medium text-white">{t.public.feeRows[key]}</th>
                  <td className="num px-5 py-4 text-mist-200">{describe(fees[key].IQD, "IQD")}</td>
                  <td className="num px-5 py-4 text-mist-200">{describe(fees[key].USD, "USD")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <section>
          <h2 className="font-display text-2xl font-semibold text-white">{t.public.limitsTitle}</h2>
          <div className="mt-6 overflow-x-auto rounded-2xl border border-white/[0.07]">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-ink-700 text-mist-400">
                <tr>
                  <th className="px-5 py-3.5 text-start font-medium">{t.public.limitsColumns.limit}</th>
                  <th className="px-5 py-3.5 text-start font-medium">{t.public.limitsColumns.iqd}</th>
                  <th className="px-5 py-3.5 text-start font-medium">{t.public.limitsColumns.usd}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {limitKeys.map((key) => (
                  <tr key={key}>
                    <th scope="row" className="px-5 py-4 text-start font-medium text-white">{t.public.limitRows[key]}</th>
                    <td className="px-5 py-4 text-mist-200"><Money minor={limits.IQD[key]} currency="IQD" locale={locale} /></td>
                    <td className="px-5 py-4 text-mist-200"><Money minor={limits.USD[key]} currency="USD" locale={locale} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
