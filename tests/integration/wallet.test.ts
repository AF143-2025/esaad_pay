import { describe, expect, it } from "vitest";
import { prisma } from "@/database/client";
import { parseAmountToMinor } from "@/lib/money";
import { createDeposit } from "@/modules/wallet/deposit.service";
import { createTransfer } from "@/modules/wallet/transfer.service";
import { createWithdrawal } from "@/modules/wallet/withdrawal.service";
import { checkLedgerIntegrity } from "@/modules/ledger/ledger.service";
import { runSandboxSimulation } from "@/providers/sandbox/simulator";
import { createApprovedCustomer, ctx, fundWallet, operationsManager, walletBalance } from "../support/factories";

const IQD = (amount: string) => parseAmountToMinor(amount, "IQD");
const VALID_IBAN = "IQ98NBIQ850123456789012";

describe("deposits", () => {
  it("credits the wallet only after the partner confirms, exactly once", async () => {
    const customer = await createApprovedCustomer();
    const deposit = await createDeposit({ userId: customer.id, currency: "IQD", amountMinor: IQD("100000"), method: "BANK_TRANSFER", idempotencyKey: "dep-1" });
    expect(deposit.status).toBe("PENDING");
    expect(await walletBalance(customer.id, "IQD")).toBe(0n);

    const ops = await operationsManager();
    await runSandboxSimulation({ action: "deposit_settle", depositId: deposit.id, outcome: "COMPLETED" }, ops, ctx());
    expect(await walletBalance(customer.id, "IQD")).toBe(IQD("100000"));

    // A second confirmation (different event id, same deposit) must not credit again.
    await runSandboxSimulation({ action: "deposit_settle", depositId: deposit.id, outcome: "COMPLETED" }, ops, ctx());
    expect(await walletBalance(customer.id, "IQD")).toBe(IQD("100000"));
    const tx = await prisma.paymentTransaction.findFirstOrThrow({ where: { depositId: deposit.id } });
    expect(tx.status).toBe("COMPLETED");
  });

  it("returns the same deposit for a repeated idempotency key", async () => {
    const customer = await createApprovedCustomer();
    const a = await createDeposit({ userId: customer.id, currency: "USD", amountMinor: 5000n, method: "BANK_TRANSFER", idempotencyKey: "same-key" });
    const b = await createDeposit({ userId: customer.id, currency: "USD", amountMinor: 5000n, method: "BANK_TRANSFER", idempotencyKey: "same-key" });
    expect(b.id).toBe(a.id);
    expect(await prisma.deposit.count({ where: { userId: customer.id } })).toBe(1);
  });

  it("does not credit a failed deposit", async () => {
    const customer = await createApprovedCustomer();
    const deposit = await createDeposit({ userId: customer.id, currency: "USD", amountMinor: 1000n, method: "BANK_TRANSFER", idempotencyKey: "dep-fail" });
    await runSandboxSimulation({ action: "deposit_settle", depositId: deposit.id, outcome: "FAILED" }, await operationsManager(), ctx());
    expect(await walletBalance(customer.id, "USD")).toBe(0n);
    expect((await prisma.deposit.findUniqueOrThrow({ where: { id: deposit.id } })).status).toBe("FAILED");
  });
});

describe("transfers", () => {
  it("moves money between customers with balanced postings", async () => {
    const sender = await createApprovedCustomer();
    const recipient = await createApprovedCustomer();
    await fundWallet(sender.id, "IQD", "200000");

    const transfer = await createTransfer({ senderUserId: sender.id, recipientPhone: recipient.phone, currency: "IQD", amountMinor: IQD("75000"), idempotencyKey: "t-1" });
    expect(transfer.status).toBe("COMPLETED");
    expect(await walletBalance(sender.id, "IQD")).toBe(IQD("200000") - IQD("75000") - transfer.feeMinor);
    expect(await walletBalance(recipient.id, "IQD")).toBe(IQD("75000"));

    const again = await createTransfer({ senderUserId: sender.id, recipientPhone: recipient.phone, currency: "IQD", amountMinor: IQD("75000"), idempotencyKey: "t-1" });
    expect(again.id).toBe(transfer.id);
    expect(await walletBalance(recipient.id, "IQD")).toBe(IQD("75000"));
    expect((await checkLedgerIntegrity()).ok).toBe(true);
  });

  it("rejects insufficient funds, self-transfers and unknown recipients", async () => {
    const sender = await createApprovedCustomer();
    const recipient = await createApprovedCustomer();
    await fundWallet(sender.id, "USD", "10.00");
    await expect(createTransfer({ senderUserId: sender.id, recipientPhone: recipient.phone, currency: "USD", amountMinor: 5000n, idempotencyKey: "t-big" })).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    await expect(createTransfer({ senderUserId: sender.id, recipientPhone: sender.phone, currency: "USD", amountMinor: 100n, idempotencyKey: "t-self" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(createTransfer({ senderUserId: sender.id, recipientPhone: "+9647999999999", currency: "USD", amountMinor: 100n, idempotencyKey: "t-none" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await walletBalance(sender.id, "USD")).toBe(1000n);
  });

  it("never overdraws under concurrent transfers", async () => {
    const sender = await createApprovedCustomer();
    const recipient = await createApprovedCustomer();
    await fundWallet(sender.id, "USD", "100.00");
    const attempts = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) => createTransfer({ senderUserId: sender.id, recipientPhone: recipient.phone, currency: "USD", amountMinor: 3000n, idempotencyKey: `race-${i}` })),
    );
    const ok = attempts.filter((a) => a.status === "fulfilled").length;
    const fees = await prisma.transfer.aggregate({ where: { senderUserId: sender.id }, _sum: { feeMinor: true, amountMinor: true } });
    const spent = (fees._sum.amountMinor ?? 0n) + (fees._sum.feeMinor ?? 0n);
    expect(ok).toBeLessThanOrEqual(3);
    expect(ok).toBeGreaterThanOrEqual(1);
    expect(await walletBalance(sender.id, "USD")).toBe(10_000n - spent);
    expect(await walletBalance(sender.id, "USD")).toBeGreaterThanOrEqual(0n);
    for (const a of attempts) if (a.status === "rejected") expect((a.reason as { code?: string }).code).toBe("INSUFFICIENT_FUNDS");
    expect((await checkLedgerIntegrity()).ok).toBe(true);
  });
});

describe("withdrawals", () => {
  it("reserves funds immediately, settles on confirmation and releases them on failure", async () => {
    const customer = await createApprovedCustomer();
    await fundWallet(customer.id, "IQD", "500000");
    const ops = await operationsManager();

    const w1 = await createWithdrawal({ userId: customer.id, currency: "IQD", amountMinor: IQD("100000"), bankName: "Sandbox Bank", accountHolder: "Test Customer", iban: VALID_IBAN, idempotencyKey: "w-1" });
    const afterReserve = await walletBalance(customer.id, "IQD");
    expect(afterReserve).toBe(IQD("500000") - IQD("100000") - w1.feeMinor);
    expect(w1.destinationMasked).not.toContain("850123456789");

    await runSandboxSimulation({ action: "withdrawal_settle", withdrawalId: w1.id, outcome: "COMPLETED" }, ops, ctx());
    expect((await prisma.withdrawal.findUniqueOrThrow({ where: { id: w1.id } })).status).toBe("COMPLETED");
    expect(await walletBalance(customer.id, "IQD")).toBe(afterReserve);

    const w2 = await createWithdrawal({ userId: customer.id, currency: "IQD", amountMinor: IQD("50000"), bankName: "Sandbox Bank", accountHolder: "Test Customer", iban: VALID_IBAN, idempotencyKey: "w-2" });
    await runSandboxSimulation({ action: "withdrawal_settle", withdrawalId: w2.id, outcome: "FAILED" }, ops, ctx());
    expect((await prisma.withdrawal.findUniqueOrThrow({ where: { id: w2.id } })).status).toBe("FAILED");
    expect(await walletBalance(customer.id, "IQD")).toBe(afterReserve);
    expect((await checkLedgerIntegrity()).ok).toBe(true);
  });

  it("rejects invalid IBANs and amounts above the balance", async () => {
    const customer = await createApprovedCustomer();
    await fundWallet(customer.id, "IQD", "20000");
    await expect(createWithdrawal({ userId: customer.id, currency: "IQD", amountMinor: IQD("10000"), bankName: "B", accountHolder: "T", iban: "IQ00NBIQ850123456789012", idempotencyKey: "w-bad" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(createWithdrawal({ userId: customer.id, currency: "IQD", amountMinor: IQD("20000"), bankName: "B", accountHolder: "T", iban: VALID_IBAN, idempotencyKey: "w-over" })).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
  });
});
