import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminAuthShell } from "@/components/layout/admin-auth-shell";
import { AdminLoginForm } from "@/components/forms/admin-auth-forms";
import { getI18n } from "@/lib/i18n/server";
import { getAdminSession } from "@/modules/auth/current";

export const metadata: Metadata = { title: "Admin sign-in" };

export default async function AdminLoginPage() {
  const { t } = await getI18n();
  const auth = await getAdminSession();
  if (auth?.session.stage === "ACTIVE") redirect("/admin");
  return (
    <AdminAuthShell title={t.admin.loginTitle} lead={t.admin.loginLead}>
      <AdminLoginForm />
    </AdminAuthShell>
  );
}
