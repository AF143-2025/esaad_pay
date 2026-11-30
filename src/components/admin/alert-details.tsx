import Link from "next/link";
import { Money } from "@/components/ui/display";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";
import type { Locale } from "@/lib/i18n/config";

const SHOWN = ["thresholdMinor", "count", "windowMinutes", "transactionsNearThreshold", "windowHours", "accountAgeDays", "otherCustomerId"] as const;

/** Renders the rule-specific risk indicators stored on an AML alert. */
export function AlertDetails({ details, t, locale }: { details: unknown; t: Dictionary; locale: Locale }) {
  const d = (details && typeof details === "object" ? details : {}) as Record<string, unknown>;
  const currency = typeof d.currency === "string" ? d.currency : undefined;
  const rows = SHOWN.filter((k) => d[k] !== undefined && d[k] !== null);
  if (rows.length === 0) return <span className="text-mist-500">{t.common.none}</span>;
  return (
    <ul className="space-y-0.5 text-xs text-mist-300">
      {rows.map((k) => (
        <li key={k}>
          <span className="text-mist-500">{t.admin.compliance.detailLabels[k] ?? k}: </span>
          {k === "thresholdMinor" && currency ? (
            <Money minor={String(d[k])} currency={currency} locale={locale} />
          ) : k === "otherCustomerId" ? (
            <Link href={`/admin/customers/${String(d[k])}`} className="text-gold-200 hover:text-gold">{t.admin.open}</Link>
          ) : (
            <span className="num">{String(d[k])}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
