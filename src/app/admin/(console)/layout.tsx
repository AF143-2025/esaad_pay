import type { ReactNode } from "react";
import { AdminShell } from "@/components/layout/admin-shell";
import { getI18n } from "@/lib/i18n/server";
import { requireAdminPage } from "@/modules/auth/guards";

export default async function AdminConsoleLayout({ children }: { children: ReactNode }) {
  const auth = await requireAdminPage();
  const { t } = await getI18n();
  const roleName = t.admin.roles[auth.admin.role.key] ?? auth.admin.role.name;
  return (
    <AdminShell admin={{ name: auth.admin.name, email: auth.admin.email, roleName }} permissions={auth.permissions}>
      {children}
    </AdminShell>
  );
}
