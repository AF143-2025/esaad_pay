import { randomUUID } from "node:crypto";
import type { OtpChannel, OtpPurpose } from "@prisma/client";
import { prisma } from "@/database/client";
import { getEnv } from "@/lib/env";
import { hmacSha256Hex, randomDigits, safeEqual } from "@/lib/crypto";
import { AppError } from "@/lib/errors";
import { maskEmail, maskPhone } from "@/lib/phone";
import { enforceRateLimit } from "@/services/rate-limit";
import { getEmailProvider, getSmsProvider } from "@/services/messaging";

/**
 * One-time codes for phone verification, e-mail verification and login.
 * - 6 random digits, valid 5 minutes, max 5 attempts, 60 s resend cooldown, 5 sends / hour.
 * - Only an HMAC of the code (bound to the challenge id) is stored.
 * - In sandbox mode with SANDBOX_EXPOSE_OTP=true the code is returned to the UI so the flow can be
 *   tested without an SMS gateway. This is refused in production mode (see env.ts).
 */
export const OTP_TTL_MS = 5 * 60_000;
export const OTP_RESEND_COOLDOWN_MS = 60_000;
export const OTP_MAX_ATTEMPTS = 5;

function hashCode(challengeId: string, code: string): string {
  return hmacSha256Hex(getEnv().SESSION_SECRET, `otp:${challengeId}:${code}`);
}

export interface IssuedOtp {
  challengeId: string;
  expiresAt: Date;
  channel: OtpChannel;
  destination: string;
  sandboxCode?: string;
}

const MESSAGES: Record<OtpPurpose, { ar: string; en: string }> = {
  PHONE_VERIFICATION: { ar: "رمز تأكيد رقم الهاتف في إسعاد باي: {code}. لا تشاركه مع أحد.", en: "Your ESAAD PAY phone verification code is {code}. Never share it." },
  EMAIL_VERIFICATION: { ar: "رمز تأكيد البريد الإلكتروني في إسعاد باي: {code}", en: "Your ESAAD PAY e-mail verification code is {code}" },
  LOGIN: { ar: "رمز الدخول إلى إسعاد باي: {code}. لا تشاركه مع أحد.", en: "Your ESAAD PAY sign-in code is {code}. Never share it." },
};

export async function issueOtp(input: {
  userId: string;
  purpose: OtpPurpose;
  sessionId?: string;
  ip?: string | null;
}): Promise<IssuedOtp> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { phone: true, email: true, preferredLocale: true },
  });
  if (!user) throw new AppError("NOT_FOUND", "Account not found");

  const last = await prisma.otpChallenge.findFirst({
    where: { userId: input.userId, purpose: input.purpose },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (last && Date.now() - last.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
    const retryAfterSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - last.createdAt.getTime())) / 1000);
    throw new AppError("RATE_LIMITED", "Please wait before requesting another code", { retryAfterSec });
  }
  await enforceRateLimit(`otp:${input.purpose}:${input.userId}`, 5, 3600, "Too many codes requested. Try again later.");

  const channel: OtpChannel = input.purpose === "EMAIL_VERIFICATION" ? "EMAIL" : "SMS";
  const destination = channel === "EMAIL" ? user.email : user.phone;
  const code = randomDigits(6);
  const challengeId = randomUUID();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  await prisma.$transaction([
    prisma.otpChallenge.updateMany({
      where: { userId: input.userId, purpose: input.purpose, consumedAt: null, invalidatedAt: null },
      data: { invalidatedAt: new Date() },
    }),
    prisma.otpChallenge.create({
      data: {
        id: challengeId,
        userId: input.userId,
        purpose: input.purpose,
        channel,
        codeHash: hashCode(challengeId, code),
        expiresAt,
        maxAttempts: OTP_MAX_ATTEMPTS,
        sessionId: input.sessionId ?? null,
        ipAddress: input.ip ?? null,
      },
    }),
  ]);

  const locale = user.preferredLocale === "en" ? "en" : "ar";
  const text = MESSAGES[input.purpose][locale].replace("{code}", code);
  const provider = channel === "SMS" ? getSmsProvider() : getEmailProvider();
  const sent =
    channel === "SMS"
      ? await getSmsProvider().send({ to: destination, body: text, reference: challengeId })
      : await getEmailProvider().send({ to: destination, subject: locale === "ar" ? "رمز التحقق" : "Verification code", text });

  // Delivery record without the code itself.
  await prisma.notification.create({
    data: {
      userId: input.userId,
      channel,
      template: `otp.${input.purpose.toLowerCase()}`,
      title: "OTP",
      body: "One-time code delivered (code not stored)",
      destination: channel === "SMS" ? maskPhone(destination) : maskEmail(destination),
      status: "SENT",
      provider: provider.name,
      providerMessageId: sent.messageId,
      sentAt: new Date(),
    },
  });

  const env = getEnv();
  const expose = env.PAYMENT_PROVIDER_MODE === "sandbox" && env.SANDBOX_EXPOSE_OTP;
  return {
    challengeId,
    expiresAt,
    channel,
    destination: channel === "SMS" ? maskPhone(destination) : maskEmail(destination),
    ...(expose ? { sandboxCode: code } : {}),
  };
}

export async function verifyOtp(input: { userId: string; purpose: OtpPurpose; code: string; sessionId?: string }): Promise<void> {
  const challenge = await prisma.otpChallenge.findFirst({
    where: { userId: input.userId, purpose: input.purpose, consumedAt: null, invalidatedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!challenge) throw new AppError("OTP_INVALID", "No active code. Please request a new one.");
  if (challenge.expiresAt.getTime() <= Date.now()) throw new AppError("OTP_EXPIRED", "This code has expired. Please request a new one.");
  if (input.sessionId && challenge.sessionId && challenge.sessionId !== input.sessionId) {
    throw new AppError("OTP_INVALID", "This code belongs to a different sign-in attempt");
  }

  const counted = await prisma.otpChallenge.updateMany({
    where: { id: challenge.id, consumedAt: null, attempts: { lt: challenge.maxAttempts } },
    data: { attempts: { increment: 1 } },
  });
  if (counted.count === 0) throw new AppError("OTP_INVALID", "Too many incorrect attempts. Please request a new code.");

  const valid = /^\d{6}$/.test(input.code) && safeEqual(hashCode(challenge.id, input.code), challenge.codeHash);
  if (!valid) {
    const remaining = Math.max(0, challenge.maxAttempts - challenge.attempts - 1);
    throw new AppError("OTP_INVALID", "Incorrect code", { attemptsRemaining: remaining });
  }
  const consumed = await prisma.otpChallenge.updateMany({
    where: { id: challenge.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  if (consumed.count === 0) throw new AppError("OTP_INVALID", "This code was already used");
}
