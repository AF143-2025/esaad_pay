"use client";

import { useEffect } from "react";
import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { Button, buttonClasses } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";

/** Route-level error boundary. Shows no technical details; the digest helps support find the server log. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main id="main" className="flex min-h-[70dvh] items-center justify-center px-6 py-16">
      <div className="max-w-md text-center">
        <LogoMark size={48} tile className="mx-auto" />
        <h1 className="mt-6 font-display text-2xl font-semibold text-white">{t.common.errorTitle}</h1>
        <p className="mt-3 text-sm leading-relaxed text-mist-300">{t.common.errorBody}</p>
        {error.digest && (
          <p dir="ltr" className="num mt-3 text-xs text-mist-500">
            {error.digest}
          </p>
        )}
        <div className="mt-8 flex justify-center gap-3">
          <Button type="button" onClick={reset}>
            {t.common.retry}
          </Button>
          <Link href="/" className={buttonClasses("secondary", "md")}>
            {t.common.goHome}
          </Link>
        </div>
      </div>
    </main>
  );
}
