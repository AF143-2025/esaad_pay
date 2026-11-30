import type { Metadata } from "next";
import { ChevronDown } from "lucide-react";
import { PageIntro } from "@/components/public/page-intro";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "FAQ" };

export default async function FaqPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageIntro title={t.public.faqTitle} />
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
          {t.public.faq.map((item) => (
            <details key={item.q} className="group py-1">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[1.02rem] font-medium text-white [&::-webkit-details-marker]:hidden">
                {item.q}
                <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-gold transition-transform group-open:rotate-180" />
              </summary>
              <p className="pb-5 leading-relaxed text-mist-300">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </>
  );
}
