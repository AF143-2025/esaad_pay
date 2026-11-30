import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoneyParts, CURRENCIES, type CurrencyCode } from "@/lib/money";
import type { Locale } from "@/lib/i18n/config";

/* ───────────── Surfaces ───────────── */

export function Panel({ children, className, as: Tag = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" | "aside" }) {
  return <Tag className={cn("rounded-2xl border border-white/[0.06] bg-ink-700", className)}>{children}</Tag>;
}

export function PanelHeader({ title, action, description }: { title: ReactNode; action?: ReactNode; description?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
      <div>
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-mist-400">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, lead, actions, back }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        {back && (
          <Link href={back.href} className="mb-3 inline-flex items-center gap-1 text-sm text-mist-400 hover:text-white">
            <ChevronLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />
            {back.label}
          </Link>
        )}
        <h1 className="font-display text-[1.7rem] font-semibold leading-tight text-white sm:text-[2rem]">{title}</h1>
        {lead && <p className="mt-2 text-[0.95rem] leading-relaxed text-mist-300">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

/* ───────────── Status ───────────── */

export type Tone = "positive" | "caution" | "negative" | "info" | "neutral" | "gold";

const TONE_BY_STATUS: Record<string, Tone> = {
  COMPLETED: "positive", ACTIVE: "positive", APPROVED: "positive", ISSUED: "positive", DELIVERED: "positive", RESOLVED: "positive",
  EXECUTED: "positive", PROCESSED: "positive", FILED: "positive", LOW: "positive", CLOSED_NO_ACTION: "neutral",
  PENDING: "caution", PROCESSING: "caution", UNDER_REVIEW: "caution", REQUESTED: "caution", SUBMITTED: "caution",
  PENDING_APPROVAL: "caution", AWAITING_ACTIVATION: "caution", WAITING_FOR_CUSTOMER: "caution", IN_PROGRESS: "caution",
  SHIPPED: "info", OUT_FOR_DELIVERY: "info", PREPARING: "info", ADDITIONAL_INFO_REQUIRED: "caution", MEDIUM: "caution",
  OPEN: "caution", DRAFT: "neutral", INVESTIGATING: "caution", PENDING_DECISION: "caution", APPROVED_FOR_FILING: "info",
  PENDING_VERIFICATION: "caution", ESCALATED: "info", RECEIVED: "info",
  FAILED: "negative", REJECTED: "negative", BLOCKED: "negative", SUSPENDED: "negative", HIGH: "negative", RETURNED: "negative",
  FROZEN: "info", REVERSED: "neutral", CANCELLED: "neutral", EXPIRED: "neutral", CLOSED: "neutral", DISMISSED: "neutral",
  NOT_SUBMITTED: "neutral", NOT_STARTED: "neutral", DISABLED: "neutral", CLOSED_REPORTED: "neutral", IGNORED: "neutral",
};

const TONE_CLASSES: Record<Tone, string> = {
  positive: "bg-positive-soft text-positive",
  caution: "bg-caution-soft text-caution",
  negative: "bg-negative-soft text-negative",
  info: "bg-informative-soft text-informative",
  neutral: "bg-white/[0.06] text-mist-300",
  gold: "bg-gold/15 text-gold-200",
};

export function toneFor(status: string): Tone {
  return TONE_BY_STATUS[status] ?? "neutral";
}

export function StatusBadge({ status, label, tone, className }: { status?: string; label: string; tone?: Tone; className?: string }) {
  const t = tone ?? toneFor(status ?? "");
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium", TONE_CLASSES[t], className)}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function Notice({ tone = "info", title, children, action, className }: { tone?: Tone; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const border: Record<Tone, string> = {
    positive: "border-positive/30",
    caution: "border-caution/30",
    negative: "border-negative/30",
    info: "border-informative/25",
    neutral: "border-white/10",
    gold: "border-gold/35",
  };
  return (
    <div role={tone === "negative" ? "alert" : "status"} className={cn("flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-ink-700 px-4 py-3.5", border[tone], className)}>
      <div className="min-w-0 flex-1">
        {title && <p className={cn("text-sm font-semibold", TONE_CLASSES[tone].split(" ")[1])}>{title}</p>}
        {children && <div className="mt-0.5 text-sm leading-relaxed text-mist-300">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-ink-600 text-gold">{icon}</div>}
      <p className="text-[0.95rem] font-medium text-white">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-mist-400">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ───────────── Data ───────────── */

/** Money with bidi isolation and tabular figures. Accepts bigint or integer-string minor units. */
export function Money({
  minor,
  currency,
  locale,
  sign = "auto",
  className,
}: {
  minor: bigint | string;
  currency: CurrencyCode | string;
  locale: Locale;
  sign?: "auto" | "always" | "never";
  className?: string;
}) {
  const value = typeof minor === "bigint" ? minor : BigInt(minor);
  const code = currency as CurrencyCode;
  const { number, sign: s } = formatMoneyParts(value, code, sign);
  const symbol = CURRENCIES[code]?.symbol[locale] ?? code;
  return (
    <bdi className={cn("num whitespace-nowrap", className)}>
      {code === "USD" ? (
        <span dir="ltr">
          {s}${number}
        </span>
      ) : (
        <>
          <span dir="ltr">
            {s}
            {number}
          </span>{" "}
          <span className="text-[0.82em] opacity-80">{symbol}</span>
        </>
      )}
    </bdi>
  );
}

export function DescriptionList({ items, className }: { items: Array<{ label: ReactNode; value: ReactNode }>; className?: string }) {
  return (
    <dl className={cn("divide-y divide-white/[0.06]", className)}>
      {items.map((item, i) => (
        <div key={i} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3">
          <dt className="text-sm text-mist-400">{item.label}</dt>
          <dd className="min-w-0 text-end text-sm font-medium text-white [overflow-wrap:anywhere]">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  align?: "start" | "end";
}

export function DataTable<T>({ columns, rows, empty, rowKey }: { columns: Column<T>[]; rows: T[]; empty: ReactNode; rowKey: (row: T) => string }) {
  if (rows.length === 0) return <div className="px-5 py-10 text-center text-sm text-mist-400">{empty}</div>;
  return (
    <div className="overflow-x-auto">
      {/* Minimum width grows with the column count: narrow tables fit half-width panels, wide ones scroll on phones. */}
      <table className="w-full border-collapse text-sm" style={{ minWidth: `${Math.max(360, columns.length * 120)}px` }}>
        <thead>
          <tr className="border-b border-white/[0.06] text-mist-400">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cn("px-4 py-3 font-medium", c.align === "end" ? "text-end" : "text-start", c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05]">
          {rows.map((row) => (
            <tr key={rowKey(row)} className="text-mist-100 hover:bg-white/[0.02]">
              {columns.map((c) => (
                <td key={c.key} className={cn("px-4 py-3 align-middle", c.align === "end" ? "text-end" : "text-start", c.className)}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pages, hrefFor, labels }: { page: number; pages: number; hrefFor: (page: number) => string; labels: { previous: string; next: string; pageOf: string } }) {
  if (pages <= 1) return null;
  const link = "inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm text-mist-200 hover:bg-white/[0.05]";
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t border-white/[0.06] px-4 py-3">
      {page > 1 ? (
        <Link className={link} href={hrefFor(page - 1)}>
          <ChevronLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />
          {labels.previous}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-xs text-mist-400">{labels.pageOf.replace("{page}", String(page)).replace("{pages}", String(pages))}</span>
      {page < pages ? (
        <Link className={link} href={hrefFor(page + 1)}>
          {labels.next}
          <ChevronRight aria-hidden className="h-4 w-4 rtl:rotate-180" />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

export function Tabs({ items, label }: { items: Array<{ href: string; label: ReactNode; active: boolean }>; label: string }) {
  return (
    <nav aria-label={label} className="flex gap-1 overflow-x-auto rounded-xl bg-ink-800 p-1">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "whitespace-nowrap rounded-lg px-3.5 py-2 text-sm transition-colors",
            item.active ? "bg-ink-500 font-medium text-white" : "text-mist-400 hover:text-white",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function Metric({ label, value, hint, emphasis }: { label: ReactNode; value: ReactNode; hint?: ReactNode; emphasis?: boolean }) {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-ink-700 px-4 py-4">
      <p className="text-[0.8rem] text-mist-400">{label}</p>
      <p className={cn("num mt-1.5 text-xl font-semibold", emphasis ? "text-gold-200" : "text-white")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-mist-500">{hint}</p>}
    </div>
  );
}
