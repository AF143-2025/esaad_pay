/**
 * Integration test factories. Everything is fictional and goes through the real services
 * (registration, KYC review, sandbox deposits settled by signed webhooks).
 */
import { randomInt } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/database/client";
import { encryptString } from "@/lib/crypto";
import { parseAmountToMinor, type CurrencyCode } from "@/lib/money";
import { hashPassword } from "@/lib/security/password";
import { generateTotpSecret } from "@/lib/security/totp";
import type { PermissionKey, RoleKey } from "@/modules/admin/rbac";
import { registerCustomer } from "@/modules/auth/auth.service";
import { adminCookieName, adminSessionTtlMs, createSession, customerCookieName, customerSessionTtlMs } from "@/modules/auth/session.service";
import { decideKyc, startKycReview, submitKyc } from "@/modules/kyc/kyc.service";
import { createDeposit } from "@/modules/wallet/deposit.service";
import { runSandboxSimulation } from "@/providers/sandbox/simulator";
import { storeEncryptedFile } from "@/services/storage/file-storage";

export const PASSWORD = "Test!Sandbox2026x";
let counter = 0;
const unique = () => `${Date.now().toString(36)}${(++counter).toString(36)}${randomInt(1000, 9999)}`;

export function ctx(overrides: Partial<{ ip: string | null; userAgent: string | null; requestId: string | null }> = {}) {
  return { ip: `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`, userAgent: "vitest", requestId: `test-${unique()}`, ...overrides };
}

/** A real 1×1 PNG, enough to pass magic-byte detection. */
export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

export function randomPhone(): string {
  return `+9647${String(randomInt(0, 1_000_000_000)).padStart(9, "0")}`;
}

export interface TestAdmin {
  id: string;
  email: string;
  totpSecret: string;
  permissions: Set<PermissionKey>;
}

export async function createTestAdmin(role: RoleKey): Promise<TestAdmin> {
  const roleRow = await prisma.role.findUniqueOrThrow({ where: { key: role }, include: { permissions: { include: { permission: true } } } });
  const email = `${role.toLowerCase()}-${unique()}@esaadpay.test`;
  const totpSecret = generateTotpSecret();
  const admin = await prisma.adminUser.create({ data: { email, name: `Test ${role}`, roleId: roleRow.id, passwordHash: await hashPassword(PASSWORD) } });
  await prisma.adminUser.update({ where: { id: admin.id }, data: { mfaSecretEnc: encryptString(totpSecret, `admin-mfa:${admin.id}`), mfaEnabledAt: new Date() } });
  return { id: admin.id, email, totpSecret, permissions: new Set(roleRow.permissions.map((rp) => rp.permission.key as PermissionKey)) };
}

export async function createCustomer(options: { verified?: boolean } = {}) {
  const id = unique();
  const phone = randomPhone();
  const email = `customer-${id}@esaadpay.test`;
  const { user, otp } = await registerCustomer(
    {
      fullName: `Test Customer ${id}`,
      nameAr: "عميل تجريبي",
      nameEn: `Test Customer ${id}`,
      phone,
      email,
      password: PASSWORD,
      confirmPassword: PASSWORD,
      acceptTerms: true,
      acceptPrivacy: true,
      locale: "ar",
    },
    ctx(),
  );
  if (options.verified !== false) {
    await prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date(), emailVerifiedAt: new Date(), status: "ACTIVE" } });
  }
  return { id: user.id, phone, email, otp };
}

export async function submitTestKyc(userId: string, documentNumber = `SBX${unique()}`) {
  const front = await storeEncryptedFile({ ownerUserId: userId, purpose: "KYC_DOCUMENT", data: TINY_PNG, originalName: "front.png" });
  return submitKyc(
    userId,
    {
      dateOfBirth: "1990-01-15",
      nationality: "IQ",
      country: "IQ",
      city: "Baghdad",
      addressLine: "Fictional test address",
      documentType: "NATIONAL_ID",
      documentNumber,
      issuingCountry: "IQ",
      expiryDate: "2032-01-01",
      frontFileId: front.id,
      backFileId: null,
      selfieFileId: null,
    },
    ctx(),
  );
}

export async function approveTestKyc(applicationId: string, reviewer: TestAdmin) {
  await startKycReview({ adminId: reviewer.id, adminEmail: reviewer.email, applicationId, context: ctx() });
  return decideKyc({ adminId: reviewer.id, adminEmail: reviewer.email, permissions: reviewer.permissions, applicationId, decision: "APPROVE", reason: "Test approval", context: ctx() });
}

let sharedCompliance: TestAdmin | null = null;
let sharedOps: TestAdmin | null = null;
export async function complianceOfficer() {
  sharedCompliance ??= await createTestAdmin("COMPLIANCE_OFFICER");
  return sharedCompliance;
}
export async function operationsManager() {
  sharedOps ??= await createTestAdmin("OPERATIONS_MANAGER");
  return sharedOps;
}

/** Verified customer with approved KYC. */
export async function createApprovedCustomer() {
  const customer = await createCustomer();
  const app = await submitTestKyc(customer.id);
  await approveTestKyc(app.id, await complianceOfficer());
  return customer;
}

/** Credits a wallet the only legitimate way: a deposit confirmed by a signed provider webhook. */
export async function fundWallet(userId: string, currency: CurrencyCode, amount: string) {
  const deposit = await createDeposit({ userId, currency, amountMinor: parseAmountToMinor(amount, currency), method: "BANK_TRANSFER", idempotencyKey: `test-dep-${unique()}` });
  await runSandboxSimulation({ action: "deposit_settle", depositId: deposit.id, outcome: "COMPLETED" }, await operationsManager(), ctx());
  return deposit;
}

export async function walletBalance(userId: string, currency: CurrencyCode): Promise<bigint> {
  const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId_currency: { userId, currency } }, include: { ledgerAccount: true } });
  return wallet.ledgerAccount.balanceMinor;
}

export async function adminCookie(adminId: string, stage: "ACTIVE" | "PENDING_MFA" = "ACTIVE"): Promise<string> {
  const { token } = await createSession(prisma, { subject: "ADMIN", stage, adminUserId: adminId, ttlMs: adminSessionTtlMs() });
  return `${adminCookieName()}=${token}`;
}

export async function customerCookie(userId: string): Promise<string> {
  const { token } = await createSession(prisma, { subject: "CUSTOMER", stage: "ACTIVE", userId, ttlMs: customerSessionTtlMs() });
  return `${customerCookieName()}=${token}`;
}

/** Builds a same-origin request like the browser app would send (anti-CSRF header included). */
export function apiRequest(
  pathname: string,
  init: { method?: string; body?: unknown; rawBody?: string; cookie?: string; headers?: Record<string, string>; csrf?: boolean } = {},
): NextRequest {
  const headers: Record<string, string> = { host: "localhost:3000", "content-type": "application/json", ...init.headers };
  if (init.csrf !== false) headers["x-requested-with"] = "esaadpay";
  if (init.cookie) headers.cookie = init.cookie;
  return new NextRequest(new URL(pathname, "http://localhost:3000"), {
    method: init.method ?? (init.body !== undefined || init.rawBody !== undefined ? "POST" : "GET"),
    headers,
    body: init.rawBody ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
}

export function params<T extends Record<string, string>>(value: T) {
  return { params: Promise.resolve(value) };
}

export async function json<T = Record<string, unknown>>(res: Response): Promise<{ status: number; body: T }> {
  return { status: res.status, body: (await res.json()) as T };
}

/** Reads a cookie value from a route handler response (Set-Cookie). */
export function cookieFrom(res: Response, name: string): string | null {
  for (const header of res.headers.getSetCookie()) {
    const [pair] = header.split(";");
    const idx = pair.indexOf("=");
    if (pair.slice(0, idx).trim() === name) return pair.slice(idx + 1);
  }
  return null;
}
