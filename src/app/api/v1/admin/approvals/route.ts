import { z } from "zod";
import { apiRoute, jsonData, parseJson, parseQuery } from "@/lib/http/api";
import { actorOf } from "@/lib/http/admin";
import { AppError } from "@/lib/errors";
import { requireAdmin } from "@/modules/auth/session.service";
import { approvalCreateSchema, createApprovalRequest, listApprovalRequests } from "@/modules/approvals/approval.service";
import type { PermissionKey } from "@/modules/admin/rbac";

const APPROVAL_PERMISSIONS: PermissionKey[] = [
  "adjustments.create", "adjustments.approve", "refunds.create", "refunds.approve",
  "settings.propose", "settings.approve", "rates.propose", "rates.approve", "audit.read",
];

/** GET /api/v1/admin/approvals — maker-checker queue. */
export const GET = apiRoute(async (req) => {
  const auth = await requireAdmin(req);
  if (!APPROVAL_PERMISSIONS.some((p) => auth.permissions.has(p))) throw new AppError("FORBIDDEN", "No access to approvals");
  const q = parseQuery(req, z.object({ status: z.enum(["PENDING", "EXECUTED", "REJECTED", "FAILED"]).optional(), page: z.coerce.number().int().min(1).default(1) }));
  return jsonData(await listApprovalRequests(q));
});

/** POST /api/v1/admin/approvals — propose an adjustment, refund, settings change or exchange rate (maker). */
export const POST = apiRoute(async (req, { context }) => {
  const auth = await requireAdmin(req);
  const input = await parseJson(req, approvalCreateSchema);
  const request = await createApprovalRequest(actorOf(auth), input, context);
  return jsonData({ id: request.id, reference: request.reference, status: request.status }, 201);
});
