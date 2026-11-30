import { apiRoute } from "@/lib/http/api";
import { isSandboxMode } from "@/lib/env";
import { isLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { dictionaryFor } from "@/lib/i18n/dictionaries";
import { formatDateTime } from "@/lib/i18n/format";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { requireCustomer } from "@/modules/auth/session.service";
import { getTransactionDetail, renderReceiptHtml } from "@/modules/transactions/transaction.service";

/** GET /api/v1/transactions/:id/receipt — downloadable, printable bilingual HTML receipt. */
export const GET = apiRoute<{ id: string }>(async (req, { params }) => {
  const { user } = await requireCustomer(req);
  const requested = req.nextUrl.searchParams.get("locale") ?? req.cookies.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(requested) ? requested : "ar";
  const t = dictionaryFor(locale);
  const tx = await getTransactionDetail(params.id, { userId: user.id });
  const currency = tx.currency as CurrencyCode;
  const counterparty = (tx.metadata as { counterparty?: Record<string, string> } | null)?.counterparty?.[locale] ?? tx.counterpartyName ?? tx.merchantName;
  const rows: Array<[string, string]> = [
    [t.transactions.id, tx.reference],
    [t.common.date, formatDateTime(tx.createdAt, locale)],
    [t.common.type, `${t.categories[tx.category]} — ${t.transactions.direction[tx.direction]}`],
    [t.common.amount, formatMoney(tx.amountMinor, currency, locale)],
    [t.common.fee, formatMoney(tx.feeMinor, currency, locale)],
    [t.common.currency, currency],
    [t.common.status, t.status.transaction[tx.status]],
  ];
  if (counterparty) rows.push([tx.merchantName ? t.common.merchant : t.transactions.counterparty, counterparty]);
  if (tx.card?.last4) rows.push([t.transactions.card, `•••• ${tx.card.last4}`]);
  if (tx.providerReference) rows.push([t.transactions.providerReference, tx.providerReference]);
  if (tx.completedAt) rows.push([t.transactions.completedAt, formatDateTime(tx.completedAt, locale)]);
  if (tx.failureReason) rows.push([t.transactions.failureReason, t.declineReasons[tx.failureReason as keyof typeof t.declineReasons] ?? tx.failureReason]);

  const html = renderReceiptHtml(
    tx,
    {
      title: t.transactions.receiptTitle,
      statusLabel: t.status.transaction[tx.status],
      rows,
      footer: t.transactions.receiptFooter,
      sandbox: isSandboxMode() ? t.transactions.sandboxReceipt : undefined,
    },
    locale,
  );
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-disposition": `attachment; filename="receipt-${tx.reference}.html"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
});
