import { describe, expect, it } from "vitest";
import { prisma } from "@/database/client";
import { minorToDecimalString } from "@/lib/money";
import { customerCardAction, getSecureCardDetails, requestCard, approveCardRequest, updateCardControls } from "@/modules/cards/card.service";
import { decideKyc, startKycReview } from "@/modules/kyc/kyc.service";
import { runSandboxSimulation } from "@/providers/sandbox/simulator";
import { POST as createDepositRoute } from "@/app/api/v1/deposits/route";
import { POST as cardActionRoute } from "@/app/api/v1/cards/[id]/actions/route";
import { apiRequest, complianceOfficer, createApprovedCustomer, createCustomer, createTestAdmin, ctx, customerCookie, fundWallet, operationsManager, params, submitTestKyc, walletBalance } from "../support/factories";

const noParams = { params: Promise.resolve({}) } as { params: Promise<Record<string, never>> };

describe("KYC workflow", () => {
  it("keeps money features locked until a human approves the application", async () => {
    const customer = await createCustomer();
    const cookie = await customerCookie(customer.id);
    const blocked = await createDepositRoute(apiRequest("/api/v1/deposits", { body: { currency: "IQD", amount: "10000", method: "BANK_TRANSFER" }, cookie, headers: { "idempotency-key": "k-blocked" } }), noParams);
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error.code).toBe("KYC_REQUIRED");

    const app = await submitTestKyc(customer.id);
    expect(app.status).toBe("PENDING");
    // The automated provider check is advisory only and never approves anything.
    await runSandboxSimulation({ action: "kyc_check", kycApplicationId: app.id, result: "CLEAR" }, await operationsManager(), ctx());
    expect((await prisma.customerProfile.findUniqueOrThrow({ where: { userId: customer.id } })).kycStatus).not.toBe("APPROVED");

    const officer = await complianceOfficer();
    await expect(decideKyc({ adminId: officer.id, adminEmail: officer.email, permissions: officer.permissions, applicationId: app.id, decision: "APPROVE", context: ctx() })).rejects.toMatchObject({ code: "INVALID_STATE" });
    await startKycReview({ adminId: officer.id, adminEmail: officer.email, applicationId: app.id, context: ctx() });
    await decideKyc({ adminId: officer.id, adminEmail: officer.email, permissions: officer.permissions, applicationId: app.id, decision: "APPROVE", reason: "Documents verified", context: ctx() });
    expect((await prisma.customerProfile.findUniqueOrThrow({ where: { userId: customer.id } })).kycStatus).toBe("APPROVED");

    const allowed = await createDepositRoute(apiRequest("/api/v1/deposits", { body: { currency: "IQD", amount: "10000", method: "BANK_TRANSFER" }, cookie, headers: { "idempotency-key": "k-allowed" } }), noParams);
    expect(allowed.status).toBe(201);
    expect(await walletBalance(customer.id, "IQD")).toBe(0n);
  });

  it("requires a reason to reject and flags reused identity documents", async () => {
    const officer = await complianceOfficer();
    const first = await createCustomer();
    const second = await createCustomer();
    const doc = `DUP-${Date.now()}`;
    await submitTestKyc(first.id, doc);
    const app2 = await submitTestKyc(second.id, doc);
    const alert = await prisma.amlAlert.findFirst({ where: { userId: second.id, rule: "DUPLICATE_IDENTITY" } });
    expect(alert).not.toBeNull();

    await startKycReview({ adminId: officer.id, adminEmail: officer.email, applicationId: app2.id, context: ctx() });
    await expect(decideKyc({ adminId: officer.id, adminEmail: officer.email, permissions: officer.permissions, applicationId: app2.id, decision: "REJECT", context: ctx() })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    const rejected = await decideKyc({ adminId: officer.id, adminEmail: officer.email, permissions: officer.permissions, applicationId: app2.id, decision: "REJECT", reason: "Document already registered", context: ctx() });
    expect(rejected.status).toBe("REJECTED");
  });

  it("stores the ID number encrypted with only the last four digits readable", async () => {
    const customer = await createCustomer();
    await submitTestKyc(customer.id, "SBXSECRET98765");
    const doc = await prisma.identityDocument.findFirstOrThrow({ where: { userId: customer.id } });
    expect(JSON.stringify(doc)).not.toContain("SBXSECRET98765");
    expect(doc.documentNumberLast4).toBe("8765");
  });
});

describe("card lifecycle", () => {
  it("issues through the sandbox issuer, enforces controls and never exposes card credentials", async () => {
    const customer = await createApprovedCustomer();
    await fundWallet(customer.id, "USD", "100.00");
    const ops = await operationsManager();

    const request = await requestCard({ userId: customer.id, form: "VIRTUAL", network: "VISA", productType: "DEBIT", currency: "USD", idempotencyKey: "card-1", context: ctx() });
    expect(request.status).toBe("REQUESTED");
    await approveCardRequest({ adminId: ops.id, adminEmail: ops.email, requestId: request.id, context: ctx() });
    await runSandboxSimulation({ action: "card_issue", cardRequestId: request.id, outcome: "ISSUED" }, ops, ctx());
    const card = await prisma.card.findUniqueOrThrow({ where: { id: request.cardId! } });
    expect(card.status).toBe("ACTIVE");
    expect(card.last4).toMatch(/^\d{4}$/);
    const serialized = JSON.stringify(card);
    expect(serialized).not.toMatch(/\b\d{13,19}\b/);
    expect(Object.keys(card).some((k) => /pan|cvv|cvc/i.test(k))).toBe(false);
    const details = await getSecureCardDetails(customer.id, card.id);
    expect(details).toMatchObject({ type: "unavailable" });

    const balanceAfterFee = await walletBalance(customer.id, "USD");
    const purchase = async (amount: string, merchantCountry = "IQ") =>
      (await runSandboxSimulation({ action: "card_purchase", cardId: card.id, amount, merchantName: "Test Shop", channel: "ONLINE", merchantCountry, settle: true }, ops, ctx()))[0] as { decision: string; reason?: string };

    expect(await purchase("10.00")).toMatchObject({ decision: "APPROVED" });
    expect(await walletBalance(customer.id, "USD")).toBe(balanceAfterFee - 1000n);

    expect(await purchase("5.00", "AE")).toMatchObject({ decision: "DECLINED", reason: "INTERNATIONAL_DISABLED" });
    await updateCardControls(customer.id, card.id, { internationalPaymentsEnabled: true }, ctx());
    expect(await purchase("5.00", "AE")).toMatchObject({ decision: "APPROVED" });

    await customerCardAction(customer.id, card.id, { action: "freeze" }, ctx());
    expect(await purchase("1.00")).toMatchObject({ decision: "DECLINED", reason: "CARD_NOT_ACTIVE" });
    await customerCardAction(customer.id, card.id, { action: "unfreeze" }, ctx());

    expect(await purchase("2600.00")).toMatchObject({ decision: "DECLINED", reason: "LIMIT_PER_TRANSACTION" });
    const remaining = await walletBalance(customer.id, "USD");
    expect(await purchase(minorToDecimalString(remaining + 100n, "USD"))).toMatchObject({ decision: "DECLINED", reason: "INSUFFICIENT_FUNDS" });
    expect(await walletBalance(customer.id, "USD")).toBe(remaining);
  });

  it("reverses a pending authorization and releases the hold", async () => {
    const customer = await createApprovedCustomer();
    await fundWallet(customer.id, "USD", "50.00");
    const ops = await operationsManager();
    const request = await requestCard({ userId: customer.id, form: "VIRTUAL", network: "MASTERCARD", productType: "PREPAID", currency: "USD", idempotencyKey: "card-rev", context: ctx() });
    await approveCardRequest({ adminId: ops.id, adminEmail: ops.email, requestId: request.id, context: ctx() });
    await runSandboxSimulation({ action: "card_issue", cardRequestId: request.id, outcome: "ISSUED" }, ops, ctx());
    const before = await walletBalance(customer.id, "USD");
    await runSandboxSimulation({ action: "card_purchase", cardId: request.cardId!, amount: "12.00", merchantName: "Hold Shop", channel: "POS", merchantCountry: "IQ", settle: false }, ops, ctx());
    expect(await walletBalance(customer.id, "USD")).toBe(before - 1200n);
    const pending = await prisma.paymentTransaction.findFirstOrThrow({ where: { cardId: request.cardId!, status: "PENDING" } });
    await runSandboxSimulation({ action: "card_reversal", paymentTransactionId: pending.id }, ops, ctx());
    expect(await walletBalance(customer.id, "USD")).toBe(before);
    expect((await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("REVERSED");
  });

  it("lets only the card owner act on a card", async () => {
    const owner = await createApprovedCustomer();
    const other = await createApprovedCustomer();
    await fundWallet(owner.id, "USD", "20.00");
    const request = await requestCard({ userId: owner.id, form: "VIRTUAL", network: "VISA", productType: "DEBIT", currency: "USD", idempotencyKey: "card-own", context: ctx() });
    const res = await cardActionRoute(apiRequest(`/api/v1/cards/${request.cardId}/actions`, { body: { action: "freeze" }, cookie: await customerCookie(other.id) }), params({ id: request.cardId! }));
    expect(res.status).toBe(404);
  });

  it("does not let support staff approve card requests", async () => {
    const support = await createTestAdmin("CUSTOMER_SUPPORT");
    expect(support.permissions.has("cards.manage")).toBe(false);
  });
});
