import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/database/client";
import { AppError } from "@/lib/errors";
import { parseDateOnly } from "@/lib/time";
import { formatMoney, type CurrencyCode } from "@/lib/money";

const CATEGORIES = ["ONLINE_SHOPPING", "POS_PURCHASE", "TRANSFER", "DEPOSIT", "WITHDRAWAL", "FEE", "REFUND", "ADJUSTMENT"] as const;
const STATUSES = ["PENDING", "PROCESSING", "COMPLETED", "FAILED", "REVERSED"] as const;
const BAGHDAD_OFFSET_MS = 3 * 3_600_000;

export const transactionQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  category: z.enum(CATEGORIES).optional(),
  status: z.enum(STATUSES).optional(),
  currency: z.enum(["IQD", "USD"]).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(20),
});
export type TransactionQuery = z.infer<typeof transactionQuerySchema>;

/** Accepts raw searchParams, ignoring empty / invalid values instead of failing the page. */
export function parseTransactionQuery(raw: Record<string, string | string[] | undefined>): TransactionQuery {
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (value) flat[k] = value;
  }
  const result = transactionQuerySchema.safeParse(flat);
  if (result.success) return result.data;
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(flat)) {
    const field = transactionQuerySchema.shape[k as keyof typeof transactionQuerySchema.shape];
    if (field && field.safeParse(v).success) cleaned[k] = v;
  }
  return transactionQuerySchema.parse(cleaned);
}

export function buildTransactionWhere(query: TransactionQuery, scope: { userId?: string }): Prisma.PaymentTransactionWhereInput {
  const where: Prisma.PaymentTransactionWhereInput = {};
  if (scope.userId) where.userId = scope.userId;
  if (query.category) where.category = query.category;
  if (query.status) where.status = query.status;
  if (query.currency) where.currency = query.currency;
  const createdAt: Prisma.DateTimeFilter = {};
  const from = query.from ? parseDateOnly(query.from) : null;
  const to = query.to ? parseDateOnly(query.to) : null;
  if (from) createdAt.gte = new Date(from.getTime() - BAGHDAD_OFFSET_MS);
  if (to) createdAt.lt = new Date(to.getTime() + 86_400_000 - BAGHDAD_OFFSET_MS);
  if (from || to) where.createdAt = createdAt;
  if (query.q) {
    const q = query.q;
    where.OR = [
      { reference: { contains: q, mode: "insensitive" } },
      { merchantName: { contains: q, mode: "insensitive" } },
      { counterpartyName: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
      { providerReference: { contains: q, mode: "insensitive" } },
    ];
  }
  return where;
}

export async function listTransactions(query: TransactionQuery, scope: { userId?: string }) {
  const where = buildTransactionWhere(query, scope);
  const [items, total] = await prisma.$transaction([
    prisma.paymentTransaction.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: {
        card: { select: { id: true, last4: true, network: true } },
        user: scope.userId ? false : { select: { id: true, email: true, profile: { select: { fullName: true, customerNumber: true } } } },
      },
    }),
    prisma.paymentTransaction.count({ where }),
  ]);
  return { items, total, page: query.page, pageSize: query.pageSize, pages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getTransactionDetail(id: string, scope: { userId?: string; includeLedger?: boolean }) {
  const tx = await prisma.paymentTransaction.findFirst({
    where: { id, ...(scope.userId ? { userId: scope.userId } : {}) },
    include: {
      card: { select: { id: true, last4: true, network: true, form: true } },
      transfer: { select: { reference: true, note: true } },
      deposit: { select: { reference: true, method: true, instructions: true, expiresAt: true, providerReference: true } },
      withdrawal: { select: { reference: true, destinationMasked: true } },
      relatedTransaction: { select: { id: true, reference: true, category: true } },
      user: { select: { id: true, email: true, phone: true, profile: { select: { fullName: true, nameAr: true, nameEn: true, customerNumber: true } } } },
      ledgerTransactions: scope.includeLedger
        ? { include: { entries: { include: { ledgerAccount: { select: { code: true, name: true } } } } }, orderBy: { postedAt: "asc" } }
        : false,
    },
  });
  if (!tx) throw new AppError("NOT_FOUND", "Transaction not found");
  return tx;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Self-contained bilingual HTML receipt (Arabic shaping is handled by the browser; print to PDF). */
export function renderReceiptHtml(
  tx: Awaited<ReturnType<typeof getTransactionDetail>>,
  labels: { title: string; statusLabel: string; rows: Array<[string, string]>; footer: string; sandbox?: string },
  locale: "ar" | "en",
): string {
  const dir = locale === "ar" ? "rtl" : "ltr";
  const amount = formatMoney(tx.amountMinor, tx.currency as CurrencyCode, locale);
  const rows = labels.rows.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join("");
  return `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(labels.title)} ${escapeHtml(tx.reference)}</title>
<style>
body{margin:0;background:#f4f5f7;font-family:"IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif;color:#151922}
.r{max-width:560px;margin:32px auto;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.08)}
.h{background:#090B10;color:#fff;padding:24px 28px;display:flex;justify-content:space-between;align-items:center}
.b{font-weight:700;letter-spacing:.08em}.b span{color:#D6B15E}
.a{padding:28px;text-align:center;border-bottom:1px solid #eee}.a .v{font-size:32px;font-weight:700;direction:ltr;unicode-bidi:isolate}
.s{display:inline-block;margin-top:8px;padding:4px 12px;border-radius:999px;background:#F5EACB;color:#7C6028;font-size:13px}
table{width:100%;border-collapse:collapse}th,td{padding:12px 28px;border-bottom:1px solid #f0f0f0;font-size:14px;text-align:start}
th{color:#5E6676;font-weight:500;width:42%}td{font-weight:600;word-break:break-word}
.f{padding:20px 28px;font-size:12px;color:#7E8696;line-height:1.6}.x{background:#FFF4DE;color:#7C6028;padding:10px 28px;font-size:12px;font-weight:700}
@media print{body{background:#fff}.r{box-shadow:none;margin:0 auto}}
</style></head><body><div class="r">
<div class="h"><div class="b">ESAAD <span>PAY</span></div><div>${escapeHtml(labels.title)}</div></div>
${labels.sandbox ? `<div class="x">${escapeHtml(labels.sandbox)}</div>` : ""}
<div class="a"><div class="v">${escapeHtml(amount)}</div><div class="s">${escapeHtml(labels.statusLabel)}</div></div>
<table>${rows}</table><div class="f">${escapeHtml(labels.footer)}</div></div></body></html>`;
}
