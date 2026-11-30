import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/database/client";
import { generateReference } from "@/lib/ids";
import { checkLedgerIntegrity, getSystemAccountId } from "@/modules/ledger/ledger.service";
import { recordAudit, verifyAuditChain } from "@/modules/audit/audit.service";
import { createApprovedCustomer, fundWallet, walletBalance } from "../support/factories";

/**
 * Database-level guarantees: these hold even if application code were buggy, because they are
 * enforced by PostgreSQL triggers and constraints created in the ledger_integrity migration.
 */
describe("ledger integrity (database level)", () => {
  it("keeps ledger entries, ledger transactions and audit logs append-only", async () => {
    const customer = await createApprovedCustomer();
    await fundWallet(customer.id, "IQD", "50000");
    const entry = await prisma.ledgerEntry.findFirstOrThrow({ orderBy: { createdAt: "desc" } });

    await expect(prisma.$executeRaw`UPDATE "ledger_entries" SET "amountMinor" = 1 WHERE "id" = ${entry.id}`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM "ledger_entries" WHERE "id" = ${entry.id}`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`UPDATE "ledger_transactions" SET "description" = 'x' WHERE "id" = ${entry.ledgerTransactionId}`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`TRUNCATE "ledger_entries"`)).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`UPDATE "audit_logs" SET "action" = 'tampered'`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM "audit_logs"`).rejects.toThrow(/append-only/);
  });

  it("refuses direct balance edits outside a ledger posting", async () => {
    const customer = await createApprovedCustomer();
    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId_currency: { userId: customer.id, currency: "USD" } } });
    await expect(
      prisma.ledgerAccount.update({ where: { id: wallet.ledgerAccountId }, data: { balanceMinor: 1_000_000n } }),
    ).rejects.toThrow(/only change through ledger postings/);
    expect(await walletBalance(customer.id, "USD")).toBe(0n);
  });

  it("rejects unbalanced or single-sided postings at commit time", async () => {
    const debitAccount = await getSystemAccountId(prisma, "SUSPENSE", "IQD");
    const creditAccount = await getSystemAccountId(prisma, "OPERATIONAL_ADJUSTMENTS", "IQD");
    const attempt = (lines: Array<{ accountId: string; direction: "DEBIT" | "CREDIT"; amount: bigint }>) =>
      prisma.$transaction(async (tx) => {
        const lt = await tx.ledgerTransaction.create({
          data: { reference: generateReference("LT"), idempotencyKey: `raw-${Date.now()}-${Math.random()}`, kind: "ADJUSTMENT", currency: "IQD", description: "raw test", createdByType: "SYSTEM" },
        });
        for (const l of lines) {
          await tx.ledgerEntry.create({ data: { ledgerTransactionId: lt.id, ledgerAccountId: l.accountId, direction: l.direction, amountMinor: l.amount, currency: "IQD", balanceAfterMinor: 0n } });
        }
      });
    await expect(attempt([{ accountId: debitAccount, direction: "DEBIT", amount: 1000n }, { accountId: creditAccount, direction: "CREDIT", amount: 999n }])).rejects.toThrow(/not balanced/);
    await expect(attempt([{ accountId: debitAccount, direction: "DEBIT", amount: 1000n }])).rejects.toThrow(/not balanced|at least two/);
  });

  it("rejects entries whose currency differs from the account and non-positive amounts", async () => {
    const iqdAccount = await getSystemAccountId(prisma, "SUSPENSE", "IQD");
    await expect(
      prisma.$transaction(async (tx) => {
        const lt = await tx.ledgerTransaction.create({ data: { reference: generateReference("LT"), idempotencyKey: `raw-cur-${Date.now()}`, kind: "ADJUSTMENT", currency: "USD", description: "raw", createdByType: "SYSTEM" } });
        await tx.ledgerEntry.create({ data: { ledgerTransactionId: lt.id, ledgerAccountId: iqdAccount, direction: "DEBIT", amountMinor: 5n, currency: "USD", balanceAfterMinor: 0n } });
      }),
    ).rejects.toThrow(/currency does not match/);
    await expect(prisma.$executeRaw`INSERT INTO "ledger_entries" ("id","ledgerTransactionId","ledgerAccountId","direction","amountMinor","currency","balanceAfterMinor") VALUES ('x', 'missing', ${iqdAccount}, 'DEBIT', -5, 'IQD', 0)`).rejects.toThrow();
  });

  it("reports a balanced ledger whose cached balances match the entries", async () => {
    const report = await checkLedgerIntegrity();
    expect(report.unbalancedTransactions).toEqual([]);
    expect(report.balanceMismatches).toEqual([]);
    expect(report.totals.every((t) => t.balanced)).toBe(true);
    expect(report.equation.every((e) => e.balanced)).toBe(true);
    expect(report.ok).toBe(true);
  });

  it("hash-chains the audit log and verifies it end to end", async () => {
    await recordAudit(prisma, { actorType: "SYSTEM", action: "test.audit_entry", metadata: { n: 1 } });
    await Promise.all(Array.from({ length: 5 }, (_, i) => recordAudit(prisma, { actorType: "SYSTEM", action: "test.concurrent", metadata: { i } })));
    const result = await verifyAuditChain();
    expect(result.ok).toBe(true);
    expect(result.checked).toBeGreaterThan(5);
  });

  it("stores money as BIGINT columns, never floating point", async () => {
    const columns = await prisma.$queryRaw<Array<{ table_name: string; column_name: string; data_type: string }>>(Prisma.sql`
      SELECT table_name, column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name ILIKE '%minor%'`);
    expect(columns.length).toBeGreaterThan(10);
    for (const c of columns) expect(c.data_type, `${c.table_name}.${c.column_name}`).toBe("bigint");
  });
});
