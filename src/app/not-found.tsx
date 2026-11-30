import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { WedgeField } from "@/components/brand/wedge-field";
import { buttonClasses } from "@/components/ui/button";
import { getI18n } from "@/lib/i18n/server";

export default async function NotFound() {
  const { t } = await getI18n();
  return (
    <main id="main" className="relative flex min-h-dvh items-center justify-center overflow-hidden px-6">
      <WedgeField width={900} height={700} seed={404} rowGap={24} opacity={0.08} className="absolute inset-0 h-full w-full" />
      <div className="relative max-w-md text-center">
        <LogoMark size={56} tile className="mx-auto" />
        <p dir="ltr" className="num mt-8 font-display text-6xl font-semibold text-gold">404</p>
        <h1 className="mt-4 font-display text-2xl font-semibold text-white">{t.common.notFoundTitle}</h1>
        <p className="mt-3 text-sm leading-relaxed text-mist-300">{t.common.notFoundBody}</p>
        <Link href="/" className={buttonClasses("primary", "md", "mt-8")}>
          {t.common.goHome}
        </Link>
      </div>
    </main>
  );
}
