"use client";

import { FlaskConical } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";

/** Displays the one-time code ONLY when the API returned it (sandbox mode with SANDBOX_EXPOSE_OTP=true). */
export function SandboxCodeHint({ code }: { code?: string }) {
  const { t } = useI18n();
  if (!code) return null;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-gold/30 bg-gold/[0.07] px-3.5 py-3">
      <FlaskConical aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
      <div className="text-sm">
        <p className="font-medium text-gold-200">
          {fmt(t.auth.sandboxCode, { code: "" })}
          <span dir="ltr" className="num ms-1 tracking-[0.3em] text-white">
            {code}
          </span>
        </p>
        <p className="mt-0.5 text-xs text-mist-400">{t.auth.sandboxCodeHint}</p>
      </div>
    </div>
  );
}
