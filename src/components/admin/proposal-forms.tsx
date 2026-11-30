import { ApiForm } from "@/components/client/api-form";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";

/** Maker form for a new exchange rate. Rates are typed in from an authorized source and need a checker. */
export function ExchangeRateProposalForm({ t }: { t: Dictionary }) {
  const a = t.admin.approvals;
  return (
    <ApiForm
      endpoint="/api/v1/admin/approvals"
      extra={{ type: "EXCHANGE_RATE" }}
      submitLabel={a.proposeSettings}
      successMessage={a.submitted}
      columns={2}
      fields={[
        { name: "baseCurrency", label: a.baseCurrency, type: "select", required: true, defaultValue: "USD", options: [{ value: "USD", label: "USD" }, { value: "IQD", label: "IQD" }] },
        { name: "quoteCurrency", label: a.quoteCurrency, type: "select", required: true, defaultValue: "IQD", options: [{ value: "IQD", label: "IQD" }, { value: "USD", label: "USD" }] },
        { name: "rate", label: a.rate, required: true, dir: "ltr", inputMode: "decimal" },
        { name: "effectiveAt", label: a.effectiveAt, type: "datetime-local", required: true, isoDate: true, dir: "ltr" },
        { name: "source", label: a.source, required: true, wide: true },
        { name: "reason", label: t.common.reason, type: "textarea", required: true, hint: a.reasonHint, wide: true },
        { name: "externalReference", label: a.externalReference, dir: "ltr", wide: true },
      ]}
    />
  );
}
