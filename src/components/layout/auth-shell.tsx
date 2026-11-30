import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { WedgeField } from "@/components/brand/wedge-field";
import { LanguageSwitcher } from "@/components/client/widgets";
import { SandboxBanner } from "./sandbox-banner";
import { getI18n } from "@/lib/i18n/server";

/** Sign-in / registration layout: a quiet form column and a "clay tablet" brand column on wide screens. */
export async function AuthShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const { t, locale } = await getI18n();
  return (
    <div className="flex min-h-dvh flex-col">
      <SandboxBanner locale={locale} localized={t.common.sandboxBanner} />
      <div className="grid flex-1 lg:grid-cols-[1fr_0.85fr]">
        <div className="flex flex-col px-4 py-6 sm:px-8">
          <div className="flex items-center justify-between">
            <Link href="/" aria-label="ESAAD PAY">
              <Logo />
            </Link>
            <LanguageSwitcher />
          </div>
          <main id="main" className={`mx-auto flex w-full flex-1 flex-col justify-center py-10 ${wide ? "max-w-2xl" : "max-w-md"}`}>
            {children}
          </main>
        </div>
        <aside className="relative hidden overflow-hidden border-s border-white/[0.06] bg-ink-850 lg:block">
          <WedgeField width={900} height={1200} seed={11} rowGap={22} opacity={0.11} className="absolute inset-0 h-full w-full" />
          <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_50%_45%,rgba(9,11,16,0)_0%,#090B10_100%)]" />
          <div className="relative flex h-full flex-col justify-end p-12">
            <p className="max-w-sm font-display text-3xl font-semibold leading-snug text-white">{t.public.ledgerTitle}</p>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-mist-300">{t.public.ledgerBody}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
