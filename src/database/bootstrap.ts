import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "./client";
import { PERMISSIONS, ROLES, ROLE_KEYS } from "@/modules/admin/rbac";
import { ensureSystemAccounts } from "@/modules/ledger/ledger.service";
import { DEFAULT_SETTINGS, SETTING_KEYS } from "@/modules/settings/settings.service";

/**
 * Idempotent reference data required in EVERY environment (including production):
 * permissions, roles and their permissions, system ledger accounts and default settings.
 * Existing settings are never overwritten (they may have been changed through approvals).
 */
export async function bootstrapReferenceData(db: PrismaClient = prisma): Promise<void> {
  for (const [key, description] of Object.entries(PERMISSIONS)) {
    await db.permission.upsert({ where: { key }, create: { key, description }, update: { description } });
  }
  for (const roleKey of ROLE_KEYS) {
    const def = ROLES[roleKey];
    const role = await db.role.upsert({
      where: { key: roleKey },
      create: { key: roleKey, name: def.name, description: def.description },
      update: { name: def.name, description: def.description },
    });
    const permissions = await db.permission.findMany({ where: { key: { in: def.permissions } } });
    await db.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: { notIn: permissions.map((p) => p.id) } } });
    for (const p of permissions) {
      await db.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: p.id } },
        create: { roleId: role.id, permissionId: p.id },
        update: {},
      });
    }
  }
  await ensureSystemAccounts(db);
  for (const key of SETTING_KEYS) {
    const existing = await db.systemSetting.findUnique({ where: { key } });
    if (!existing) await db.systemSetting.create({ data: { key, value: DEFAULT_SETTINGS[key] as Prisma.InputJsonValue } });
  }
}
