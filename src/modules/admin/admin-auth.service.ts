import QRCode from "qrcode";
import { prisma, withTransaction } from "@/database/client";
import { AppError } from "@/lib/errors";
import { decryptString, encryptString } from "@/lib/crypto";
import { dummyPasswordCheck, verifyPassword } from "@/lib/security/password";
import { generateTotpSecret, totpAuthUri, verifyTotp } from "@/lib/security/totp";
import { enforceRateLimit } from "@/services/rate-limit";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";
import {
  adminSessionTtlMs,
  createSession,
  PENDING_STAGE_TTL_MS,
  revokeSession,
  type AdminSessionRecord,
} from "@/modules/auth/session.service";

/**
 * Administrator authentication: password + mandatory TOTP (RFC 6238).
 * First sign-in forces authenticator enrollment. Sessions are rotated after the second factor.
 */
const LOCK_THRESHOLD = 5;
const LOCK_MINUTES = 30;
const MFA_AAD = (adminId: string) => `admin-mfa:${adminId}`;

export async function adminLogin(input: { email: string; password: string }, ctx: RequestContext) {
  const email = input.email.trim().toLowerCase();
  await enforceRateLimit(`admin-login:ip:${ctx.ip ?? "unknown"}`, 20, 900, "Too many sign-in attempts. Try again later.");
  await enforceRateLimit(`admin-login:email:${email}`, 8, 900, "Too many sign-in attempts. Try again later.");

  const admin = await prisma.adminUser.findUnique({ where: { email } });
  if (!admin || admin.deletedAt) {
    await dummyPasswordCheck(input.password);
    throw new AppError("INVALID_CREDENTIALS", "Incorrect e-mail or password");
  }
  if (admin.lockedUntil && admin.lockedUntil.getTime() > Date.now()) {
    throw new AppError("ACCOUNT_LOCKED", "Account temporarily locked", { retryAfterSec: Math.ceil((admin.lockedUntil.getTime() - Date.now()) / 1000) });
  }
  if (!(await verifyPassword(admin.passwordHash, input.password))) {
    const failed = admin.failedLoginCount + 1;
    const lock = failed >= LOCK_THRESHOLD;
    await prisma.adminUser.update({
      where: { id: admin.id },
      data: { failedLoginCount: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null },
    });
    await recordAudit(prisma, { actorType: "ADMIN", actorId: admin.id, actorLabel: admin.email, action: lock ? "admin.locked" : "admin.login_failed", entityType: "AdminUser", entityId: admin.id, context: ctx });
    if (lock) throw new AppError("ACCOUNT_LOCKED", "Account temporarily locked", { retryAfterSec: LOCK_MINUTES * 60 });
    throw new AppError("INVALID_CREDENTIALS", "Incorrect e-mail or password");
  }
  if (admin.status !== "ACTIVE") throw new AppError("FORBIDDEN", "Administrator account is disabled");

  const stage = admin.mfaEnabledAt && admin.mfaSecretEnc ? "PENDING_MFA" : "PENDING_MFA_ENROLLMENT";
  await prisma.adminUser.update({ where: { id: admin.id }, data: { failedLoginCount: 0, lockedUntil: null } });
  const created = await createSession(prisma, { subject: "ADMIN", stage, adminUserId: admin.id, ttlMs: PENDING_STAGE_TTL_MS, context: ctx });
  return { ...created, stage };
}

export async function verifyAdminMfa(session: AdminSessionRecord, code: string, ctx: RequestContext) {
  const admin = session.adminUser!;
  if (session.stage !== "PENDING_MFA" || !admin.mfaSecretEnc) throw new AppError("INVALID_STATE", "MFA verification is not expected");
  await enforceRateLimit(`admin-mfa:${session.id}`, 5, 600, "Too many attempts. Sign in again.");
  const secret = decryptString(admin.mfaSecretEnc, MFA_AAD(admin.id));
  const result = verifyTotp(secret, code, { lastUsedStep: admin.mfaLastUsedStep });
  if (!result.valid) {
    await recordAudit(prisma, { actorType: "ADMIN", actorId: admin.id, actorLabel: admin.email, action: "admin.mfa_failed", entityType: "AdminUser", entityId: admin.id, context: ctx });
    throw new AppError("OTP_INVALID", "Incorrect authenticator code");
  }
  return withTransaction(async (tx) => {
    await tx.adminUser.update({ where: { id: admin.id }, data: { mfaLastUsedStep: result.step, lastLoginAt: new Date() } });
    await revokeSession(tx, session.id, "rotated_after_mfa");
    const created = await createSession(tx, { subject: "ADMIN", stage: "ACTIVE", adminUserId: admin.id, ttlMs: adminSessionTtlMs(), context: ctx });
    await recordAudit(tx, { actorType: "ADMIN", actorId: admin.id, actorLabel: admin.email, action: "admin.login", entityType: "AdminUser", entityId: admin.id, context: ctx });
    return created;
  });
}

export async function startMfaEnrollment(session: AdminSessionRecord) {
  const admin = session.adminUser!;
  if (session.stage !== "PENDING_MFA_ENROLLMENT") throw new AppError("INVALID_STATE", "MFA enrollment is not expected");
  const secret = generateTotpSecret();
  await prisma.adminUser.update({ where: { id: admin.id }, data: { mfaPendingSecretEnc: encryptString(secret, MFA_AAD(admin.id)) } });
  const uri = totpAuthUri(secret, admin.email);
  const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 232, color: { dark: "#090B10", light: "#FFFFFF" } });
  return { secret, uri, qrDataUrl };
}

export async function confirmMfaEnrollment(session: AdminSessionRecord, code: string, ctx: RequestContext) {
  const admin = session.adminUser!;
  if (session.stage !== "PENDING_MFA_ENROLLMENT" || !admin.mfaPendingSecretEnc) {
    throw new AppError("INVALID_STATE", "Start enrollment first");
  }
  await enforceRateLimit(`admin-mfa-enroll:${session.id}`, 5, 600, "Too many attempts. Sign in again.");
  const secret = decryptString(admin.mfaPendingSecretEnc, MFA_AAD(admin.id));
  const result = verifyTotp(secret, code);
  if (!result.valid) throw new AppError("OTP_INVALID", "Incorrect authenticator code");
  return withTransaction(async (tx) => {
    await tx.adminUser.update({
      where: { id: admin.id },
      data: {
        mfaSecretEnc: encryptString(secret, MFA_AAD(admin.id)),
        mfaPendingSecretEnc: null,
        mfaEnabledAt: new Date(),
        mfaLastUsedStep: result.step,
        lastLoginAt: new Date(),
      },
    });
    await revokeSession(tx, session.id, "rotated_after_mfa_enrollment");
    const created = await createSession(tx, { subject: "ADMIN", stage: "ACTIVE", adminUserId: admin.id, ttlMs: adminSessionTtlMs(), context: ctx });
    await recordAudit(tx, { actorType: "ADMIN", actorId: admin.id, actorLabel: admin.email, action: "admin.mfa_enrolled", entityType: "AdminUser", entityId: admin.id, context: ctx });
    return created;
  });
}

export async function adminLogout(session: AdminSessionRecord, ctx: RequestContext): Promise<void> {
  await withTransaction(async (tx) => {
    await revokeSession(tx, session.id, "logout");
    await recordAudit(tx, { actorType: "ADMIN", actorId: session.adminUserId, actorLabel: session.adminUser?.email, action: "admin.logout", entityType: "Session", entityId: session.id, context: ctx });
  });
}
