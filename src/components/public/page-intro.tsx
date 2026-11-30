import type { ReactNode } from "react";

/** Shared intro block for content pages. */
export function PageIntro({ title, lead, children }: { title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <section className="border-b border-white/[0.06]">
      <div className="mx-auto max-w-6xl px-4 pb-12 pt-14 sm:px-6">
        <h1 className="max-w-3xl font-display text-[2.2rem] font-semibold leading-tight text-white sm:text-[2.8rem]">{title}</h1>
        {lead && <p className="mt-4 max-w-2xl text-[1.05rem] leading-relaxed text-mist-300">{lead}</p>}
        {children}
      </div>
    </section>
  );
}

export function LegalDocument({ title, draft, sections }: { title: string; draft: string; sections: Array<{ title: string; body: string }> }) {
  return (
    <>
      <PageIntro title={title} />
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <p role="note" className="rounded-2xl border border-caution/30 bg-caution-soft px-4 py-3 text-sm text-caution">
          {draft}
        </p>
        <div className="mt-10 space-y-9">
          {sections.map((s, i) => (
            <section key={s.title}>
              <h2 className="text-lg font-semibold text-white">
                <span className="num me-2 text-gold">{i + 1}.</span>
                {s.title}
              </h2>
              <p className="mt-2 leading-relaxed text-mist-300">{s.body}</p>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
