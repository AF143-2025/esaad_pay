import { z } from "zod";
import { apiRoute, jsonData, parseQuery } from "@/lib/http/api";
import { prisma } from "@/database/client";
import { requireAdmin } from "@/modules/auth/session.service";

/** GET /api/v1/admin/audit-logs?action=&actorId=&entityId=&page= */
export const GET = apiRoute(async (req) => {
  await requireAdmin(req, "audit.read");
  const q = parseQuery(req, z.object({
    action: z.string().trim().max(80).optional(),
    actorId: z.string().trim().max(80).optional(),
    entityId: z.string().trim().max(80).optional(),
    page: z.coerce.number().int().min(1).default(1),
  }));
  const where = {
    ...(q.action ? { action: { contains: q.action } } : {}),
    ...(q.actorId ? { actorId: q.actorId } : {}),
    ...(q.entityId ? { entityId: q.entityId } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.auditLog.findMany({ where, orderBy: { id: "desc" }, skip: (q.page - 1) * 50, take: 50 }),
    prisma.auditLog.count({ where }),
  ]);
  return jsonData({ items, total, page: q.page, pages: Math.max(1, Math.ceil(total / 50)) });
});
