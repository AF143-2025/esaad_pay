import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms/login-form";
import { Notice } from "@/components/ui/display";
import { getI18n } from "@/lib/i18n/server";
import { getCustomerSession } from "@/modules/auth/current";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t } = await getI18n();
  const params = await searchParams;
  const session = await getCustomerSession();
  if (session?.stage === "ACTIVE" && session.user && session.user.status !== "SUSPENDED") redirect("/dashboard");
  const next = typeof params.next === "string" ? params.next : undefined;
  return (
    <div>
      <h1 className="font-display text-[2rem] font-semibold text-white">{t.auth.loginTitle}</h1>
      <p className="mt-2 text-mist-300">{t.auth.loginLead}</p>
      {params.suspended && (
        <Notice tone="negative" className="mt-6">
          {t.errors.ACCOUNT_SUSPENDED}
        </Notice>
      )}
      <div className="mt-8">
        <LoginForm next={next} />
      </div>
      <p className="mt-8 text-sm text-mist-400">
        {t.auth.noAccount}{" "}
        <Link href="/register" className="font-medium text-gold-200 hover:text-gold">
          {t.common.openAccount}
        </Link>
      </p>
    </div>
  );
}
