import type { Metadata } from "next";
import { ArrowLeftRight, CreditCard, Headset, ShieldCheck, SlidersHorizontal, Wallet } from "lucide-react";
import { PageIntro } from "@/components/public/page-intro";
import { ButtonLink } from "@/components/ui/button";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Features" };
const ICONS = [Wallet, CreditCard, ArrowLeftRight, SlidersHorizontal, ShieldCheck, Headset];

export default async function FeaturesPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageIntro title={t.public.featuresPageTitle} lead={t.public.featuresPageLead} />
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-x-12 gap-y-10 md:grid-cols-2">
          {t.public.features.map((f, i) => {
            const Icon = ICONS[i] ?? Wallet;
            return (
              <section key={f.title} className="flex gap-4 border-t border-white/[0.08] pt-6">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-ink-600 text-gold">
                  <Icon aria-hidden className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-lg font-semibold text-white">{f.title}</h2>
                  <p className="mt-1.5 leading-relaxed text-mist-300">{f.body}</p>
                </div>
              </section>
            );
          })}
        </div>
        <div className="mt-16 rounded-3xl border border-white/[0.07] bg-ink-850 p-8">
          <h2 className="font-display text-2xl font-semibold text-white">{t.public.ledgerTitle}</h2>
          <p className="mt-3 max-w-3xl leading-relaxed text-mist-300">{t.public.ledgerBody}</p>
          <ButtonLink href="/register" className="mt-6">
            {t.public.heroPrimary}
          </ButtonLink>
        </div>
      </div>
    </>
  );
}
