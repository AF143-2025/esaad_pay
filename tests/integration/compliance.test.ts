import { describe, expect, it } from "vitest";
import { prisma } from "@/database/client";
import { createCase, performCaseAction, reviewAlert } from "@/modules/compliance/case.service";
import { createApprovedCustomer, createTestAdmin, ctx, fundWallet } from "../support/factories";

describe("AML monitoring and STR workflow", () => {
  it("raises an alert for large transactions and never takes automatic action", async () => {
    const customer = await createApprovedCustomer();
    await fundWallet(customer.id, "USD", "7000.00"); // above the sample USD 6,000 threshold
    const alerts = await prisma.amlAlert.findMany({ where: { userId: customer.id } });
    expect(alerts.map((a) => a.rule)).toContain("LARGE_TRANSACTION");
    expect(alerts.every((a) => a.status === "OPEN")).toBe(true);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: customer.id } });
    expect(user.status).toBe("ACTIVE");
    expect(await prisma.complianceCase.count({ where: { userId: customer.id } })).toBe(0);
  });

  it("requires a second officer to approve an STR and only records the manual filing", async () => {
    const drafter = await createTestAdmin("COMPLIANCE_OFFICER");
    const approver = await createTestAdmin("COMPLIANCE_OFFICER");
    const support = await createTestAdmin("CUSTOMER_SUPPORT");
    const customer = await createApprovedCustomer();
    await fundWallet(customer.id, "USD", "6500.00");
    const alert = await prisma.amlAlert.findFirstOrThrow({ where: { userId: customer.id, rule: "LARGE_TRANSACTION" } });

    await expect(reviewAlert(drafter, alert.id, { action: "dismiss", note: "short" }, ctx())).rejects.toBeTruthy();
    expect((await prisma.amlAlert.findUniqueOrThrow({ where: { id: alert.id } })).status).toBe("OPEN");
    const escalated = await reviewAlert(drafter, alert.id, { action: "escalate", note: "Large cash-in without stated source of funds" }, ctx());
    expect(escalated.caseId).toBeTruthy();
    const caseId = escalated.caseId!;

    await performCaseAction(drafter, caseId, { action: "str_draft", narrative: "Customer deposited USD 6,500 shortly after onboarding with no stated source of funds." }, ctx());
    await performCaseAction(drafter, caseId, { action: "str_submit" }, ctx());
    await expect(performCaseAction(drafter, caseId, { action: "str_approve" }, ctx())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(performCaseAction(support, caseId, { action: "str_approve" }, ctx())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(performCaseAction(drafter, caseId, { action: "status", status: "CLOSED_REPORTED", decisionNote: "Too early" }, ctx())).rejects.toMatchObject({ code: "INVALID_STATE" });

    await performCaseAction(approver, caseId, { action: "str_approve" }, ctx());
    let c = await prisma.complianceCase.findUniqueOrThrow({ where: { id: caseId } });
    expect(c.strStatus).toBe("APPROVED_FOR_FILING");
    expect(c.strFiledAt).toBeNull();

    await performCaseAction(drafter, caseId, { action: "str_record_filing", externalReference: "AUTH-REF-0001" }, ctx());
    c = await prisma.complianceCase.findUniqueOrThrow({ where: { id: caseId } });
    expect(c.strStatus).toBe("FILED");
    expect(c.strExternalReference).toBe("AUTH-REF-0001");
    await performCaseAction(drafter, caseId, { action: "status", status: "CLOSED_REPORTED", decisionNote: "Filed by the MLRO" }, ctx());
    const actions = (await prisma.auditLog.findMany({ where: { entityId: caseId }, orderBy: { id: "asc" } })).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["compliance.str_drafted", "compliance.str_approved_for_filing", "compliance.case_status"]));
  });

  it("requires a decision note to close a case", async () => {
    const officer = await createTestAdmin("COMPLIANCE_OFFICER");
    const customer = await createApprovedCustomer();
    const c = await createCase(officer, { userId: customer.id, title: "Manual review", priority: "NORMAL", alertIds: [] }, ctx());
    await expect(performCaseAction(officer, c.id, { action: "status", status: "CLOSED_NO_ACTION" }, ctx())).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await performCaseAction(officer, c.id, { action: "status", status: "CLOSED_NO_ACTION", decisionNote: "Activity explained by payroll" }, ctx());
    await expect(performCaseAction(officer, c.id, { action: "assign", adminId: officer.id }, ctx())).rejects.toMatchObject({ code: "INVALID_STATE" });
  });
});
