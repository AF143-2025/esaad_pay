import "server-only";
import { redirect } from "next/navigation";
import { getAdminSession, getCustomerSession } from "./current";
import type { PermissionKey } from "@/modules/admin/rbac";

/** Page guard for the customer app. Every protected page calls this (layouts are not re-run on client navigation). */
export async function requireCustomerPage(options: { verified?: boolean } = {}) {
  const session = await getCustomerSession();
  if (!session?.user || session.stage !== "ACTIVE") redirect("/login");
  const user = session.user;
  if (user.deletedAt || user.status === "SUSPENDED" || user.status === "CLOSED") redirect("/login?suspended=1");
  if (options.verified !== false && (!user.phoneVerifiedAt || !user.emailVerifiedAt)) redirect("/verify");
  return { session, user, profile: user.profile! };
}

export async function requireAdminPage(permission?: PermissionKey | PermissionKey[]) {
  const auth = await getAdminSession();
  if (!auth) redirect("/admin/login");
  if (auth.session.stage !== "ACTIVE") redirect("/admin/mfa");
  if (auth.admin.status !== "ACTIVE" || auth.admin.deletedAt) redirect("/admin/login");
  if (permission) {
    const required = Array.isArray(permission) ? permission : [permission];
    const ok = Array.isArray(permission) ? required.some((p) => auth.permissions.has(p)) : auth.permissions.has(permission);
    if (!ok) redirect("/admin?forbidden=1");
  }
  return auth;
}
