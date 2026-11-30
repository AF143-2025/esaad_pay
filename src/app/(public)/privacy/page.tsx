import type { Metadata } from "next";
import { LegalDocument } from "@/components/public/page-intro";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Privacy" };

export default async function PrivacyPage() {
  const { t } = await getI18n();
  return <LegalDocument title={t.public.privacyTitle} draft={t.public.legalDraft} sections={t.public.privacy} />;
}
