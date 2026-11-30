import { randomUUID } from "node:crypto";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { AppError } from "@/lib/errors";
import { maskEmail, maskPhone } from "@/lib/phone";

/**
 * Outbound messaging channels. Each channel is an interface with a sandbox implementation that
 * only logs (codes masked). Production SMS / e-mail / push adapters are added once providers
 * are contracted — API keys come from environment variables, never from code.
 */
export interface OutboundSms {
  to: string;
  body: string;
  reference: string;
}
export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
}
export interface OutboundPush {
  userId: string;
  title: string;
  body: string;
}

export interface SmsProvider {
  readonly name: string;
  send(message: OutboundSms): Promise<{ messageId: string }>;
}
export interface EmailProvider {
  readonly name: string;
  send(message: OutboundEmail): Promise<{ messageId: string }>;
}
export interface PushProvider {
  readonly name: string;
  send(message: OutboundPush): Promise<{ messageId: string }>;
}

const maskCodes = (text: string) => text.replace(/\b\d{6}\b/g, "******");

class SandboxSmsProvider implements SmsProvider {
  readonly name = "sandbox-sms";
  async send(message: OutboundSms) {
    logger.info("[SANDBOX] SMS not sent — sandbox mode", { to: maskPhone(message.to), body: maskCodes(message.body), reference: message.reference });
    return { messageId: `sbx-sms-${randomUUID()}` };
  }
}

class SandboxEmailProvider implements EmailProvider {
  readonly name = "sandbox-email";
  async send(message: OutboundEmail) {
    logger.info("[SANDBOX] E-mail not sent — sandbox mode", { to: maskEmail(message.to), subject: message.subject });
    return { messageId: `sbx-email-${randomUUID()}` };
  }
}

class SandboxPushProvider implements PushProvider {
  readonly name = "sandbox-push";
  async send(message: OutboundPush) {
    logger.info("[SANDBOX] Push not sent — sandbox mode", { userId: message.userId, title: message.title });
    return { messageId: `sbx-push-${randomUUID()}` };
  }
}

class DisabledProvider implements SmsProvider, EmailProvider, PushProvider {
  constructor(readonly name: string) {}
  async send(): Promise<{ messageId: string }> {
    throw new AppError("PROVIDER_UNAVAILABLE", `${this.name} is not configured`);
  }
}

export function getSmsProvider(): SmsProvider {
  return getEnv().SMS_PROVIDER === "sandbox" ? new SandboxSmsProvider() : new DisabledProvider("SMS provider");
}

export function getEmailProvider(): EmailProvider {
  return getEnv().EMAIL_PROVIDER === "sandbox" ? new SandboxEmailProvider() : new DisabledProvider("E-mail provider");
}

export function getPushProvider(): PushProvider {
  return getEnv().PUSH_PROVIDER === "sandbox" ? new SandboxPushProvider() : new DisabledProvider("Push provider");
}
