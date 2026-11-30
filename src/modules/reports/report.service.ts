import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/database/client";
import { formatMoney, minorToDecimalString, type CurrencyCode } from "@/lib/money";
import { parseDateOnly } from "@/lib/time";
import { getPaymentProvider } from "@/providers/registry";
import { recordAudit, type RequestContext } from "@/modules/audit/audit.service";

const BAGHDAD_OFFSET_MS = 3 * 3_600_000;

export async function getDashboardMetrics() {
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const [
    totalCustomers,
    verifiedCustomers,
    pendingKyc,
    activeCards,
    pendingCardRequests,
    volume,
    failures,
    liabilities,
    revenue,
    openAlerts,
    openCases,
    pendingApprovals,
    failedWebhooks,
    recentAudit,
  ] = await Promise.all([
    prisma.user.count({ where: { deletedAt: null } }),
    prisma.customerProfile.count({ where: { kycStatus: "APPROVED" } }),
    prisma.kycApplication.count({ where: { status: { in: ["PENDING", "UNDER_REVIEW"] } } }),
    prisma.card.count({ where: { status: "ACTIVE" } }),
    prisma.cardRequest.count({ where: { status: "REQUESTED" } }),
    prisma.paymentTransaction.groupBy({ by: ["currency"], where: { status: "COMPLETED", createdAt: { gte: since30 } }, _sum: { amountMinor: true }, _count: true }),
    prisma.paymentTransaction.count({ where: { status: "FAILED", createdAt: { gte: since30 } } }),
    prisma.ledgerAccount.groupBy({ by: ["currency"], where: { purpose: "CUSTOMER_WALLET" }, _sum: { balanceMinor: true } }),
    prisma.ledgerAccount.findMany({ where: { purpose: "FEE_REVENUE" }, select: { currency: true, balanceMinor: true } }),
    prisma.amlAlert.count({ where: { status: "OPEN" } }),
    prisma.complianceCase.count({ where: { status: { in: ["OPEN", "INVESTIGATING", "PENDING_DECISION"] } } }),
    prisma.approvalRequest.count({ where: { status: "PENDING" } }),
    prisma.webhookEvent.count({ where: { status: "FAILED" } }),
    prisma.auditLog.findMany({ orderBy: { id: "desc" }, take: 8 }),
  ]);
  const daily = await prisma.$queryRaw<Array<{ day: Date; currency: string; total: bigint; count: bigint }>>`
    SELECT date_trunc('day', "createdAt" + interval '3 hours') AS "day", "currency"::text AS "currency",
      SUM("amountMinor")::bigint AS "total", COUNT(*)::bigint AS "count"
    FROM "payment_transactions"
    WHERE "status" = 'COMPLETED' AND "createdAt" >= now() - interval '14 days'
    GROUP BY 1, 2 ORDER BY 1`;
  const byCurrency = <T,>(rows: Array<{ currency: string } & T>) => Object.fromEntries(rows.map((r) => [r.currency, r]));
  return {
    totalCustomers,
    verifiedCustomers,
    pendingKyc,
    activeCards,
    pendingCardRequests,
    volume30d: byCurrency(volume.map((v) => ({ currency: v.currency, amountMinor: v._sum.amountMinor ?? 0n, count: v._count }))),
    failures30d: failures,
    walletLiabilities: byCurrency(liabilities.map((l) => ({ currency: l.currency, amountMinor: l._sum.balanceMinor ?? 0n }))),
    revenue: byCurrency(revenue.map((r) => ({ currency: r.currency, amountMinor: r.balanceMinor }))),
    openAlerts,
    openCases,
    pendingApprovals,
    failedWebhooks,
    daily: daily.map((d) => ({ day: d.day.toISOString().slice(0, 10), currency: d.currency, totalMinor: BigInt(d.total), count: Number(d.count) })),
    recentAudit,
  };
}

export const REPORT_TYPES = ["deposits", "withdrawals", "fees", "refunds", "daily", "monthly"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const reportQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  currency: z.enum(["IQD", "USD"]).optional(),
});

export interface ReportResult {
  type: ReportType;
  columns: string[];
  rows: string[][];
  /** `key` lets the UI translate the label; `label` is the English text used in CSV/API output. */
  summary: Array<{ key: "rows" | "transactions" | "completedTotal"; currency?: string; label: string; value: string }>;
}

function range(from?: string, to?: string) {
  const f = from ? parseDateOnly(from) : new Date(Date.now() - 30 * 86_400_000);
  const t = to ? parseDateOnly(to) : new Date();
  const gte = new Date((f ?? new Date()).getTime() - (from ? BAGHDAD_OFFSET_MS : 0));
  const lt = to && t ? new Date(t.getTime() + 86_400_000 - BAGHDAD_OFFSET_MS) : new Date(Date.now() + 60_000);
  return { gte, lt };
}

export async function getReport(type: ReportType, query: z.infer<typeof reportQuerySchema>): Promise<ReportResult> {
  const createdAt = range(query.from, query.to);
  const currencyFilter = query.currency ? { currency: query.currency } : {};
  const money = (minor: bigint, currency: string) => minorToDecimalString(minor, currency as CurrencyCode);

  if (type === "daily" || type === "monthly") {
    const unit = type === "daily" ? "day" : "month";
    const rows = await prisma.$queryRawUnsafe<Array<{ period: Date; currency: string; category: string; status: string; count: bigint; total: bigint; fees: bigint }>>(
      `SELECT date_trunc('${unit}', "createdAt" + interval '3 hours') AS "period", "currency"::text AS "currency", "category"::text AS "category", "status"::text AS "status",
        COUNT(*)::bigint AS "count", SUM("amountMinor")::bigint AS "total", SUM("feeMinor")::bigint AS "fees"
       FROM "payment_transactions" WHERE "createdAt" >= $1 AND "createdAt" < $2 ${query.currency ? `AND "currency"::text = $3` : ""}
       GROUP BY 1,2,3,4 ORDER BY 1 DESC, 2, 3`,
      createdAt.gte,
      createdAt.lt,
      ...(query.currency ? [query.currency] : []),
    );
    return {
      type,
      columns: ["Period", "Currency", "Category", "Status", "Count", "Amount", "Fees"],
      rows: rows.map((r) => [
        r.period.toISOString().slice(0, type === "daily" ? 10 : 7),
        r.currency,
        r.category,
        r.status,
        String(r.count),
        money(BigInt(r.total), r.currency),
        money(BigInt(r.fees), r.currency),
      ]),
      summary: [{ key: "rows", label: "Rows", value: String(rows.length) }],
    };
  }

  const where: Prisma.PaymentTransactionWhereInput =
    type === "deposits"
      ? { category: "DEPOSIT", createdAt, ...currencyFilter }
      : type === "withdrawals"
        ? { category: "WITHDRAWAL", createdAt, ...currencyFilter }
        : type === "refunds"
          ? { category: "REFUND", createdAt, ...currencyFilter }
          : { OR: [{ category: "FEE" }, { feeMinor: { gt: 0n } }], status: "COMPLETED", createdAt, ...currencyFilter };
  const items = await prisma.paymentTransaction.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 5000,
    include: { user: { select: { profile: { select: { customerNumber: true } } } } },
  });
  const totals = new Map<string, bigint>();
  for (const i of items) {
    const value = type === "fees" ? (i.category === "FEE" ? i.amountMinor : i.feeMinor) : i.amountMinor;
    if (i.status === "COMPLETED") totals.set(i.currency, (totals.get(i.currency) ?? 0n) + value);
  }
  return {
    type,
    columns: ["Date", "Reference", "Customer", "Category", "Status", "Currency", type === "fees" ? "Fee" : "Amount", "Provider reference"],
    rows: items.map((i) => [
      i.createdAt.toISOString(),
      i.reference,
      i.user.profile?.customerNumber ?? "",
      i.category,
      i.status,
      i.currency,
      money(type === "fees" ? (i.category === "FEE" ? i.amountMinor : i.feeMinor) : i.amountMinor, i.currency),
      i.providerReference ?? "",
    ]),
    summary: [
      { key: "transactions" as const, label: "Transactions", value: String(items.length) },
      ...[...totals.entries()].map(([currency, total]) => ({ key: "completedTotal" as const, currency, label: `Completed total ${currency}`, value: formatMoney(total, currency as CurrencyCode) })),
    ],
  };
}

/** CSV with UTF-8 BOM (Excel-friendly for Arabic) and formula-injection protection. */
export function toCsv(columns: string[], rows: string[][]): string {
  const cell = (v: string) => {
    let value = v ?? "";
    if (/^[=+\-@\t\r]/.test(value)) value = `'${value}`;
    return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  };
  return `﻿${[columns, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** Compares ESAAD PAY transaction status with the provider's view for provider-tracked operations. */
export async function runReconciliation(admin: { id: string; email: string }, context: RequestContext) {
  const provider = getPaymentProvider();
  const candidates = await prisma.paymentTransaction.findMany({
    where: { category: { in: ["DEPOSIT", "WITHDRAWAL"] }, providerReference: { not: null }, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
    orderBy: { createdAt: "desc" },
    take: 1000,
    select: { id: true, reference: true, category: true, status: true, amountMinor: true, currency: true, providerReference: true },
  });
  const equivalent = (ours: string, theirs: string) =>
    ours === theirs || ((ours === "PENDING" || ours === "PROCESSING") && (theirs === "PENDING" || theirs === "PROCESSING"));
  const mismatches: Array<{ reference: string; category: string; ours: string; provider: string; providerReference: string }> = [];
  for (const c of candidates) {
    const status = await provider.transactions.getTransactionStatus(c.providerReference!);
    if (!equivalent(c.status, status.status)) {
      mismatches.push({ reference: c.reference, category: c.category, ours: c.status, provider: status.status, providerReference: c.providerReference! });
    }
  }
  const result = { checkedAt: new Date().toISOString(), provider: provider.name, checked: candidates.length, matched: candidates.length - mismatches.length, mismatches };
  await recordAudit(prisma, { actorType: "ADMIN", actorId: admin.id, actorLabel: admin.email, action: "reconciliation.run", entityType: "Reconciliation", metadata: { checked: result.checked, mismatches: mismatches.length }, context });
  return result;
}
