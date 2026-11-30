import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/forms/register-form";
import { getI18n } from "@/lib/i18n/server";
import { getCustomerSession } from "@/modules/auth/current";

export const metadata: Metadata = { title: "Open an account" };

export default async function RegisterPage() {
  const { t } = await getI18n();
  const session = await getCustomerSession();
  if (session?.stage === "ACTIVE") redirect("/dashboard");
  return (
    <div>
      <h1 className="font-display text-[2rem] font-semibold text-white">{t.auth.registerTitle}</h1>
      <p className="mt-2 text-mist-300">{t.auth.registerLead}</p>
      <div className="mt-8">
        <RegisterForm />
      </div>
      <p className="mt-8 text-sm text-mist-400">
        {t.auth.haveAccount}{" "}
        <Link href="/login" className="font-medium text-gold-200 hover:text-gold">
          {t.common.signIn}
        </Link>
      </p>
    </div>
  );
}
