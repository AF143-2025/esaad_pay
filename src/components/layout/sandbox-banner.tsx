import { FlaskConical } from "lucide-react";
import { isSandboxMode } from "@/lib/env";
import type { Locale } from "@/lib/i18n/config";

/** Persistent, unmissable sandbox indicator shown on every screen while PAYMENT_PROVIDER_MODE=sandbox. */
export function SandboxBanner({ locale, localized }: { locale: Locale; localized: string }) {
  if (!isSandboxMode()) return null;
  return (
    <div role="note" className="no-print relative z-40 border-b border-gold/30 bg-[repeating-linear-gradient(135deg,#1a1610_0px,#1a1610_10px,#151922_10px,#151922_20px)]">
      <p className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-0.5 px-4 py-1.5 text-center text-[0.75rem] font-semibold text-gold-200">
        <FlaskConical aria-hidden className="h-3.5 w-3.5" />
        {locale === "ar" && <span>{localized}</span>}
        <span dir="ltr" lang="en">
          SANDBOX MODE — NO REAL MONEY
        </span>
      </p>
    </div>
  );
}
