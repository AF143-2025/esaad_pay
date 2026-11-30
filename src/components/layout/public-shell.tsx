import Link from "next/link";
import type { ReactNode } from "react";
import { Menu } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/client/widgets";
import { SandboxBanner } from "./sandbox-banner";
import { getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/config";
import { getCustomerSession } from "@/modules/auth/current";

export async function PublicShell({ children }: { children: ReactNode }) {
  const { t, locale } = await getI18n();
  const session = await getCustomerSession();
  const signedIn = session?.stage === "ACTIVE";
  const links = [
    { href: "/features", label: t.nav.features },
    { href: "/cards", label: t.nav.cards },
    { href: "/fees", label: t.nav.fees },
    { href: "/about", label: t.nav.about },
    { href: "/faq", label: t.nav.faq },
    { href: "/contact", label: t.nav.contact },
  ];
  return (
    <div className="flex min-h-dvh flex-col">
      <SandboxBanner locale={locale} localized={t.common.sandboxBanner} />
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-ink/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="ESAAD PAY">
            <Logo />
          </Link>
          <nav aria-label={t.nav.primary} className="hidden items-center gap-1 lg:flex">
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="rounded-lg px-3 py-2 text-sm text-mist-300 hover:text-white">
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-1.5">
            <LanguageSwitcher className="hidden sm:inline-flex" />
            {signedIn ? (
              <ButtonLink href="/dashboard" size="sm">
                {t.nav.home}
              </ButtonLink>
            ) : (
              <>
                <ButtonLink href="/login" variant="ghost" size="sm" className="hidden sm:inline-flex">
                  {t.common.signIn}
                </ButtonLink>
                <ButtonLink href="/register" size="sm">
                  {t.common.openAccount}
                </ButtonLink>
              </>
            )}
            <details className="relative lg:hidden">
              <summary className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-lg text-mist-200 hover:bg-white/[0.05] [&::-webkit-details-marker]:hidden" aria-label={t.nav.menu}>
                <Menu aria-hidden className="h-5 w-5" />
              </summary>
              <div className="absolute end-0 top-11 w-56 rounded-2xl border border-white/10 bg-ink-700 p-2 shadow-lift">
                {links.map((l) => (
                  <Link key={l.href} href={l.href} className="block rounded-lg px-3 py-2.5 text-sm text-mist-200 hover:bg-white/[0.05]">
                    {l.label}
                  </Link>
                ))}
                {!signedIn && (
                  <Link href="/login" className="block rounded-lg px-3 py-2.5 text-sm text-mist-200 hover:bg-white/[0.05]">
                    {t.common.signIn}
                  </Link>
                )}
                <LanguageSwitcher className="w-full justify-start sm:hidden" />
              </div>
            </details>
          </div>
        </div>
      </header>

      <main id="main" className="flex-1">
        {children}
      </main>

      <footer className="border-t border-white/[0.06] bg-ink-850">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr]">
          <div className="space-y-4">
            <Logo />
            <p className="max-w-md text-sm leading-relaxed text-mist-400">{t.public.footerAbout}</p>
            <p className="max-w-md text-xs leading-relaxed text-mist-500">{t.common.trademarks}</p>
          </div>
          <div className="grid grid-cols-2 gap-6 text-sm">
            <ul className="space-y-2.5">
              {links.slice(0, 3).map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-mist-300 hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
            <ul className="space-y-2.5">
              {[...links.slice(3), { href: "/privacy", label: t.nav.privacy }, { href: "/terms", label: t.nav.terms }].map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-mist-300 hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="border-t border-white/[0.06] py-5 text-center text-xs text-mist-500">{fmt(t.public.footerRights, { year: new Date().getFullYear() })}</p>
      </footer>
    </div>
  );
}
