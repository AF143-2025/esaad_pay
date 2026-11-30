import type { Metadata } from "next";
import { LegalDocument } from "@/components/public/page-intro";
import { getI18n } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Terms" };

export default async function TermsPage() {
  const { t } = await getI18n();
  return <LegalDocument title={t.public.termsTitle} draft={t.public.legalDraft} sections={t.public.terms} />;
}
