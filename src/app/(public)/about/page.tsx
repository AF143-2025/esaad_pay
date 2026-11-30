import type { Metadata } from "next";
import { PageIntro } from "@/components/public/page-intro";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "About" };

export default async function AboutPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageIntro title={t.public.aboutTitle} lead={t.public.aboutLead} />
      <div className="mx-auto grid max-w-6xl gap-x-12 gap-y-10 px-4 py-14 sm:px-6 md:grid-cols-2">
        {t.public.aboutSections.map((s) => (
          <section key={s.title} className="border-t border-white/[0.08] pt-5">
            <h2 className="font-display text-xl font-semibold text-white">{s.title}</h2>
            <p className="mt-3 leading-relaxed text-mist-300">{s.body}</p>
          </section>
        ))}
      </div>
    </>
  );
}
