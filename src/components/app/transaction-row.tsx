import Link from "next/link";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Receipt, Scale, ShoppingBag, Store, Undo2 } from "lucide-react";
import { Money, StatusBadge } from "@/components/ui/display";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";
import type { Locale } from "@/lib/i18n/config";
import { formatDateTime } from "@/lib/i18n/format";
import { cn } from "@/lib/utils";

const ICONS = {
  ONLINE_SHOPPING: ShoppingBag,
  POS_PURCHASE: Store,
  TRANSFER: ArrowLeftRight,
  DEPOSIT: ArrowDownToLine,
  WITHDRAWAL: ArrowUpFromLine,
  FEE: Receipt,
  REFUND: Undo2,
  ADJUSTMENT: Scale,
} as const;

export interface TransactionRowData {
  id: string;
  reference: string;
  category: keyof typeof ICONS;
  direction: "IN" | "OUT";
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" | "REVERSED";
  amountMinor: bigint;
  currency: string;
  merchantName: string | null;
  counterpartyName: string | null;
  description: string | null;
  metadata: unknown;
  createdAt: Date;
}

export function transactionTitle(tx: TransactionRowData, t: Dictionary, locale: Locale): string {
  const counterparty = (tx.metadata as { counterparty?: Record<string, string> } | null)?.counterparty?.[locale];
  return tx.merchantName ?? counterparty ?? tx.counterpartyName ?? t.categories[tx.category];
}

export function TransactionRow({ tx, t, locale, href }: { tx: TransactionRowData; t: Dictionary; locale: Locale; href?: string }) {
  const Icon = ICONS[tx.category] ?? Receipt;
  const failed = tx.status === "FAILED" || tx.status === "REVERSED";
  return (
    <Link href={href ?? `/transactions/${tx.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.02] sm:px-5">
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", tx.direction === "IN" ? "bg-positive-soft text-positive" : "bg-ink-500 text-mist-200")}>
        <Icon aria-hidden className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.95rem] font-medium text-white">{transactionTitle(tx, t, locale)}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-mist-400">
          <span>{t.categories[tx.category]}</span>
          <span aria-hidden className="h-1 w-1 rounded-full bg-mist-600" />
          <span>{formatDateTime(tx.createdAt, locale)}</span>
        </span>
      </span>
      <span className="flex flex-col items-end gap-1">
        <Money
          minor={tx.direction === "OUT" ? -tx.amountMinor : tx.amountMinor}
          currency={tx.currency}
          locale={locale}
          sign="always"
          className={cn("text-[0.95rem] font-semibold", failed ? "text-mist-500 line-through" : tx.direction === "IN" ? "text-positive" : "text-white")}
        />
        {tx.status !== "COMPLETED" && <StatusBadge status={tx.status} label={t.status.transaction[tx.status]} className="px-2 py-0.5" />}
      </span>
    </Link>
  );
}
