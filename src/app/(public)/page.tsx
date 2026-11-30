import { ArrowLeftRight, CreditCard, Headset, ShieldCheck, SlidersHorizontal, Wallet } from "lucide-react";
import { BankCardVisual } from "@/components/cards/bank-card";
import { WedgeField } from "@/components/brand/wedge-field";
import { ButtonLink } from "@/components/ui/button";
import { getI18n } from "@/lib/i18n/server";

const FEATURE_ICONS = [Wallet, CreditCard, ArrowLeftRight, SlidersHorizontal, ShieldCheck, Headset];

export default async function HomePage() {
  const { t, locale } = await getI18n();
  const cardLabels = (form: "VIRTUAL" | "PHYSICAL", product: "DEBIT" | "PREPAID") => ({
    form: t.cardForms[form],
    product: t.productTypes[product],
    status: t.status.card.ACTIVE,
    validThru: t.cards.validThru,
    sandbox: t.cards.sandboxCard,
    frozen: t.cards.frozenOverlay,
  });
  const ledgerRows = [
    { account: locale === "ar" ? "تسوية الشريك المرخّص" : "Licensed partner settlement", debit: "250,000", credit: "" },
    { account: locale === "ar" ? "محفظة العميل" : "Customer wallet", debit: "", credit: "250,000" },
  ];

  return (
    <>
      {/* Hero: the product itself — the card — with the promise in Kufic display type. */}
      <section className="relative overflow-hidden">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-14 sm:px-6 md:grid-cols-[1.1fr_1fr] md:pb-24 md:pt-20">
          <div>
            <h1 className="font-display text-[2.4rem] font-semibold leading-[1.15] text-white sm:text-[3.2rem]">{t.public.heroTitle}</h1>
            <p className="mt-5 max-w-xl text-[1.05rem] leading-relaxed text-mist-300">{t.public.heroBody}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/register" size="lg">
                {t.public.heroPrimary}
              </ButtonLink>
              <ButtonLink href="/cards" size="lg" variant="secondary">
                {t.public.heroSecondary}
              </ButtonLink>
            </div>
            <p className="mt-8 max-w-xl border-s-2 border-gold/50 ps-4 text-sm leading-relaxed text-mist-400">{t.public.statusNotice}</p>
          </div>

          <div className="relative mx-auto w-full max-w-[440px] py-6" aria-hidden>
            <div className="absolute inset-x-10 bottom-0 h-24 rounded-full bg-gold/20 blur-3xl" />
            <div className="relative translate-x-6 rotate-[7deg] opacity-80 rtl:-translate-x-6">
              <BankCardVisual network="MASTERCARD" form="PHYSICAL" productType="PREPAID" status="ACTIVE" last4="1357" nameOnCard="SARA M JASIM" isSandbox labels={cardLabels("PHYSICAL", "PREPAID")} seed={3} />
            </div>
            <div className="relative -mt-[48%] -rotate-[4deg]">
              <div className="relative overflow-hidden rounded-[18px]">
                <BankCardVisual network="VISA" form="VIRTUAL" productType="DEBIT" status="ACTIVE" last4="2468" nameOnCard="AHMED A HUSSEIN" isSandbox labels={cardLabels("VIRTUAL", "DEBIT")} seed={9} />
                <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 animate-[sheen_2.8s_ease-out_0.6s_1_both] bg-gradient-to-r from-transparent via-white/15 to-transparent" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Ledger: the signature idea, rendered as a clay tablet. */}
      <section className="border-y border-white/[0.06] bg-ink-850">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-20 sm:px-6 md:grid-cols-2">
          <div>
            <h2 className="font-display text-[1.9rem] font-semibold leading-tight text-white sm:text-[2.3rem]">{t.public.ledgerTitle}</h2>
            <p className="mt-5 max-w-lg leading-relaxed text-mist-300">{t.public.ledgerBody}</p>
            <ul className="mt-7 space-y-3">
              {t.public.ledgerPoints.map((point) => (
                <li key={point} className="flex items-start gap-3 text-[0.95rem] text-mist-100">
                  <svg width="18" height="10" viewBox="0 0 18 10" aria-hidden className="mt-2 shrink-0">
                    <path d="M0 0 L6 4 L18 4.6 L18 5.4 L6 6 L0 10 Z" fill="#D6B15E" />
                  </svg>
                  {point}
                </li>
              ))}
            </ul>
          </div>
          <figure className="relative overflow-hidden rounded-3xl border border-gold/20 bg-[#16130E] p-6 shadow-lift sm:p-8">
            <WedgeField width={560} height={140} seed={21} rowGap={14} opacity={0.22} className="absolute inset-x-0 top-0 w-full" />
            <div className="relative mt-24 rounded-2xl border border-white/[0.07] bg-ink/80 p-4 backdrop-blur-sm">
              <div className="flex items-center justify-between text-xs text-mist-400">
                <span>{locale === "ar" ? "قيد إيداع" : "Deposit posting"}</span>
                <span dir="ltr" className="num">LT-7Q4M2KX9PA</span>
              </div>
              <table className="mt-3 w-full text-sm">
                <thead>
                  <tr className="text-mist-500">
                    <th className="pb-2 text-start font-normal">{t.admin.ledger.account}</th>
                    <th className="pb-2 text-end font-normal">{t.admin.ledger.debits}</th>
                    <th className="pb-2 text-end font-normal">{t.admin.ledger.credits}</th>
                  </tr>
                </thead>
                <tbody className="num">
                  {ledgerRows.map((r) => (
                    <tr key={r.account} className="border-t border-white/[0.06]">
                      <td className="py-2.5 text-mist-100">{r.account}</td>
                      <td className="py-2.5 text-end text-white" dir="ltr">{r.debit}</td>
                      <td className="py-2.5 text-end text-white" dir="ltr">{r.credit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <figcaption className="relative mt-4 text-xs text-mist-500">{t.public.ledgerPoints[0]}</figcaption>
          </figure>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="font-display text-[1.9rem] font-semibold text-white">{t.public.featuresTitle}</h2>
        <div className="mt-10 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {t.public.features.map((f, i) => {
            const Icon = FEATURE_ICONS[i] ?? Wallet;
            return (
              <div key={f.title} className="border-t border-white/[0.08] pt-5">
                <Icon aria-hidden className="h-5 w-5 text-gold" />
                <h3 className="mt-3 text-[1.05rem] font-semibold text-white">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-mist-400">{f.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="border-t border-white/[0.06] bg-ink-850">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="font-display text-[1.9rem] font-semibold text-white">{t.public.stepsTitle}</h2>
          <ol className="mt-10 grid gap-6 md:grid-cols-4">
            {t.public.steps.map((s, i) => (
              <li key={s.title} className="relative">
                <span className="num font-display text-[2.6rem] font-semibold leading-none text-gold/80">{i + 1}</span>
                <h3 className="mt-3 font-semibold text-white">{s.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-mist-400">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-gold/25 bg-ink-700 p-8 md:flex-row md:items-center md:p-10">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl font-semibold text-white">{t.public.ctaTitle}</h2>
            <p className="mt-2 text-mist-300">{t.public.ctaBody}</p>
          </div>
          <ButtonLink href="/register" size="lg">
            {t.public.heroPrimary}
          </ButtonLink>
        </div>
      </section>
    </>
  );
}
