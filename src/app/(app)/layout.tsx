import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { requireCustomerPage } from "@/modules/auth/guards";

export default async function CustomerAppLayout({ children }: { children: ReactNode }) {
  const { user } = await requireCustomerPage();
  return <AppShell userId={user.id}>{children}</AppShell>;
}
