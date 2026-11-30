import type { KycStatus, UserStatus } from "@prisma/client";
import { prisma, withTransaction } from "@/database/client";
import { AppError } from "@/lib/errors";
import { normalizeIraqiPhone } from "@/lib/phone";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";
import { revokeAllSessions } from "@/modules/auth/session.service";
import { notifyUser } from "@/modules/notifications/notification.service";

export async function searchCustomers(filters: { q?: string; status?: UserStatus; kycStatus?: KycStatus; page: number }) {
  const pageSize = 25;
  const phone = filters.q ? normalizeIraqiPhone(filters.q) : null;
  const where = {
    deletedAt: null,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.kycStatus ? { profile: { kycStatus: filters.kycStatus } } : {}),
    ...(filters.q
      ? {
          OR: [
            { email: { contains: filters.q, mode: "insensitive" as const } },
            ...(phone ? [{ phone }] : [{ phone: { contains: filters.q } }]),
            { profile: { fullName: { contains: filters.q, mode: "insensitive" as const } } },
            { profile: { nameAr: { contains: filters.q, mode: "insensitive" as const } } },
            { profile: { nameEn: { contains: filters.q, mode: "insensitive" as const } } },
            { profile: { customerNumber: { contains: filters.q.toUpperCase() } } },
          ],
        }
      : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (filters.page - 1) * pageSize,
      take: pageSize,
      include: { profile: { select: { fullName: true, nameAr: true, customerNumber: true, kycStatus: true, riskLevel: true } } },
    }),
    prisma.user.count({ where }),
  ]);
  return { items, total, page: filters.page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getCustomerDetail(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      profile: true,
      wallets: { include: { ledgerAccount: { select: { balanceMinor: true, code: true } } }, orderBy: { currency: "asc" } },
      cards: { orderBy: { createdAt: "desc" }, include: { request: { select: { reference: true, status: true } } } },
      kycApplications: { orderBy: { submittedAt: "desc" }, select: { id: true, reference: true, status: true, submittedAt: true, decidedAt: true } },
      supportTickets: { orderBy: { lastMessageAt: "desc" }, take: 10, select: { id: true, number: true, subject: true, status: true } },
      amlAlerts: { orderBy: { createdAt: "desc" }, take: 10, select: { id: true, reference: true, rule: true, severity: true, status: true, createdAt: true } },
      complianceCases: { orderBy: { createdAt: "desc" }, take: 10, select: { id: true, reference: true, title: true, status: true } },
    },
  });
  if (!user || user.deletedAt) throw new AppError("NOT_FOUND", "Customer not found");
  const [transactions, activeSessions, auditTrail] = await Promise.all([
    prisma.paymentTransaction.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 15 }),
    prisma.session.count({ where: { userId, revokedAt: null, expiresAt: { gt: new Date() } } }),
    prisma.auditLog.findMany({ where: { OR: [{ entityType: "User", entityId: userId }, { actorType: "CUSTOMER", actorId: userId }] }, orderBy: { id: "desc" }, take: 15 }),
  ]);
  const { passwordHash: _passwordHash, ...safeUser } = user;
  return { user: safeUser, transactions, activeSessions, auditTrail };
}

export async function setCustomerSuspension(
  admin: { id: string; email: string },
  userId: string,
  action: "suspend" | "reactivate",
  reason: string,
  context: RequestContext,
) {
  return withTransaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) throw new AppError("NOT_FOUND", "Customer not found");
    if (action === "suspend") {
      if (user.status === "SUSPENDED") throw new AppError("INVALID_STATE", "Account is already suspended");
      await tx.user.update({ where: { id: userId }, data: { status: "SUSPENDED", suspendedReason: reason } });
      await revokeAllSessions(tx, { userId }, "account_suspended");
      await notifyUser(tx, { userId, template: "account.suspended" });
    } else {
      if (user.status !== "SUSPENDED") throw new AppError("INVALID_STATE", "Account is not suspended");
      const verified = !!(user.phoneVerifiedAt && user.emailVerifiedAt);
      await tx.user.update({ where: { id: userId }, data: { status: verified ? "ACTIVE" : "PENDING_VERIFICATION", suspendedReason: null } });
      await notifyUser(tx, { userId, template: "account.reactivated" });
    }
    await recordAudit(tx, {
      actorType: "ADMIN",
      actorId: admin.id,
      actorLabel: admin.email,
      action: action === "suspend" ? "customer.suspended" : "customer.reactivated",
      entityType: "User",
      entityId: userId,
      metadata: { reason },
      context,
    });
    return tx.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, status: true } });
  });
}
