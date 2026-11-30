import { Check, ShieldCheck } from "lucide-react";
import { BankCardVisual } from "@/components/cards/bank-card";
import { PageIntro } from "@/components/public/page-intro";
import { ButtonLink } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";

/** Public marketing view of /cards (shown when no customer is signed in). */
export function PublicCards({ t }: { t: Dictionary }) {
  const labels = (form: "VIRTUAL" | "PHYSICAL", product: "DEBIT" | "PREPAID") => ({
    form: t.cardForms[form],
    product: t.productTypes[product],
    status: t.status.card.ACTIVE,
    validThru: t.cards.validThru,
    sandbox: t.cards.sandboxCard,
    frozen: t.cards.frozenOverlay,
  });
  return (
    <>
      <PageIntro title={t.public.cardsPageTitle} lead={t.public.cardsPageLead} />
      <div className="mx-auto max-w-6xl space-y-16 px-4 py-14 sm:px-6">
        <div className="grid items-center gap-10 md:grid-cols-2">
          <div className="grid gap-5 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
            <BankCardVisual network="VISA" form="VIRTUAL" productType="DEBIT" status="ACTIVE" last4="2468" nameOnCard="AHMED A HUSSEIN" isSandbox labels={labels("VIRTUAL", "DEBIT")} seed={9} />
            <BankCardVisual network="MASTERCARD" form="PHYSICAL" productType="PREPAID" status="ACTIVE" last4="1357" nameOnCard="SARA M JASIM" isSandbox labels={labels("PHYSICAL", "PREPAID")} seed={3} />
          </div>
          <div className="space-y-7">
            {t.public.cardTypes.map((c) => (
              <div key={c.title} className="border-t border-white/[0.08] pt-5">
                <h2 className="text-lg font-semibold text-white">{c.title}</h2>
                <p className="mt-1.5 leading-relaxed text-mist-300">{c.body}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="grid gap-10 md:grid-cols-2">
          <section>
            <h2 className="font-display text-2xl font-semibold text-white">{t.public.cardControlsTitle}</h2>
            <ul className="mt-5 space-y-3">
              {t.public.cardControls.map((c) => (
                <li key={c} className="flex items-center gap-3 text-mist-100">
                  <Check aria-hidden className="h-4 w-4 text-gold" />
                  {c}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="font-display text-2xl font-semibold text-white">{t.public.cardIssuanceTitle}</h2>
            <ol className="mt-5 space-y-4">
              {t.public.cardIssuanceSteps.map((s, i) => (
                <li key={s} className="flex gap-4">
                  <span className="num grid h-8 w-8 shrink-0 place-items-center rounded-full border border-gold/40 text-sm text-gold">{i + 1}</span>
                  <span className="pt-1 text-mist-100">{s}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className="flex flex-col items-start justify-between gap-5 rounded-3xl border border-white/[0.07] bg-ink-850 p-7 md:flex-row md:items-center">
          <p className="flex max-w-2xl items-start gap-3 text-mist-300">
            <ShieldCheck aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
            {t.public.cardSecurity}
          </p>
          <ButtonLink href="/register">{t.public.heroPrimary}</ButtonLink>
        </div>
        <p className="text-xs text-mist-500">{t.common.trademarks}</p>
      </div>
    </>
  );
}
