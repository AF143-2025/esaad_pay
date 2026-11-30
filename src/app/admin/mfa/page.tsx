import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminAuthShell } from "@/components/layout/admin-auth-shell";
import { AdminMfaForm } from "@/components/forms/admin-auth-forms";
import { getI18n } from "@/lib/i18n/server";
import { getAdminSession } from "@/modules/auth/current";

export const metadata: Metadata = { title: "Two-factor authentication" };

export default async function AdminMfaPage() {
  const { t } = await getI18n();
  const auth = await getAdminSession();
  if (!auth) redirect("/admin/login");
  if (auth.session.stage === "ACTIVE") redirect("/admin");
  const enroll = auth.session.stage === "PENDING_MFA_ENROLLMENT";
  return (
    <AdminAuthShell title={enroll ? t.admin.mfaEnrollTitle : t.admin.mfaTitle} lead={enroll ? t.admin.mfaEnrollLead : t.admin.mfaLead}>
      <AdminMfaForm enroll={enroll} />
    </AdminAuthShell>
  );
}
