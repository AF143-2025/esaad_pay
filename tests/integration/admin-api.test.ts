import { describe, expect, it } from "vitest";
import { prisma } from "@/database/client";
import { GET as ledgerGet } from "@/app/api/v1/admin/ledger/route";
import { GET as approvalsGet, POST as approvalsPost } from "@/app/api/v1/admin/approvals/route";
import { POST as approvalDecide } from "@/app/api/v1/admin/approvals/[id]/route";
import { POST as customerAction } from "@/app/api/v1/admin/customers/[id]/route";
import { GET as auditGet } from "@/app/api/v1/admin/audit-logs/route";
import { POST as auditVerify } from "@/app/api/v1/admin/audit-logs/verify/route";
import { POST as sandboxPost } from "@/app/api/v1/admin/sandbox/route";
import { POST as kycAction } from "@/app/api/v1/admin/kyc/[id]/route";
import { checkLedgerIntegrity } from "@/modules/ledger/ledger.service";
import { adminCookie, apiRequest, createApprovedCustomer, createCustomer, createTestAdmin, customerCookie, fundWallet, json, params, submitTestKyc, walletBalance } from "../support/factories";

const noParams = { params: Promise.resolve({}) } as { params: Promise<Record<string, never>> };

describe("admin RBAC on the API", () => {
  it("requires an administrator session", async () => {
    expect((await ledgerGet(apiRequest("/api/v1/admin/ledger"), noParams)).status).toBe(401);
    const customer = await createCustomer();
    expect((await ledgerGet(apiRequest("/api/v1/admin/ledger", { cookie: await customerCookie(customer.id) }), noParams)).status).toBe(401);
  });

  it("refuses sessions that have not completed MFA", async () => {
    const admin = await createTestAdmin("SUPER_ADMIN");
    const res = await ledgerGet(apiRequest("/api/v1/admin/ledger", { cookie: await adminCookie(admin.id, "PENDING_MFA") }), noParams);
    expect(res.status).toBe(401);
  });

  it("enforces permissions per role", async () => {
    const support = await createTestAdmin("CUSTOMER_SUPPORT");
    const auditor = await createTestAdmin("READ_ONLY_AUDITOR");
    const finance = await createTestAdmin("FINANCE_OFFICER");
    const supportCookie = await adminCookie(support.id);
    const auditorCookie = await adminCookie(auditor.id);

    expect((await ledgerGet(apiRequest("/api/v1/admin/ledger", { cookie: supportCookie }), noParams)).status).toBe(403);
    expect((await ledgerGet(apiRequest("/api/v1/admin/ledger", { cookie: auditorCookie }), noParams)).status).toBe(200);
    expect((await ledgerGet(apiRequest("/api/v1/admin/ledger", { cookie: await adminCookie(finance.id) }), noParams)).status).toBe(200);
    expect((await auditGet(apiRequest("/api/v1/admin/audit-logs", { cookie: supportCookie }), noParams)).status).toBe(403);
    expect((await sandboxPost(apiRequest("/api/v1/admin/sandbox", { body: { action: "kyc_check", kycApplicationId: "x", result: "CLEAR" }, cookie: await adminCookie(finance.id) }), noParams)).status).toBe(403);

    // Read-only auditor cannot make changes.
    const customer = await createCustomer();
    const suspend = await customerAction(apiRequest(`/api/v1/admin/customers/${customer.id}`, { body: { action: "suspend", reason: "Auditor should not be able to do this" }, cookie: auditorCookie }), params({ id: customer.id }));
    expect(suspend.status).toBe(403);
    const app = await submitTestKyc(customer.id);
    const approve = await kycAction(apiRequest(`/api/v1/admin/kyc/${app.id}`, { body: { action: "start_review" }, cookie: supportCookie }), params({ id: app.id }));
    expect(approve.status).toBe(403);
  });

  it("rejects admin mutations without the anti-CSRF header", async () => {
    const admin = await createTestAdmin("SUPER_ADMIN");
    const customer = await createCustomer();
    const res = await customerAction(apiRequest(`/api/v1/admin/customers/${customer.id}`, { body: { action: "suspend", reason: "csrf test reason" }, cookie: await adminCookie(admin.id), csrf: false }), params({ id: customer.id }));
    expect(res.status).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: customer.id } })).status).toBe("ACTIVE");
  });
});

describe("maker-checker", () => {
  it("adjusts a balance only after a second administrator approves", async () => {
    const maker = await createTestAdmin("FINANCE_OFFICER");
    const checker = await createTestAdmin("FINANCE_OFFICER");
    const customer = await createApprovedCustomer();
    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId_currency: { userId: customer.id, currency: "IQD" } } });
    const makerCookie = await adminCookie(maker.id);

    const created = await approvalsPost(
      apiRequest("/api/v1/admin/approvals", { body: { type: "FINANCIAL_ADJUSTMENT", walletId: wallet.id, direction: "CREDIT", amount: "15000", reason: "Correction for partner settlement difference", externalReference: "SBX-RECON-1" }, cookie: makerCookie }),
      noParams,
    );
    const { status, body } = await json<{ data: { id: string; status: string } }>(created);
    expect(status).toBe(201);
    expect(body.data.status).toBe("PENDING");
    expect(await walletBalance(customer.id, "IQD")).toBe(0n);

    const self = await approvalDecide(apiRequest(`/api/v1/admin/approvals/${body.data.id}`, { body: { decision: "APPROVE" }, cookie: makerCookie }), params({ id: body.data.id }));
    expect(self.status).toBe(403);
    expect(await walletBalance(customer.id, "IQD")).toBe(0n);

    const ok = await approvalDecide(apiRequest(`/api/v1/admin/approvals/${body.data.id}`, { body: { decision: "APPROVE", note: "Verified against statement" }, cookie: await adminCookie(checker.id) }), params({ id: body.data.id }));
    expect(ok.status).toBe(200);
    expect(await walletBalance(customer.id, "IQD")).toBe(15_000_000n);
    const posting = await prisma.ledgerTransaction.findFirstOrThrow({ where: { approvalRequestId: body.data.id } });
    expect(posting.kind).toBe("ADJUSTMENT");

    const twice = await approvalDecide(apiRequest(`/api/v1/admin/approvals/${body.data.id}`, { body: { decision: "APPROVE" }, cookie: await adminCookie(checker.id) }), params({ id: body.data.id }));
    expect(twice.status).toBe(409);
    expect(await walletBalance(customer.id, "IQD")).toBe(15_000_000n);
    expect((await checkLedgerIntegrity()).ok).toBe(true);
  });

  it("does not let a debit adjustment push a wallet below zero", async () => {
    const maker = await createTestAdmin("FINANCE_OFFICER");
    const checker = await createTestAdmin("SUPER_ADMIN");
    const customer = await createApprovedCustomer();
    await fundWallet(customer.id, "USD", "5.00");
    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId_currency: { userId: customer.id, currency: "USD" } } });
    const created = await approvalsPost(apiRequest("/api/v1/admin/approvals", { body: { type: "FINANCIAL_ADJUSTMENT", walletId: wallet.id, direction: "DEBIT", amount: "50.00", reason: "Testing the negative balance guard", externalReference: "SBX-NEG" }, cookie: await adminCookie(maker.id) }), noParams);
    const id = (await created.json()).data.id as string;
    await approvalDecide(apiRequest(`/api/v1/admin/approvals/${id}`, { body: { decision: "APPROVE" }, cookie: await adminCookie(checker.id) }), params({ id }));
    expect(await walletBalance(customer.id, "USD")).toBe(500n);
    expect((await prisma.approvalRequest.findUniqueOrThrow({ where: { id } })).status).not.toBe("EXECUTED");
  });

  it("requires checker permission and validates settings proposals", async () => {
    const ops = await createTestAdmin("OPERATIONS_MANAGER");
    const finance = await createTestAdmin("FINANCE_OFFICER");
    const bad = await approvalsPost(apiRequest("/api/v1/admin/approvals", { body: { type: "SETTINGS_CHANGE", key: "transfers", value: { recipientMustBeKycApproved: "yes" }, reason: "Invalid value must be refused" }, cookie: await adminCookie(ops.id) }), noParams);
    expect(bad.status).toBe(422);
    const good = await approvalsPost(apiRequest("/api/v1/admin/approvals", { body: { type: "SETTINGS_CHANGE", key: "transfers", value: { recipientMustBeKycApproved: true }, reason: "Keep KYC required for recipients" }, cookie: await adminCookie(ops.id) }), noParams);
    expect(good.status).toBe(201);
    const id = (await good.json()).data.id as string;
    const opsDecide = await approvalDecide(apiRequest(`/api/v1/admin/approvals/${id}`, { body: { decision: "APPROVE" }, cookie: await adminCookie((await createTestAdmin("OPERATIONS_MANAGER")).id) }), params({ id }));
    expect(opsDecide.status).toBe(403);
    const financeDecide = await approvalDecide(apiRequest(`/api/v1/admin/approvals/${id}`, { body: { decision: "REJECT", note: "Not needed" }, cookie: await adminCookie(finance.id) }), params({ id }));
    expect(financeDecide.status).toBe(200);
    const list = await approvalsGet(apiRequest("/api/v1/admin/approvals?status=REJECTED", { cookie: await adminCookie(finance.id) }), noParams);
    expect((await list.json()).data.items.some((r: { id: string }) => r.id === id)).toBe(true);
  });

  it("refuses exchange rates with invalid values (rates are never invented)", async () => {
    const finance = await createTestAdmin("FINANCE_OFFICER");
    const res = await approvalsPost(apiRequest("/api/v1/admin/approvals", { body: { type: "EXCHANGE_RATE", baseCurrency: "USD", quoteCurrency: "IQD", rate: "-1", source: "Test", effectiveAt: new Date().toISOString(), reason: "Invalid rate must fail" }, cookie: await adminCookie(finance.id) }), noParams);
    expect(res.status).toBe(422);
    expect(await prisma.exchangeRate.count()).toBe(0);
  });
});

describe("audit log", () => {
  it("records administrative actions and verifies the hash chain", async () => {
    const admin = await createTestAdmin("SUPER_ADMIN");
    const customer = await createCustomer();
    const cookie = await adminCookie(admin.id);
    const res = await customerAction(apiRequest(`/api/v1/admin/customers/${customer.id}`, { body: { action: "suspend", reason: "Suspicious activity under review" }, cookie }), params({ id: customer.id }));
    expect(res.status).toBe(200);
    const entry = await prisma.auditLog.findFirst({ where: { actorId: admin.id, entityId: customer.id } });
    expect(entry?.action).toContain("suspend");
    const verify = await auditVerify(apiRequest("/api/v1/admin/audit-logs/verify", { body: {}, cookie }), noParams);
    expect((await verify.json()).data.ok).toBe(true);
  });
});
