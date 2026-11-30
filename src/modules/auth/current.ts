import "server-only";
import { cookies } from "next/headers";
import { adminCookieName, adminPermissionSet, customerCookieName, loadAdminSession, loadCustomerSession } from "./session.service";

/** Server Component helpers. API routes use requireCustomer / requireAdmin instead. */
export async function getCustomerSession() {
  const store = await cookies();
  return loadCustomerSession(store.get(customerCookieName())?.value);
}

export async function getAdminSession() {
  const store = await cookies();
  const session = await loadAdminSession(store.get(adminCookieName())?.value);
  if (!session) return null;
  return { session, admin: session.adminUser!, permissions: adminPermissionSet(session) };
}
