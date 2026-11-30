"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, Notice, StatusBadge } from "@/components/ui/display";
import { apiRequest, errorText } from "@/components/client/api";
import { fmt } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";
import { formatDateTime } from "@/lib/i18n/format";

interface ReconciliationResult {
  checkedAt: string;
  provider: string;
  checked: number;
  matched: number;
  mismatches: Array<{ reference: string; category: string; ours: string; provider: string; providerReference: string }>;
}

/** Runs provider reconciliation on demand and shows the mismatches. Read-only: it never changes balances. */
export function ReconciliationPanel() {
  const { t, locale } = useI18n();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ReconciliationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const l = t.admin.ledger;

  async function run() {
    setPending(true);
    setError(null);
    try {
      setResult(await apiRequest<ReconciliationResult>("/api/v1/admin/ledger/reconciliation", { method: "POST", body: {} }));
    } catch (e) {
      setError(errorText(t, locale, e));
    } finally {
      setPending(false);
    }
  }

  const statusLabel = (s: string) => (t.status.transaction as Record<string, string>)[s] ?? s;
  return (
    <div className="space-y-4 p-5">
      <p className="text-sm text-mist-300">{l.reconciliationLead}</p>
      <Button type="button" variant="secondary" loading={pending} onClick={run}>
        {l.runReconciliation}
      </Button>
      {error && <Notice tone="negative">{error}</Notice>}
      {result && (
        <div className="space-y-3">
          <Notice tone={result.mismatches.length ? "caution" : "positive"} title={fmt(l.matched, { matched: result.matched, checked: result.checked })}>
            {fmt(l.checkedAt, { time: formatDateTime(result.checkedAt, locale) })}
          </Notice>
          {result.mismatches.length > 0 ? (
            <DataTable
              rows={result.mismatches}
              rowKey={(m) => m.reference}
              empty={l.noMismatches}
              columns={[
                { key: "ref", header: t.common.reference, cell: (m) => <span dir="ltr" className="num">{m.reference}</span> },
                { key: "cat", header: t.common.type, cell: (m) => (t.categories as Record<string, string>)[m.category] ?? m.category },
                { key: "ours", header: l.ours, cell: (m) => <StatusBadge status={m.ours} label={statusLabel(m.ours)} /> },
                { key: "prov", header: l.provider, cell: (m) => <StatusBadge status={m.provider} label={statusLabel(m.provider)} /> },
              ]}
            />
          ) : (
            <p className="text-sm text-mist-400">{l.noMismatches}</p>
          )}
        </div>
      )}
    </div>
  );
}

interface ChainResult {
  ok: boolean;
  checked: number;
  brokenAtId?: string;
  reason?: string;
}

/** Recomputes the audit hash chain on the server and reports the outcome. */
export function AuditChainVerifier() {
  const { t, locale } = useI18n();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ChainResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function verify() {
    setPending(true);
    setError(null);
    try {
      setResult(await apiRequest<ChainResult>("/api/v1/admin/audit-logs/verify", { method: "POST", body: {} }));
    } catch (e) {
      setError(errorText(t, locale, e));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <Button type="button" variant="secondary" loading={pending} onClick={verify}>
        <ShieldCheck aria-hidden className="h-4 w-4" />
        {t.admin.audit.verify}
      </Button>
      {error && <span role="alert" className="text-sm text-negative">{error}</span>}
      {result && (
        <span role="status" className={result.ok ? "text-sm text-positive" : "text-sm text-negative"}>
          {result.ok ? fmt(t.admin.audit.chainOk, { count: result.checked }) : fmt(t.admin.audit.chainBroken, { id: result.brokenAtId ?? "?", reason: result.reason ?? "" })}
        </span>
      )}
    </div>
  );
}
