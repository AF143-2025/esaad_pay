import { prisma, withTransaction } from "@/database/client";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { sha256Hex } from "@/lib/crypto";
import { generateCustomerNumber } from "@/lib/ids";
import { normalizeIraqiPhone } from "@/lib/phone";
import { LEGAL_VERSIONS } from "@/lib/constants";
import { dummyPasswordCheck, hashPassword, passwordPolicyIssues, verifyPassword } from "@/lib/security/password";
import type { RegisterInput } from "@/lib/validation";
import { enforceRateLimit } from "@/services/rate-limit";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";
import { notifyUser } from "@/modules/notifications/notification.service";
import { createCustomerWallets } from "@/modules/wallet/wallet.service";
import { issueOtp, verifyOtp } from "./otp.service";
import {
  createSession,
  customerSessionTtlMs,
  PENDING_STAGE_TTL_MS,
  revokeAllSessions,
  revokeSession,
} from "./session.service";

const LOCK_THRESHOLD = 5;
const LOCK_MINUTES = 15;

export async function registerCustomer(input: RegisterInput, ctx: RequestContext) {
  await enforceRateLimit(`register:ip:${ctx.ip ?? "unknown"}`, 10, 3600, "Too many registrations from this network. Try again later.");

  const [emailTaken, phoneTaken] = await Promise.all([
    prisma.user.findUnique({ where: { email: input.email }, select: { id: true } }),
    prisma.user.findUnique({ where: { phone: input.phone }, select: { id: true } }),
  ]);
  if (emailTaken || phoneTaken) {
    throw new AppError("CONFLICT", "An account with these details already exists", {
      fieldErrors: {
        ...(emailTaken ? { email: ["already_registered"] } : {}),
        ...(phoneTaken ? { phone: ["already_registered"] } : {}),
      },
    });
  }
  const issues = passwordPolicyIssues(input.password, { email: input.email, phone: input.phone });
  if (issues.length) throw new AppError("VALIDATION_ERROR", "Password does not meet the policy", { fieldErrors: { password: issues } });

  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  const result = await withTransaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: input.email,
        phone: input.phone,
        passwordHash,
        preferredLocale: input.locale ?? "ar",
        termsAcceptedAt: now,
        termsVersion: LEGAL_VERSIONS.terms,
        privacyAcceptedAt: now,
        privacyVersion: LEGAL_VERSIONS.privacy,
        profile: {
          create: {
            customerNumber: generateCustomerNumber(),
            fullName: input.fullName,
            nameAr: input.nameAr,
            nameEn: input.nameEn,
          },
        },
      },
    });
    await createCustomerWallets(tx, user.id);
    const session = await createSession(tx, { subject: "CUSTOMER", stage: "ACTIVE", userId: user.id, ttlMs: customerSessionTtlMs(), context: ctx });
    await notifyUser(tx, { userId: user.id, template: "welcome" });
    await recordAudit(tx, { actorType: "CUSTOMER", actorId: user.id, action: "customer.registered", entityType: "User", entityId: user.id, context: ctx });
    return { user, ...session };
  });

  const phoneOtp = await issueOtp({ userId: result.user.id, purpose: "PHONE_VERIFICATION", ip: ctx.ip });
  const emailOtp = await issueOtp({ userId: result.user.id, purpose: "EMAIL_VERIFICATION", ip: ctx.ip });
  return { user: result.user, token: result.token, session: result.session, otp: { phone: phoneOtp, email: emailOtp } };
}

export async function verifyContact(userId: string, purpose: "PHONE_VERIFICATION" | "EMAIL_VERIFICATION", code: string, ctx: RequestContext) {
  await verifyOtp({ userId, purpose, code });
  const now = new Date();
  const user = await withTransaction(async (tx) => {
    let u = await tx.user.update({
      where: { id: userId },
      data: purpose === "PHONE_VERIFICATION" ? { phoneVerifiedAt: now } : { emailVerifiedAt: now },
    });
    if (u.phoneVerifiedAt && u.emailVerifiedAt && u.status === "PENDING_VERIFICATION") {
      u = await tx.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
      await notifyUser(tx, { userId, template: "account.verified" });
    }
    await recordAudit(tx, {
      actorType: "CUSTOMER",
      actorId: userId,
      action: purpose === "PHONE_VERIFICATION" ? "customer.phone_verified" : "customer.email_verified",
      entityType: "User",
      entityId: userId,
      context: ctx,
    });
    return u;
  });
  return { phoneVerified: !!user.phoneVerifiedAt, emailVerified: !!user.emailVerifiedAt, status: user.status };
}

export async function loginCustomer(input: { identifier: string; password: string }, ctx: RequestContext) {
  const identifier = input.identifier.trim().toLowerCase();
  await enforceRateLimit(`login:ip:${ctx.ip ?? "unknown"}`, 30, 900, "Too many sign-in attempts. Try again later.");
  await enforceRateLimit(`login:id:${sha256Hex(identifier)}`, 10, 900, "Too many sign-in attempts. Try again later.");

  let where: { email: string } | { phone: string } | null = null;
  if (identifier.includes("@")) where = { email: identifier };
  else {
    const phone = normalizeIraqiPhone(identifier);
    if (phone) where = { phone };
  }
  const user = where ? await prisma.user.findUnique({ where }) : null;
  if (!user || user.deletedAt) {
    await dummyPasswordCheck(input.password);
    throw new AppError("INVALID_CREDENTIALS", "Incorrect e-mail/phone or password");
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw new AppError("ACCOUNT_LOCKED", "Account temporarily locked after failed attempts", {
      retryAfterSec: Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000),
    });
  }
  const ok = await verifyPassword(user.passwordHash, input.password);
  if (!ok) {
    const failed = user.failedLoginCount + 1;
    const lock = failed >= LOCK_THRESHOLD;
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null },
    });
    await recordAudit(prisma, {
      actorType: "CUSTOMER",
      actorId: user.id,
      action: lock ? "customer.locked" : "customer.login_failed",
      entityType: "User",
      entityId: user.id,
      context: ctx,
    });
    if (lock) throw new AppError("ACCOUNT_LOCKED", "Account temporarily locked after failed attempts", { retryAfterSec: LOCK_MINUTES * 60 });
    throw new AppError("INVALID_CREDENTIALS", "Incorrect e-mail/phone or password");
  }
  if (user.status === "SUSPENDED" || user.status === "CLOSED") {
    throw new AppError("ACCOUNT_SUSPENDED", "This account is not active. Please contact support.");
  }

  const needsOtp = getEnv().CUSTOMER_LOGIN_OTP && !!user.phoneVerifiedAt;
  const created = await withTransaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, ...(needsOtp ? {} : { lastLoginAt: new Date() }) },
    });
    const s = await createSession(tx, {
      subject: "CUSTOMER",
      stage: needsOtp ? "PENDING_OTP" : "ACTIVE",
      userId: user.id,
      ttlMs: needsOtp ? PENDING_STAGE_TTL_MS : customerSessionTtlMs(),
      context: ctx,
    });
    if (!needsOtp) {
      await notifyUser(tx, { userId: user.id, template: "security.login" });
      await recordAudit(tx, { actorType: "CUSTOMER", actorId: user.id, action: "customer.login", entityType: "User", entityId: user.id, context: ctx });
    }
    return s;
  });
  const otp = needsOtp ? await issueOtp({ userId: user.id, purpose: "LOGIN", sessionId: created.session.id, ip: ctx.ip }) : undefined;
  return {
    token: created.token,
    session: created.session,
    stage: created.session.stage,
    otp,
    verified: !!(user.phoneVerifiedAt && user.emailVerifiedAt),
  };
}

/** Second login step. The pending session is revoked and a fresh token is issued (session fixation defence). */
export async function completeLoginOtp(pending: { id: string; userId: string }, code: string, ctx: RequestContext) {
  await verifyOtp({ userId: pending.userId, purpose: "LOGIN", code, sessionId: pending.id });
  return withTransaction(async (tx) => {
    await revokeSession(tx, pending.id, "rotated_after_otp");
    const created = await createSession(tx, { subject: "CUSTOMER", stage: "ACTIVE", userId: pending.userId, ttlMs: customerSessionTtlMs(), context: ctx });
    await tx.user.update({ where: { id: pending.userId }, data: { lastLoginAt: new Date() } });
    await notifyUser(tx, { userId: pending.userId, template: "security.login" });
    await recordAudit(tx, {
      actorType: "CUSTOMER",
      actorId: pending.userId,
      action: "customer.login",
      entityType: "User",
      entityId: pending.userId,
      metadata: { secondFactor: "sms_otp" },
      context: ctx,
    });
    return created;
  });
}

export async function logoutCustomer(sessionId: string, userId: string, ctx: RequestContext): Promise<void> {
  await withTransaction(async (tx) => {
    await revokeSession(tx, sessionId, "logout");
    await recordAudit(tx, { actorType: "CUSTOMER", actorId: userId, action: "customer.logout", entityType: "Session", entityId: sessionId, context: ctx });
  });
}

export async function changeCustomerPassword(
  auth: { userId: string; sessionId: string; email: string; phone: string },
  input: { currentPassword: string; newPassword: string },
  ctx: RequestContext,
): Promise<void> {
  await enforceRateLimit(`password-change:${auth.userId}`, 5, 900);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw new AppError("INVALID_CREDENTIALS", "Current password is incorrect", { fieldErrors: { currentPassword: ["incorrect_password"] } });
  }
  const issues = passwordPolicyIssues(input.newPassword, { email: auth.email, phone: auth.phone });
  if (issues.length) throw new AppError("VALIDATION_ERROR", "Password does not meet the policy", { fieldErrors: { newPassword: issues } });
  if (await verifyPassword(user.passwordHash, input.newPassword)) {
    throw new AppError("VALIDATION_ERROR", "New password must be different", { fieldErrors: { newPassword: ["password_reused"] } });
  }
  const passwordHash = await hashPassword(input.newPassword);
  await withTransaction(async (tx) => {
    await tx.user.update({ where: { id: auth.userId }, data: { passwordHash, passwordChangedAt: new Date() } });
    await revokeAllSessions(tx, { userId: auth.userId, exceptSessionId: auth.sessionId }, "password_changed");
    await notifyUser(tx, { userId: auth.userId, template: "security.password_changed" });
    await recordAudit(tx, { actorType: "CUSTOMER", actorId: auth.userId, action: "customer.password_changed", entityType: "User", entityId: auth.userId, context: ctx });
  });
}

export async function listCustomerSessions(userId: string) {
  return prisma.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() }, stage: "ACTIVE" },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, ipAddress: true, userAgent: true, createdAt: true, lastSeenAt: true, expiresAt: true },
  });
}

export async function revokeCustomerSession(userId: string, sessionId: string, ctx: RequestContext): Promise<void> {
  const session = await prisma.session.findFirst({ where: { id: sessionId, userId } });
  if (!session) throw new AppError("NOT_FOUND", "Session not found");
  await withTransaction(async (tx) => {
    await revokeSession(tx, sessionId, "revoked_by_customer");
    await recordAudit(tx, { actorType: "CUSTOMER", actorId: userId, action: "customer.session_revoked", entityType: "Session", entityId: sessionId, context: ctx });
  });
}
