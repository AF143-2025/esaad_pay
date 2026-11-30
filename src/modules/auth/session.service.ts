import type { NextRequest, NextResponse } from "next/server";
import type { Prisma, SessionStage, SessionSubject } from "@prisma/client";
import { prisma, type Db } from "@/database/client";
import { getEnv } from "@/lib/env";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { AppError } from "@/lib/errors";
import type { PermissionKey, RoleKey } from "@/modules/admin/rbac";
import type { RequestContext } from "@/modules/audit/audit.service";

/**
 * Server-side sessions. The browser holds an opaque random token in an HttpOnly cookie;
 * the database stores only its SHA-256 hash. Sessions have an absolute expiry and an idle
 * timeout, can be listed and revoked per device, and are rotated on privilege changes.
 */
export const CUSTOMER_COOKIE_CANDIDATES = ["__Host-ep_session", "ep_session"] as const;
export const ADMIN_COOKIE_CANDIDATES = ["__Host-ep_admin", "ep_admin"] as const;

export function secureCookies(): boolean {
  return getEnv().APP_URL.startsWith("https://");
}
export function customerCookieName(): string {
  return secureCookies() ? CUSTOMER_COOKIE_CANDIDATES[0] : CUSTOMER_COOKIE_CANDIDATES[1];
}
export function adminCookieName(): string {
  return secureCookies() ? ADMIN_COOKIE_CANDIDATES[0] : ADMIN_COOKIE_CANDIDATES[1];
}

export function customerSessionTtlMs(): number {
  return getEnv().CUSTOMER_SESSION_TTL_HOURS * 3_600_000;
}
export function adminSessionTtlMs(): number {
  return getEnv().ADMIN_SESSION_TTL_HOURS * 3_600_000;
}
export const PENDING_STAGE_TTL_MS = 10 * 60_000;

export async function createSession(
  db: Db,
  input: {
    subject: SessionSubject;
    stage: SessionStage;
    userId?: string;
    adminUserId?: string;
    ttlMs: number;
    context?: RequestContext;
  },
) {
  const token = randomToken(32);
  const session = await db.session.create({
    data: {
      tokenHash: sha256Hex(token),
      subject: input.subject,
      stage: input.stage,
      userId: input.userId,
      adminUserId: input.adminUserId,
      ipAddress: input.context?.ip ?? null,
      userAgent: input.context?.userAgent?.slice(0, 300) ?? null,
      expiresAt: new Date(Date.now() + input.ttlMs),
    },
  });
  return { token, session };
}

export function setSessionCookie(res: NextResponse, subject: SessionSubject, token: string, expiresAt: Date): void {
  res.cookies.set(subject === "CUSTOMER" ? customerCookieName() : adminCookieName(), token, {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: subject === "CUSTOMER" ? "lax" : "strict",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse, subject: SessionSubject): void {
  res.cookies.set(subject === "CUSTOMER" ? customerCookieName() : adminCookieName(), "", {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: subject === "CUSTOMER" ? "lax" : "strict",
    path: "/",
    maxAge: 0,
  });
}

const customerInclude = { user: { include: { profile: true } } } satisfies Prisma.SessionInclude;
const adminInclude = {
  adminUser: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
} satisfies Prisma.SessionInclude;

export type CustomerSessionRecord = Prisma.SessionGetPayload<{ include: typeof customerInclude }>;
export type AdminSessionRecord = Prisma.SessionGetPayload<{ include: typeof adminInclude }>;

function isAlive(s: { revokedAt: Date | null; expiresAt: Date; lastSeenAt: Date }, idleMinutes: number): boolean {
  const now = Date.now();
  if (s.revokedAt) return false;
  if (s.expiresAt.getTime() <= now) return false;
  return now - s.lastSeenAt.getTime() <= idleMinutes * 60_000;
}

async function touch(id: string, lastSeenAt: Date): Promise<void> {
  if (Date.now() - lastSeenAt.getTime() < 60_000) return;
  await prisma.session.update({ where: { id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
}

export async function loadCustomerSession(token?: string | null): Promise<CustomerSessionRecord | null> {
  if (!token || token.length > 128) return null;
  const s = await prisma.session.findUnique({ where: { tokenHash: sha256Hex(token) }, include: customerInclude });
  if (!s || s.subject !== "CUSTOMER" || !s.user) return null;
  if (!isAlive(s, getEnv().CUSTOMER_IDLE_TIMEOUT_MINUTES)) return null;
  await touch(s.id, s.lastSeenAt);
  return s;
}

export async function loadAdminSession(token?: string | null): Promise<AdminSessionRecord | null> {
  if (!token || token.length > 128) return null;
  const s = await prisma.session.findUnique({ where: { tokenHash: sha256Hex(token) }, include: adminInclude });
  if (!s || s.subject !== "ADMIN" || !s.adminUser) return null;
  if (!isAlive(s, getEnv().ADMIN_IDLE_TIMEOUT_MINUTES)) return null;
  await touch(s.id, s.lastSeenAt);
  return s;
}

export interface CustomerAccessOptions {
  /** Allow sessions waiting for the login OTP (only for the OTP endpoints). */
  allowPendingOtp?: boolean;
  /** Require verified phone and e-mail (default true). */
  requireVerified?: boolean;
  /** Require approved KYC (financial operations). */
  requireKyc?: boolean;
}

export type CustomerAuth = {
  session: CustomerSessionRecord;
  user: NonNullable<CustomerSessionRecord["user"]>;
  profile: NonNullable<NonNullable<CustomerSessionRecord["user"]>["profile"]>;
};

export function assertCustomerAccess(s: CustomerSessionRecord | null, options: CustomerAccessOptions = {}): CustomerAuth {
  if (!s || !s.user) throw new AppError("UNAUTHENTICATED", "Please sign in to continue");
  if (s.stage !== "ACTIVE" && !(options.allowPendingOtp && s.stage === "PENDING_OTP")) {
    throw new AppError("UNAUTHENTICATED", "Sign-in verification is not complete");
  }
  const user = s.user;
  if (user.deletedAt || user.status === "CLOSED" || user.status === "SUSPENDED") {
    throw new AppError("ACCOUNT_SUSPENDED", "This account is not active. Please contact support.");
  }
  if (!user.profile) throw new AppError("INTERNAL_ERROR", "Customer profile missing");
  if (options.requireVerified !== false && (!user.phoneVerifiedAt || !user.emailVerifiedAt)) {
    throw new AppError("VERIFICATION_REQUIRED", "Please verify your phone number and e-mail first");
  }
  if (options.requireKyc && user.profile.kycStatus !== "APPROVED") {
    throw new AppError("KYC_REQUIRED", "Identity verification must be approved before using this feature");
  }
  return { session: s, user, profile: user.profile };
}

export async function requireCustomer(req: NextRequest, options: CustomerAccessOptions = {}): Promise<CustomerAuth> {
  return assertCustomerAccess(await loadCustomerSession(req.cookies.get(customerCookieName())?.value), options);
}

export type AdminAuth = {
  session: AdminSessionRecord;
  admin: NonNullable<AdminSessionRecord["adminUser"]>;
  roleKey: RoleKey;
  permissions: Set<PermissionKey>;
};

export function adminPermissionSet(s: AdminSessionRecord): Set<PermissionKey> {
  return new Set((s.adminUser?.role.permissions ?? []).map((rp) => rp.permission.key as PermissionKey));
}

export function assertAdminAccess(
  s: AdminSessionRecord | null,
  permission?: PermissionKey | PermissionKey[],
  options: { allowStages?: SessionStage[] } = {},
): AdminAuth {
  if (!s || !s.adminUser) throw new AppError("UNAUTHENTICATED", "Administrator sign-in required");
  const allowed = options.allowStages ?? ["ACTIVE"];
  if (!allowed.includes(s.stage)) throw new AppError("MFA_REQUIRED", "Multi-factor authentication is required");
  const admin = s.adminUser;
  if (admin.status !== "ACTIVE" || admin.deletedAt) throw new AppError("FORBIDDEN", "Administrator account is disabled");
  const permissions = adminPermissionSet(s);
  const required = permission ? (Array.isArray(permission) ? permission : [permission]) : [];
  for (const p of required) {
    if (!permissions.has(p)) throw new AppError("FORBIDDEN", "You do not have permission to perform this action", { permission: p });
  }
  return { session: s, admin, roleKey: admin.role.key as RoleKey, permissions };
}

export async function requireAdmin(
  req: NextRequest,
  permission?: PermissionKey | PermissionKey[],
  options: { allowStages?: SessionStage[] } = {},
): Promise<AdminAuth> {
  return assertAdminAccess(await loadAdminSession(req.cookies.get(adminCookieName())?.value), permission, options);
}

export async function revokeSession(db: Db, sessionId: string, reason: string): Promise<void> {
  await db.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
}

export async function revokeAllSessions(
  db: Db,
  filter: { userId?: string; adminUserId?: string; exceptSessionId?: string },
  reason: string,
): Promise<number> {
  const result = await db.session.updateMany({
    where: {
      revokedAt: null,
      ...(filter.userId ? { userId: filter.userId } : {}),
      ...(filter.adminUserId ? { adminUserId: filter.adminUserId } : {}),
      ...(filter.exceptSessionId ? { id: { not: filter.exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
  return result.count;
}
