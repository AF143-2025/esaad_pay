import type { Metadata } from "next";
import { VerifyContactForm } from "@/components/forms/verify-form";
import { getI18n } from "@/lib/i18n/server";
import { maskEmail, maskPhone } from "@/lib/phone";
import { requireCustomerPage } from "@/modules/auth/guards";

export const metadata: Metadata = { title: "Verify" };

export default async function VerifyPage() {
  const { t } = await getI18n();
  const { user } = await requireCustomerPage({ verified: false });
  return (
    <div>
      <h1 className="font-display text-[2rem] font-semibold text-white">{t.auth.verifyTitle}</h1>
      <p className="mt-2 text-mist-300">{t.auth.verifyLead}</p>
      <div className="mt-8">
        <VerifyContactForm
          phone={{ verified: !!user.phoneVerifiedAt, destination: maskPhone(user.phone) }}
          email={{ verified: !!user.emailVerifiedAt, destination: maskEmail(user.email) }}
        />
      </div>
    </div>
  );
}
