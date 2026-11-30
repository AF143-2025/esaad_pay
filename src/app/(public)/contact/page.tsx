import type { Metadata } from "next";
import { PageIntro } from "@/components/public/page-intro";
import { Panel } from "@/components/ui/display";
import { ApiForm } from "@/components/client/api-form";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Contact" };

export default async function ContactPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageIntro title={t.public.contactTitle} lead={t.public.contactLead} />
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Panel className="p-6">
          <ApiForm
            endpoint="/api/v1/contact"
            submitLabel={t.public.contactSend}
            successMessage={t.public.contactSent}
            columns={2}
            fields={[
              { name: "name", label: t.public.contactName, required: true },
              { name: "email", label: t.public.contactEmail, type: "email", required: true, dir: "ltr" },
              { name: "phone", label: t.public.contactPhone, inputMode: "tel", dir: "ltr", placeholder: "07XX XXX XXXX" },
              { name: "subject", label: t.public.contactSubject, required: true },
              { name: "message", label: t.public.contactMessage, type: "textarea", required: true, wide: true },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
