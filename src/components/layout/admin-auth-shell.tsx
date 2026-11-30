import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitcher } from "@/components/client/widgets";
import { SandboxBanner } from "./sandbox-banner";
import { getI18n } from "@/lib/i18n/server";

export async function AdminAuthShell({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const { t, locale } = await getI18n();
  return (
    <div className="flex min-h-dvh flex-col">
      <SandboxBanner locale={locale} localized={t.common.sandboxBanner} />
      <div className="flex items-center justify-between px-4 py-4 sm:px-8">
        <Logo />
        <LanguageSwitcher />
      </div>
      <main id="main" className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 pb-16">
        <p className="mb-4 inline-flex items-center gap-2 text-sm text-mist-400">
          <ShieldCheck aria-hidden className="h-4 w-4 text-gold" />
          {t.admin.portal}
        </p>
        <h1 className="font-display text-[1.8rem] font-semibold text-white">{title}</h1>
        <p className="mb-8 mt-2 text-sm leading-relaxed text-mist-300">{lead}</p>
        {children}
      </main>
    </div>
  );
}
