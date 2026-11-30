import type { ReactNode } from "react";
import {
  BookOpenCheck,
  CreditCard,
  FileBarChart,
  FlaskConical,
  Gauge,
  Headset,
  IdCard,
  Landmark,
  ListOrdered,
  Menu,
  ScrollText,
  Settings,
  ShieldAlert,
  Stamp,
  Users,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitcher, NavLink, SignOutButton } from "@/components/client/widgets";
import { SandboxBanner } from "./sandbox-banner";
import { getI18n } from "@/lib/i18n/server";
import { isSandboxMode } from "@/lib/env";
import type { PermissionKey } from "@/modules/admin/rbac";

export async function AdminShell({
  admin,
  permissions,
  children,
}: {
  admin: { name: string; email: string; roleName: string };
  permissions: Set<PermissionKey>;
  children: ReactNode;
}) {
  const { t, locale } = await getI18n();
  const n = t.admin.nav;
  const items: Array<{ href: string; label: string; icon: typeof Gauge; permission: PermissionKey | PermissionKey[]; exact?: boolean }> = [
    { href: "/admin", label: n.dashboard, icon: Gauge, permission: "dashboard.view", exact: true },
    { href: "/admin/customers", label: n.customers, icon: Users, permission: "customers.read" },
    { href: "/admin/kyc", label: n.kyc, icon: IdCard, permission: "kyc.read" },
    { href: "/admin/cards", label: n.cards, icon: CreditCard, permission: "cards.read" },
    { href: "/admin/transactions", label: n.transactions, icon: ListOrdered, permission: "transactions.read" },
    { href: "/admin/ledger", label: n.ledger, icon: Landmark, permission: "ledger.read" },
    { href: "/admin/approvals", label: n.approvals, icon: Stamp, permission: ["adjustments.create", "adjustments.approve", "refunds.create", "refunds.approve", "settings.propose", "settings.approve", "rates.propose", "rates.approve", "audit.read"] },
    { href: "/admin/compliance", label: n.compliance, icon: ShieldAlert, permission: "compliance.read" },
    { href: "/admin/reports", label: n.reports, icon: FileBarChart, permission: "reports.read" },
    { href: "/admin/support", label: n.support, icon: Headset, permission: "support.read" },
    { href: "/admin/settings", label: n.settings, icon: Settings, permission: "settings.read" },
    ...(isSandboxMode() ? [{ href: "/admin/sandbox", label: n.sandbox, icon: FlaskConical, permission: "sandbox.simulate" as PermissionKey }] : []),
    { href: "/admin/audit-logs", label: n.audit, icon: ScrollText, permission: "audit.read" },
  ];
  const visible = items.filter((i) => (Array.isArray(i.permission) ? i.permission.some((p) => permissions.has(p)) : permissions.has(i.permission)));
  const linkClass = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-mist-300 hover:bg-white/[0.04] hover:text-white";
  const activeClass = "bg-ink-600 text-white [&_svg]:text-gold";

  const nav = (
    <nav aria-label={t.admin.portal} className="flex flex-col gap-0.5">
      {visible.map((item) => (
        <NavLink key={item.href} href={item.href} exact={item.exact} className={linkClass} activeClassName={activeClass}>
          <item.icon aria-hidden className="h-4 w-4" />
          {item.label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <SandboxBanner locale={locale} localized={t.common.sandboxBanner} />
      <div className="flex flex-1">
        <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col overflow-y-auto border-e border-white/[0.06] bg-ink-850 px-3 py-5 lg:flex">
          <div className="px-2">
            <Logo size={26} />
            <p className="mt-1 flex items-center gap-1.5 text-xs text-mist-500">
              <BookOpenCheck aria-hidden className="h-3.5 w-3.5" />
              {t.admin.portal}
            </p>
          </div>
          <div className="mt-6 flex-1">{nav}</div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-white/[0.06] bg-ink/90 px-4 backdrop-blur sm:px-6">
            <details className="relative lg:hidden">
              <summary className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-lg text-mist-200 hover:bg-white/[0.05] [&::-webkit-details-marker]:hidden" aria-label={t.nav.menu}>
                <Menu aria-hidden className="h-5 w-5" />
              </summary>
              <div className="absolute start-0 top-11 z-40 max-h-[75vh] w-64 overflow-y-auto rounded-2xl border border-white/10 bg-ink-700 p-2 shadow-lift">{nav}</div>
            </details>
            <div className="min-w-0 text-sm">
              <p className="truncate font-medium text-white">{admin.name}</p>
              <p className="truncate text-xs text-mist-500">{admin.roleName}</p>
            </div>
            <div className="flex items-center gap-1">
              <LanguageSwitcher />
              <SignOutButton endpoint="/api/v1/admin/auth/logout" compact />
            </div>
          </header>
          <main id="main" className="w-full flex-1 px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
