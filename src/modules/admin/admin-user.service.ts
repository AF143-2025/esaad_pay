import { z } from "zod";
import { prisma, withTransaction } from "@/database/client";
import { AppError } from "@/lib/errors";
import { hashPassword, passwordPolicyIssues } from "@/lib/security/password";
import { emailSchema, passwordSchema } from "@/lib/validation";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";
import { revokeAllSessions } from "@/modules/auth/session.service";
import { ROLE_KEYS, type RoleKey } from "./rbac";

export const adminCreateSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(2).max(100),
  roleKey: z.enum(ROLE_KEYS as [RoleKey, ...RoleKey[]]),
  password: passwordSchema,
});

export const adminUpdateSchema = z.object({
  roleKey: z.enum(ROLE_KEYS as [RoleKey, ...RoleKey[]]).optional(),
  status: z.enum(["ACTIVE", "DISABLED"]).optional(),
});

export async function listAdmins() {
  return prisma.adminUser.findMany({
    where: { deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true, name: true, status: true, mfaEnabledAt: true, lastLoginAt: true, createdAt: true, role: { select: { key: true, name: true } } },
  });
}

export async function createAdmin(actor: { id: string; email: string }, input: z.infer<typeof adminCreateSchema>, context: RequestContext) {
  const issues = passwordPolicyIssues(input.password, { email: input.email });
  if (issues.length) throw new AppError("VALIDATION_ERROR", "Password does not meet the policy", { fieldErrors: { password: issues } });
  if (await prisma.adminUser.findUnique({ where: { email: input.email } })) throw new AppError("CONFLICT", "An administrator with this e-mail exists");
  const role = await prisma.role.findUniqueOrThrow({ where: { key: input.roleKey } });
  const passwordHash = await hashPassword(input.password);
  return withTransaction(async (tx) => {
    const admin = await tx.adminUser.create({ data: { email: input.email, name: input.name, roleId: role.id, passwordHash, createdById: actor.id } });
    await recordAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.email, action: "admin.created", entityType: "AdminUser", entityId: admin.id, metadata: { email: input.email, role: input.roleKey }, context });
    return { id: admin.id, email: admin.email, name: admin.name, role: input.roleKey };
  });
}

export async function updateAdmin(actor: { id: string; email: string }, adminId: string, input: z.infer<typeof adminUpdateSchema>, context: RequestContext) {
  if (adminId === actor.id) throw new AppError("FORBIDDEN", "You cannot change your own role or status");
  const target = await prisma.adminUser.findUnique({ where: { id: adminId }, include: { role: true } });
  if (!target || target.deletedAt) throw new AppError("NOT_FOUND", "Administrator not found");
  const role = input.roleKey ? await prisma.role.findUniqueOrThrow({ where: { key: input.roleKey } }) : null;
  return withTransaction(async (tx) => {
    const updated = await tx.adminUser.update({
      where: { id: adminId },
      data: { ...(role ? { roleId: role.id } : {}), ...(input.status ? { status: input.status } : {}) },
    });
    if (input.status === "DISABLED" || role) await revokeAllSessions(tx, { adminUserId: adminId }, input.status === "DISABLED" ? "admin_disabled" : "role_changed");
    await recordAudit(tx, {
      actorType: "ADMIN",
      actorId: actor.id,
      actorLabel: actor.email,
      action: "admin.updated",
      entityType: "AdminUser",
      entityId: adminId,
      metadata: { fromRole: target.role.key, toRole: input.roleKey, status: input.status },
      context,
    });
    return { id: updated.id, status: updated.status };
  });
}
