import { describe, expect, it } from "vitest";
import { prisma } from "@/database/client";
import { sha256Hex } from "@/lib/crypto";
import { generateTotp } from "@/lib/security/totp";
import { adminCookieName, customerCookieName } from "@/modules/auth/session.service";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { POST as verifyOtpRoute } from "@/app/api/v1/auth/otp/verify/route";
import { POST as login } from "@/app/api/v1/auth/login/route";
import { POST as loginOtp } from "@/app/api/v1/auth/login/otp/route";
import { GET as me } from "@/app/api/v1/me/route";
import { POST as adminLoginRoute } from "@/app/api/v1/admin/auth/login/route";
import { POST as adminMfaRoute } from "@/app/api/v1/admin/auth/mfa/route";
import { GET as adminMetrics } from "@/app/api/v1/admin/metrics/route";
import { apiRequest, cookieFrom, createCustomer, createTestAdmin, json, PASSWORD, randomPhone } from "../support/factories";

const noParams = { params: Promise.resolve({}) } as { params: Promise<Record<string, never>> };

describe("customer registration and verification", () => {
  it("registers, stores only a password hash and verifies the phone with an OTP", async () => {
    const phone = randomPhone();
    const email = `reg-${Date.now()}@esaadpay.test`;
    const res = await register(
      apiRequest("/api/v1/auth/register", {
        body: { fullName: "Hiba Test", nameAr: "هبة اختبار", nameEn: "Hiba Test", phone, email, password: PASSWORD, confirmPassword: PASSWORD, acceptTerms: true, acceptPrivacy: true, locale: "ar" },
      }),
      noParams,
    );
    const { status, body } = await json<{ data: { userId: string; otp: { phone: { sandboxCode: string } } } }>(res);
    expect(status).toBe(201);
    const cookie = `${customerCookieName()}=${cookieFrom(res, customerCookieName())}`;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: body.data.userId }, include: { wallets: true } });
    expect(user.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(user.passwordHash).not.toContain(PASSWORD);
    expect(user.wallets.map((w) => w.currency).sort()).toEqual(["IQD", "USD"]);

    const challenge = await prisma.otpChallenge.findFirstOrThrow({ where: { userId: user.id, purpose: "PHONE_VERIFICATION" } });
    expect(challenge.codeHash).not.toBe(body.data.otp.phone.sandboxCode);

    const wrong = await verifyOtpRoute(apiRequest("/api/v1/auth/otp/verify", { body: { purpose: "PHONE_VERIFICATION", code: "000000" === body.data.otp.phone.sandboxCode ? "111111" : "000000" }, cookie }), noParams);
    expect(wrong.status).toBe(400);
    const ok = await verifyOtpRoute(apiRequest("/api/v1/auth/otp/verify", { body: { purpose: "PHONE_VERIFICATION", code: body.data.otp.phone.sandboxCode }, cookie }), noParams);
    expect(ok.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).phoneVerifiedAt).not.toBeNull();
  });

  it("rejects duplicate phone numbers and weak passwords", async () => {
    const existing = await createCustomer();
    const dup = await register(
      apiRequest("/api/v1/auth/register", {
        body: { fullName: "Dup Test", nameAr: "تكرار", nameEn: "Dup Test", phone: existing.phone, email: `dup-${Date.now()}@esaadpay.test`, password: PASSWORD, confirmPassword: PASSWORD, acceptTerms: true, acceptPrivacy: true },
      }),
      noParams,
    );
    expect(dup.status).toBe(409);
    const weak = await register(
      apiRequest("/api/v1/auth/register", {
        body: { fullName: "Weak Test", nameAr: "ضعيف", nameEn: "Weak Test", phone: randomPhone(), email: `weak-${Date.now()}@esaadpay.test`, password: "password1", confirmPassword: "password1", acceptTerms: true, acceptPrivacy: true },
      }),
      noParams,
    );
    expect(weak.status).toBe(422);
  });

  it("locks out an OTP challenge after too many wrong codes", async () => {
    const customer = await createCustomer({ verified: false });
    const { verifyOtp } = await import("@/modules/auth/otp.service");
    const realCode = customer.otp.email.sandboxCode!;
    const wrong = realCode === "123456" ? "654321" : "123456";
    for (let i = 0; i < 5; i++) await expect(verifyOtp({ userId: customer.id, purpose: "EMAIL_VERIFICATION", code: wrong })).rejects.toMatchObject({ code: "OTP_INVALID" });
    await expect(verifyOtp({ userId: customer.id, purpose: "EMAIL_VERIFICATION", code: realCode })).rejects.toMatchObject({ code: "OTP_INVALID" });
  });
});

describe("customer sign-in", () => {
  it("requires the SMS code and rotates the session token after it", async () => {
    const customer = await createCustomer();
    const res = await login(apiRequest("/api/v1/auth/login", { body: { identifier: customer.phone, password: PASSWORD } }), noParams);
    const { status, body } = await json<{ data: { stage: string; otp: { sandboxCode: string } } }>(res);
    expect(status).toBe(200);
    expect(body.data.stage).toBe("PENDING_OTP");
    const pendingToken = cookieFrom(res, customerCookieName())!;
    const pendingCookie = `${customerCookieName()}=${pendingToken}`;

    const blocked = await me(apiRequest("/api/v1/me", { cookie: pendingCookie }), noParams);
    expect(blocked.status).toBe(401);

    const second = await loginOtp(apiRequest("/api/v1/auth/login/otp", { body: { code: body.data.otp.sandboxCode }, cookie: pendingCookie }), noParams);
    expect(second.status).toBe(200);
    const activeToken = cookieFrom(second, customerCookieName())!;
    expect(activeToken).not.toBe(pendingToken);
    const old = await prisma.session.findUniqueOrThrow({ where: { tokenHash: sha256Hex(pendingToken) } });
    expect(old.revokedAt).not.toBeNull();

    const profile = await me(apiRequest("/api/v1/me", { cookie: `${customerCookieName()}=${activeToken}` }), noParams);
    expect(profile.status).toBe(200);
  });

  it("locks the account after five wrong passwords", async () => {
    const customer = await createCustomer();
    for (let i = 0; i < 4; i++) {
      const res = await login(apiRequest("/api/v1/auth/login", { body: { identifier: customer.email, password: "Wrong-password-99" } }), noParams);
      expect(res.status).toBe(401);
    }
    const locked = await login(apiRequest("/api/v1/auth/login", { body: { identifier: customer.email, password: "Wrong-password-99" } }), noParams);
    expect(locked.status).toBe(423);
    const evenCorrect = await login(apiRequest("/api/v1/auth/login", { body: { identifier: customer.email, password: PASSWORD } }), noParams);
    expect(evenCorrect.status).toBe(423);
  });

  it("does not reveal whether an account exists", async () => {
    const res = await login(apiRequest("/api/v1/auth/login", { body: { identifier: "nobody@esaadpay.test", password: PASSWORD } }), noParams);
    const { status, body } = await json<{ error: { code: string } }>(res);
    expect(status).toBe(401);
    expect(body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("rejects state-changing requests without the anti-CSRF header", async () => {
    const res = await login(apiRequest("/api/v1/auth/login", { body: { identifier: "x@esaadpay.test", password: "y" }, csrf: false }), noParams);
    expect(res.status).toBe(403);
    const crossSite = await login(apiRequest("/api/v1/auth/login", { body: { identifier: "x@esaadpay.test", password: "y" }, headers: { origin: "https://evil.example" } }), noParams);
    expect(crossSite.status).toBe(403);
  });
});

describe("administrator sign-in with TOTP", () => {
  it("requires a valid authenticator code and rejects code replay", async () => {
    const admin = await createTestAdmin("FINANCE_OFFICER");
    const res = await adminLoginRoute(apiRequest("/api/v1/admin/auth/login", { body: { email: admin.email, password: PASSWORD } }), noParams);
    const { body } = await json<{ data: { stage: string } }>(res);
    expect(body.data.stage).toBe("PENDING_MFA");
    const pendingCookie = `${adminCookieName()}=${cookieFrom(res, adminCookieName())}`;

    const early = await adminMetrics(apiRequest("/api/v1/admin/metrics", { cookie: pendingCookie }), noParams);
    expect(early.status).toBe(401);

    const bad = await adminMfaRoute(apiRequest("/api/v1/admin/auth/mfa", { body: { action: "verify", code: "000000" }, cookie: pendingCookie }), noParams);
    expect(bad.status).toBe(400);

    const code = generateTotp(admin.totpSecret);
    const ok = await adminMfaRoute(apiRequest("/api/v1/admin/auth/mfa", { body: { action: "verify", code }, cookie: pendingCookie }), noParams);
    expect(ok.status).toBe(200);
    const activeCookie = `${adminCookieName()}=${cookieFrom(ok, adminCookieName())}`;
    const metrics = await adminMetrics(apiRequest("/api/v1/admin/metrics", { cookie: activeCookie }), noParams);
    expect(metrics.status).toBe(200);

    // Same code again in a new sign-in is refused (replay protection).
    const again = await adminLoginRoute(apiRequest("/api/v1/admin/auth/login", { body: { email: admin.email, password: PASSWORD } }), noParams);
    const againCookie = `${adminCookieName()}=${cookieFrom(again, adminCookieName())}`;
    const replay = await adminMfaRoute(apiRequest("/api/v1/admin/auth/mfa", { body: { action: "verify", code }, cookie: againCookie }), noParams);
    expect(replay.status).toBe(400);
  });

  it("refuses wrong admin passwords", async () => {
    const admin = await createTestAdmin("CUSTOMER_SUPPORT");
    const res = await adminLoginRoute(apiRequest("/api/v1/admin/auth/login", { body: { email: admin.email, password: "Not-the-password-1" } }), noParams);
    expect(res.status).toBe(401);
  });
});
