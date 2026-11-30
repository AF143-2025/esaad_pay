import Link from "next/link";
import type { ReactNode } from "react";
import { Bell, CreditCard, Headset, Home, ListOrdered, UserRound, Wallet } from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { LanguageSwitcher, NavLink, SignOutButton } from "@/components/client/widgets";
import { SandboxBanner } from "./sandbox-banner";
import { getI18n } from "@/lib/i18n/server";
import { countUnread } from "@/modules/notifications/notification.service";

/** Customer application frame: sidebar on desktop, top bar + bottom tab bar on mobile. */
export async function AppShell({ userId, children }: { userId: string; children: ReactNode }) {
  const { t, locale } = await getI18n();
  const unread = await countUnread(userId);
  const primary = [
    { href: "/dashboard", label: t.nav.home, icon: Home },
    { href: "/wallet", label: t.nav.wallet, icon: Wallet },
    { href: "/cards", label: t.nav.cards, icon: CreditCard },
    { href: "/transactions", label: t.nav.transactions, icon: ListOrdered },
    { href: "/profile", label: t.nav.profile, icon: UserRound },
  ];
  const secondary = [
    { href: "/notifications", label: t.nav.notifications, icon: Bell },
    { href: "/support", label: t.nav.support, icon: Headset },
  ];
  const sideLink = "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[0.95rem] text-mist-300 transition-colors hover:bg-white/[0.04] hover:text-white";
  const sideActive = "bg-ink-600 text-white [&_svg]:text-gold";

  return (
    <div className="flex min-h-dvh flex-col">
      <SandboxBanner locale={locale} localized={t.common.sandboxBanner} />
      <div className="flex flex-1">
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-e border-white/[0.06] bg-ink-850 px-4 py-6 md:flex">
          <Link href="/dashboard" className="px-2" aria-label="ESAAD PAY">
            <Logo />
          </Link>
          <nav aria-label={t.nav.primary} className="mt-8 flex flex-1 flex-col gap-1">
            {[...primary, ...secondary].map((item) => (
              <NavLink key={item.href} href={item.href} className={sideLink} activeClassName={sideActive}>
                <item.icon aria-hidden className="h-[18px] w-[18px]" />
                <span className="flex-1">{item.label}</span>
                {item.href === "/notifications" && unread > 0 && (
                  <span className="num rounded-full bg-gold px-1.5 text-[0.7rem] font-semibold text-ink">{unread}</span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="space-y-1 border-t border-white/[0.06] pt-4">
            <LanguageSwitcher className="w-full justify-start" />
            <SignOutButton className="w-full" />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/[0.06] bg-ink/90 px-4 backdrop-blur md:hidden">
            <Link href="/dashboard" aria-label="ESAAD PAY" className="flex items-center gap-2">
              <LogoMark size={28} />
              <span className="font-display text-[0.95rem] font-semibold tracking-[0.08em] text-white">ESAAD PAY</span>
            </Link>
            <div className="flex items-center gap-1">
              <LanguageSwitcher />
              <Link href="/support" aria-label={t.nav.support} className="grid h-9 w-9 place-items-center rounded-lg text-mist-200 hover:bg-white/[0.05]">
                <Headset aria-hidden className="h-5 w-5" />
              </Link>
              <Link href="/notifications" aria-label={t.nav.notifications} className="relative grid h-9 w-9 place-items-center rounded-lg text-mist-200 hover:bg-white/[0.05]">
                <Bell aria-hidden className="h-5 w-5" />
                {unread > 0 && <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-gold" />}
              </Link>
            </div>
          </header>

          <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-6 sm:px-6 md:pb-12 md:pt-10">
            {children}
          </main>
        </div>
      </div>

      <nav aria-label={t.nav.primary} className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.08] bg-ink-850/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {primary.map((item) => (
            <li key={item.href}>
              <NavLink
                href={item.href}
                className="flex flex-col items-center gap-1 py-2.5 text-[0.7rem] text-mist-400"
                activeClassName="text-gold-200 [&_svg]:text-gold"
              >
                <item.icon aria-hidden className="h-5 w-5" />
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
