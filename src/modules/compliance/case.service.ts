import { z } from "zod";
import type { AmlAlertStatus, ComplianceCaseStatus } from "@prisma/client";
import { prisma, withTransaction } from "@/database/client";
import { AppError } from "@/lib/errors";
import { generateReference } from "@/lib/ids";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";
import type { PermissionKey } from "@/modules/admin/rbac";
import { refreshCustomerRisk } from "./aml.service";

/**
 * Compliance case management and the suspicious transaction report (STR) workflow.
 * STR: DRAFT → PENDING_APPROVAL → APPROVED_FOR_FILING (second officer) → FILED.
 * ESAAD PAY never files a report itself: "FILED" only records that an authorized officer submitted
 * the report to the competent authority outside the system, with the external reference.
 */
export const alertReviewSchema = z.object({
  action: z.enum(["dismiss", "escalate"]),
  note: z.string().trim().min(10, "min_10").max(2000),
  caseId: z.string().optional(),
});

export const caseCreateSchema = z.object({
  userId: z.string().min(1),
  title: z.string().trim().min(5).max(160),
  summary: z.string().trim().max(4000).optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  alertIds: z.array(z.string()).max(50).default([]),
});

export const caseActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("note"), body: z.string().trim().min(3).max(4000) }),
  z.object({
    action: z.literal("status"),
    status: z.enum(["OPEN", "INVESTIGATING", "PENDING_DECISION", "CLOSED_NO_ACTION", "CLOSED_REPORTED"]),
    decisionNote: z.string().trim().max(4000).optional(),
  }),
  z.object({ action: z.literal("assign"), adminId: z.string().min(1) }),
  z.object({ action: z.literal("str_draft"), narrative: z.string().trim().min(30, "min_30").max(20000) }),
  z.object({ action: z.literal("str_submit") }),
  z.object({ action: z.literal("str_approve") }),
  z.object({ action: z.literal("str_record_filing"), externalReference: z.string().trim().min(3).max(120) }),
]);
export type CaseAction = z.infer<typeof caseActionSchema>;

interface Actor {
  id: string;
  email: string;
  permissions: Set<PermissionKey>;
}

export async function listAlerts(filters: { status?: AmlAlertStatus; page: number }) {
  const pageSize = 25;
  const where = { status: filters.status ?? "OPEN" };
  const [items, total] = await prisma.$transaction([
    prisma.amlAlert.findMany({
      where,
      orderBy: [{ severity: "desc" }, { createdAt: "desc" }],
      skip: (filters.page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { id: true, email: true, profile: { select: { fullName: true, customerNumber: true, riskLevel: true } } } }, paymentTransaction: { select: { reference: true, amountMinor: true, currency: true, category: true } } },
    }),
    prisma.amlAlert.count({ where }),
  ]);
  return { items, total, page: filters.page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function listCases(filters: { status?: ComplianceCaseStatus; page: number }) {
  const pageSize = 25;
  const where = filters.status ? { status: filters.status } : { status: { in: ["OPEN", "INVESTIGATING", "PENDING_DECISION"] as ComplianceCaseStatus[] } };
  const [items, total] = await prisma.$transaction([
    prisma.complianceCase.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (filters.page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { email: true, profile: { select: { fullName: true, customerNumber: true } } } }, assignedTo: { select: { name: true } }, _count: { select: { alerts: true } } },
    }),
    prisma.complianceCase.count({ where }),
  ]);
  return { items, total, page: filters.page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getCaseDetail(id: string) {
  const c = await prisma.complianceCase.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, email: true, phone: true, status: true, profile: true } },
      assignedTo: { select: { id: true, name: true } },
      alerts: { include: { paymentTransaction: { select: { reference: true, amountMinor: true, currency: true, category: true, createdAt: true } } }, orderBy: { createdAt: "desc" } },
      notes: { include: { author: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!c) throw new AppError("NOT_FOUND", "Case not found");
  return c;
}

export async function reviewAlert(actor: Actor, alertId: string, rawInput: z.infer<typeof alertReviewSchema>, context: RequestContext) {
  const input = alertReviewSchema.parse(rawInput); // services validate too, not only the API layer
  return withTransaction(async (tx) => {
    const alert = await tx.amlAlert.findUnique({ where: { id: alertId }, include: { user: { include: { profile: true } } } });
    if (!alert) throw new AppError("NOT_FOUND", "Alert not found");
    if (alert.status !== "OPEN") throw new AppError("INVALID_STATE", "Alert was already reviewed");
    const now = new Date();
    if (input.action === "dismiss") {
      await tx.amlAlert.update({ where: { id: alert.id }, data: { status: "DISMISSED", reviewedById: actor.id, reviewNote: input.note, reviewedAt: now } });
      await refreshCustomerRisk(tx, alert.userId);
      await recordAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.email, action: "aml.alert_dismissed", entityType: "AmlAlert", entityId: alert.id, metadata: { note: input.note, rule: alert.rule }, context });
      return { alertId: alert.id, caseId: null };
    }
    let caseId = input.caseId;
    if (caseId) {
      const existing = await tx.complianceCase.findUnique({ where: { id: caseId } });
      if (!existing || existing.userId !== alert.userId) throw new AppError("VALIDATION_ERROR", "Case not found for this customer");
    } else {
      const created = await tx.complianceCase.create({
        data: {
          reference: generateReference("CASE"),
          userId: alert.userId,
          title: `${alert.rule.replace(/_/g, " ")} — ${alert.user.profile?.customerNumber ?? alert.userId}`,
          summary: input.note,
          riskLevel: alert.severity,
          priority: alert.severity === "HIGH" ? "HIGH" : "NORMAL",
          openedById: actor.id,
          assignedToId: actor.id,
        },
      });
      caseId = created.id;
    }
    await tx.amlAlert.update({ where: { id: alert.id }, data: { status: "ESCALATED", caseId, reviewedById: actor.id, reviewNote: input.note, reviewedAt: now } });
    await recordAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.email, action: "aml.alert_escalated", entityType: "AmlAlert", entityId: alert.id, metadata: { caseId, note: input.note }, context });
    return { alertId: alert.id, caseId };
  });
}

export async function createCase(actor: Actor, rawInput: z.input<typeof caseCreateSchema>, context: RequestContext) {
  const input = caseCreateSchema.parse(rawInput);
  return withTransaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: input.userId } });
    if (!user) throw new AppError("NOT_FOUND", "Customer not found");
    const c = await tx.complianceCase.create({
      data: { reference: generateReference("CASE"), userId: input.userId, title: input.title, summary: input.summary, priority: input.priority, openedById: actor.id, assignedToId: actor.id },
    });
    if (input.alertIds.length) {
      await tx.amlAlert.updateMany({ where: { id: { in: input.alertIds }, userId: input.userId, status: "OPEN" }, data: { status: "ESCALATED", caseId: c.id, reviewedById: actor.id, reviewedAt: new Date() } });
    }
    await recordAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.email, action: "compliance.case_opened", entityType: "ComplianceCase", entityId: c.id, metadata: { title: input.title }, context });
    return c;
  });
}

export async function performCaseAction(actor: Actor, caseId: string, rawAction: CaseAction, context: RequestContext) {
  const action = caseActionSchema.parse(rawAction);
  return withTransaction(async (tx) => {
    const c = await tx.complianceCase.findUnique({ where: { id: caseId } });
    if (!c) throw new AppError("NOT_FOUND", "Case not found");
    const closed = c.status === "CLOSED_NO_ACTION" || c.status === "CLOSED_REPORTED";
    if (closed && action.action !== "note") throw new AppError("INVALID_STATE", "Case is closed");
    const audit = (a: string, metadata: Record<string, unknown> = {}) =>
      recordAudit(tx, { actorType: "ADMIN", actorId: actor.id, actorLabel: actor.email, action: a, entityType: "ComplianceCase", entityId: c.id, metadata, context });

    switch (action.action) {
      case "note":
        await tx.caseNote.create({ data: { caseId: c.id, authorId: actor.id, body: action.body } });
        await audit("compliance.case_note");
        break;
      case "status": {
        if (action.status === "CLOSED_REPORTED" && c.strStatus !== "FILED") throw new AppError("INVALID_STATE", "Record the STR filing before closing as reported");
        if ((action.status === "CLOSED_NO_ACTION" || action.status === "CLOSED_REPORTED") && !action.decisionNote) {
          throw new AppError("VALIDATION_ERROR", "A decision note is required to close a case", { fieldErrors: { decisionNote: ["required"] } });
        }
        const closing = action.status.startsWith("CLOSED");
        await tx.complianceCase.update({ where: { id: c.id }, data: { status: action.status, decisionNote: action.decisionNote ?? c.decisionNote, closedAt: closing ? new Date() : null } });
        await audit("compliance.case_status", { from: c.status, to: action.status, decisionNote: action.decisionNote });
        break;
      }
      case "assign": {
        const assignee = await tx.adminUser.findUnique({ where: { id: action.adminId }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
        const canManage = assignee?.role.permissions.some((rp) => rp.permission.key === "compliance.manage");
        if (!assignee || assignee.status !== "ACTIVE" || !canManage) throw new AppError("VALIDATION_ERROR", "Assignee must be an active compliance administrator");
        await tx.complianceCase.update({ where: { id: c.id }, data: { assignedToId: assignee.id } });
        await audit("compliance.case_assigned", { assigneeId: assignee.id });
        break;
      }
      case "str_draft":
        if (!["NOT_STARTED", "DRAFT"].includes(c.strStatus)) throw new AppError("INVALID_STATE", "The STR can no longer be edited");
        await tx.complianceCase.update({ where: { id: c.id }, data: { strStatus: "DRAFT", strNarrative: action.narrative, strDraftedById: actor.id } });
        await audit("compliance.str_drafted");
        break;
      case "str_submit":
        if (c.strStatus !== "DRAFT" || !c.strNarrative) throw new AppError("INVALID_STATE", "Draft the STR first");
        await tx.complianceCase.update({ where: { id: c.id }, data: { strStatus: "PENDING_APPROVAL", status: "PENDING_DECISION" } });
        await audit("compliance.str_submitted_for_approval");
        break;
      case "str_approve":
        if (!actor.permissions.has("compliance.str.approve")) throw new AppError("FORBIDDEN", "You cannot approve STRs");
        if (c.strStatus !== "PENDING_APPROVAL") throw new AppError("INVALID_STATE", "STR is not awaiting approval");
        if (c.strDraftedById === actor.id) throw new AppError("FORBIDDEN", "Four-eyes rule: the drafter cannot approve the STR");
        await tx.complianceCase.update({ where: { id: c.id }, data: { strStatus: "APPROVED_FOR_FILING", strApprovedById: actor.id } });
        await audit("compliance.str_approved_for_filing");
        break;
      case "str_record_filing":
        if (c.strStatus !== "APPROVED_FOR_FILING") throw new AppError("INVALID_STATE", "STR must be approved before recording its filing");
        await tx.complianceCase.update({
          where: { id: c.id },
          data: { strStatus: "FILED", strExternalReference: action.externalReference, strFiledById: actor.id, strFiledAt: new Date() },
        });
        await audit("compliance.str_filing_recorded", { externalReference: action.externalReference });
        break;
    }
    return tx.complianceCase.findUniqueOrThrow({ where: { id: c.id } });
  });
}
