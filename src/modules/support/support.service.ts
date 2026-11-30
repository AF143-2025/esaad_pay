import type { TicketCategory, TicketPriority, TicketStatus } from "@prisma/client";
import { prisma, withTransaction } from "@/database/client";
import { AppError } from "@/lib/errors";
import { formatTicketNumber } from "@/lib/ids";
import { enforceRateLimit } from "@/services/rate-limit";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";
import { notifyUser } from "@/modules/notifications/notification.service";

/** Customer support tickets with threaded messages, attachments and internal notes. */
async function assertOwnedAttachments(userId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const count = await prisma.storedFile.count({ where: { id: { in: ids }, ownerUserId: userId, purpose: "SUPPORT_ATTACHMENT", deletedAt: null } });
  if (count !== new Set(ids).size) throw new AppError("VALIDATION_ERROR", "Attachment not found", { fieldErrors: { attachmentIds: ["upload_missing"] } });
}

export async function createTicket(
  userId: string,
  input: { category: TicketCategory; priority: TicketPriority; subject: string; message: string; attachmentIds: string[] },
) {
  await enforceRateLimit(`ticket-create:${userId}`, 10, 3600, "Too many tickets created. Please try again later.");
  await assertOwnedAttachments(userId, input.attachmentIds);
  return prisma.supportTicket.create({
    data: {
      userId,
      category: input.category,
      priority: input.priority,
      subject: input.subject,
      messages: { create: { authorType: "CUSTOMER", authorUserId: userId, body: input.message, attachmentIds: input.attachmentIds } },
    },
  });
}

export async function createGuestTicket(
  input: { name: string; email: string; phone?: string; subject: string; message: string },
  context: RequestContext,
) {
  await enforceRateLimit(`contact:${context.ip ?? "unknown"}`, 5, 3600, "Too many messages. Please try again later.");
  return prisma.supportTicket.create({
    data: {
      guestName: input.name,
      guestEmail: input.email,
      guestPhone: input.phone ?? null,
      category: "OTHER",
      subject: input.subject,
      messages: { create: { authorType: "GUEST", body: input.message } },
    },
  });
}

export async function listCustomerTickets(userId: string) {
  return prisma.supportTicket.findMany({ where: { userId }, orderBy: { lastMessageAt: "desc" }, take: 100 });
}

export async function getCustomerTicket(userId: string, ticketId: string) {
  const ticket = await prisma.supportTicket.findFirst({
    where: { id: ticketId, userId },
    include: { messages: { where: { isInternal: false }, orderBy: { createdAt: "asc" }, include: { authorAdmin: { select: { name: true } } } } },
  });
  if (!ticket) throw new AppError("NOT_FOUND", "Ticket not found");
  return ticket;
}

export async function customerReply(userId: string, ticketId: string, input: { message: string; attachmentIds: string[] }) {
  const ticket = await prisma.supportTicket.findFirst({ where: { id: ticketId, userId } });
  if (!ticket) throw new AppError("NOT_FOUND", "Ticket not found");
  if (ticket.status === "CLOSED") throw new AppError("INVALID_STATE", "This ticket is closed. Please open a new ticket.");
  await assertOwnedAttachments(userId, input.attachmentIds);
  await enforceRateLimit(`ticket-reply:${userId}`, 30, 3600);
  return prisma.$transaction([
    prisma.supportMessage.create({ data: { ticketId, authorType: "CUSTOMER", authorUserId: userId, body: input.message, attachmentIds: input.attachmentIds } }),
    prisma.supportTicket.update({
      where: { id: ticketId },
      data: { lastMessageAt: new Date(), status: ticket.status === "WAITING_FOR_CUSTOMER" || ticket.status === "RESOLVED" ? "OPEN" : ticket.status },
    }),
  ]);
}

export async function customerCloseTicket(userId: string, ticketId: string) {
  const result = await prisma.supportTicket.updateMany({ where: { id: ticketId, userId, status: { not: "CLOSED" } }, data: { status: "CLOSED", closedAt: new Date() } });
  if (result.count === 0) throw new AppError("NOT_FOUND", "Open ticket not found");
}

// ───────────────────────── Admin ─────────────────────────

export async function listTicketsAdmin(filters: { status?: TicketStatus; priority?: TicketPriority; q?: string; page: number }) {
  const pageSize = 25;
  const number = filters.q ? Number(filters.q.replace(/\D/g, "")) : NaN;
  const where = {
    ...(filters.status ? { status: filters.status } : { status: { not: "CLOSED" as TicketStatus } }),
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.q
      ? {
          OR: [
            { subject: { contains: filters.q, mode: "insensitive" as const } },
            { guestEmail: { contains: filters.q, mode: "insensitive" as const } },
            { user: { email: { contains: filters.q, mode: "insensitive" as const } } },
            ...(Number.isFinite(number) && number > 0 ? [{ number }] : []),
          ],
        }
      : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.supportTicket.findMany({
      where,
      orderBy: [{ priority: "desc" }, { lastMessageAt: "desc" }],
      skip: (filters.page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { email: true, profile: { select: { fullName: true } } } }, assignedTo: { select: { name: true } } },
    }),
    prisma.supportTicket.count({ where }),
  ]);
  return { items, total, page: filters.page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getTicketAdmin(ticketId: string) {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    include: {
      user: { select: { id: true, email: true, phone: true, profile: { select: { fullName: true, customerNumber: true, kycStatus: true } } } },
      assignedTo: { select: { id: true, name: true } },
      messages: { orderBy: { createdAt: "asc" }, include: { authorAdmin: { select: { name: true } } } },
    },
  });
  if (!ticket) throw new AppError("NOT_FOUND", "Ticket not found");
  return ticket;
}

export async function adminReply(
  admin: { id: string; email: string },
  ticketId: string,
  input: { message: string; internal: boolean },
  context: RequestContext,
) {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new AppError("NOT_FOUND", "Ticket not found");
  if (ticket.status === "CLOSED") throw new AppError("INVALID_STATE", "Ticket is closed");
  return withTransaction(async (tx) => {
    const message = await tx.supportMessage.create({ data: { ticketId, authorType: "ADMIN", authorAdminId: admin.id, body: input.message, isInternal: input.internal } });
    if (!input.internal) {
      await tx.supportTicket.update({
        where: { id: ticketId },
        data: { lastMessageAt: new Date(), status: "WAITING_FOR_CUSTOMER", assignedToId: ticket.assignedToId ?? admin.id },
      });
      if (ticket.userId) await notifyUser(tx, { userId: ticket.userId, template: "support.reply", params: { ticket: formatTicketNumber(ticket.number) } });
    }
    await recordAudit(tx, { actorType: "ADMIN", actorId: admin.id, actorLabel: admin.email, action: input.internal ? "support.internal_note" : "support.replied", entityType: "SupportTicket", entityId: ticketId, context });
    return message;
  });
}

export async function adminUpdateTicket(
  admin: { id: string; email: string },
  ticketId: string,
  input: { status?: TicketStatus; priority?: TicketPriority; assignedToId?: string | null },
  context: RequestContext,
) {
  const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new AppError("NOT_FOUND", "Ticket not found");
  if (input.assignedToId) {
    const assignee = await prisma.adminUser.findUnique({ where: { id: input.assignedToId } });
    if (!assignee || assignee.status !== "ACTIVE") throw new AppError("VALIDATION_ERROR", "Assignee not found");
  }
  const now = new Date();
  return withTransaction(async (tx) => {
    const updated = await tx.supportTicket.update({
      where: { id: ticketId },
      data: {
        ...(input.status ? { status: input.status } : {}),
        ...(input.priority ? { priority: input.priority } : {}),
        ...(input.assignedToId !== undefined ? { assignedToId: input.assignedToId } : {}),
        ...(input.status === "RESOLVED" ? { resolvedAt: now } : {}),
        ...(input.status === "CLOSED" ? { closedAt: now } : {}),
      },
    });
    await recordAudit(tx, { actorType: "ADMIN", actorId: admin.id, actorLabel: admin.email, action: "support.updated", entityType: "SupportTicket", entityId: ticketId, metadata: input, context });
    return updated;
  });
}
