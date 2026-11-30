import type { NotificationChannel, Prisma } from "@prisma/client";
import { prisma, type Db } from "@/database/client";
import { logger } from "@/lib/logger";
import { maskEmail, maskPhone } from "@/lib/phone";
import { getEmailProvider, getPushProvider, getSmsProvider } from "@/services/messaging";
import { renderTemplate, TEMPLATES, type TemplateKey } from "./templates";

/**
 * Notifications use a transactional outbox: rows are written inside the business transaction
 * (in-app rows are immediately visible); SMS / e-mail / push rows stay QUEUED until
 * dispatchQueuedNotifications() delivers them after commit (triggered after API mutations and
 * runnable as a background worker).
 */
export async function notifyUser(
  db: Db,
  input: { userId: string; template: TemplateKey; params?: Record<string, string>; channels?: NotificationChannel[] },
): Promise<void> {
  const user = await db.user.findUnique({
    where: { id: input.userId },
    select: { preferredLocale: true, phone: true, email: true, phoneVerifiedAt: true, emailVerifiedAt: true },
  });
  if (!user) return;
  const locale = user.preferredLocale === "en" ? "en" : "ar";
  const { title, body } = renderTemplate(input.template, locale, input.params);
  const channels = input.channels ?? (TEMPLATES[input.template].channels as NotificationChannel[]);
  const now = new Date();
  const rows: Prisma.NotificationCreateManyInput[] = [];
  for (const channel of channels) {
    if (channel === "SMS" && !user.phoneVerifiedAt) continue;
    if (channel === "EMAIL" && !user.emailVerifiedAt) continue;
    rows.push({
      userId: input.userId,
      channel,
      template: input.template,
      title,
      body,
      data: (input.params ?? {}) as Prisma.InputJsonValue,
      destination: channel === "SMS" ? user.phone : channel === "EMAIL" ? user.email : null,
      status: channel === "IN_APP" ? "SENT" : "QUEUED",
      provider: channel === "IN_APP" ? "in-app" : null,
      sentAt: channel === "IN_APP" ? now : null,
    });
  }
  if (rows.length) await db.notification.createMany({ data: rows });
}

export async function dispatchQueuedNotifications(limit = 50): Promise<{ sent: number; failed: number }> {
  const queued = await prisma.notification.findMany({
    where: { status: "QUEUED", provider: null },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  let sent = 0;
  let failed = 0;
  for (const n of queued) {
    const claimed = await prisma.notification.updateMany({
      where: { id: n.id, status: "QUEUED", provider: null },
      data: { provider: "dispatching" },
    });
    if (claimed.count === 0) continue;
    try {
      let result: { messageId: string };
      let providerName: string;
      if (n.channel === "SMS" && n.destination) {
        const p = getSmsProvider();
        providerName = p.name;
        result = await p.send({ to: n.destination, body: `${n.title}: ${n.body}`, reference: n.id });
      } else if (n.channel === "EMAIL" && n.destination) {
        const p = getEmailProvider();
        providerName = p.name;
        result = await p.send({ to: n.destination, subject: n.title, text: n.body });
      } else if (n.channel === "PUSH" && n.userId) {
        const p = getPushProvider();
        providerName = p.name;
        result = await p.send({ userId: n.userId, title: n.title, body: n.body });
      } else {
        throw new Error("Missing destination");
      }
      await prisma.notification.update({
        where: { id: n.id },
        data: {
          status: "SENT",
          sentAt: new Date(),
          provider: providerName,
          providerMessageId: result.messageId,
          destination: n.destination ? (n.channel === "EMAIL" ? maskEmail(n.destination) : maskPhone(n.destination)) : null,
        },
      });
      sent++;
    } catch (error) {
      failed++;
      await prisma.notification.update({
        where: { id: n.id },
        data: { status: "FAILED", provider: "failed", errorMessage: error instanceof Error ? error.message.slice(0, 300) : "Unknown error" },
      });
      logger.warn("Notification delivery failed", { notificationId: n.id, channel: n.channel });
    }
  }
  return { sent, failed };
}

export async function listInAppNotifications(userId: string, options: { take?: number; unreadOnly?: boolean } = {}) {
  return prisma.notification.findMany({
    where: { userId, channel: "IN_APP", ...(options.unreadOnly ? { readAt: null } : {}) },
    orderBy: { createdAt: "desc" },
    take: options.take ?? 50,
  });
}

export async function countUnread(userId: string): Promise<number> {
  return prisma.notification.count({ where: { userId, channel: "IN_APP", readAt: null } });
}

export async function markNotificationsRead(userId: string, ids?: string[]): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { userId, channel: "IN_APP", readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
  return result.count;
}
