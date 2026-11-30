import type { AdminAuth } from "@/modules/auth/session.service";

/** Normalized administrator actor passed to services. */
export function actorOf(auth: AdminAuth) {
  return { id: auth.admin.id, email: auth.admin.email, permissions: auth.permissions };
}

export function pageParam(value: string | null): number {
  const n = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 10_000) : 1;
}
