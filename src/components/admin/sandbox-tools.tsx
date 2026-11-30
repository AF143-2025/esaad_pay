"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { apiRequest, errorText } from "@/components/client/api";
import { ApiForm, type FormFieldDef } from "@/components/client/api-form";
import { toast } from "@/components/client/toast";
import { fmt } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";

const ENDPOINT = "/api/v1/admin/sandbox";
type Result = { type?: string; decision?: string; reason?: string; processed?: boolean; message?: string; error?: string };

/** Turns the webhook outcomes returned by the simulator into one readable line. */
function summarize(t: Dictionary, data: unknown): { text: string; ok: boolean } {
  const results = ((data as { results?: Result[] })?.results ?? []) as Result[];
  const s = t.admin.sandbox;
  for (const r of results) {
    if (r.decision === "DECLINED") {
      const reason = (t.declineReasons as Record<string, string>)[r.reason ?? ""] ?? r.reason ?? "";
      return { text: fmt(s.declined, { reason }), ok: false };
    }
    if (r.processed === false) return { text: fmt(s.notProcessed, { message: r.message ?? r.error ?? "" }), ok: false };
  }
  if (results.some((r) => r.decision === "APPROVED")) return { text: s.approved, ok: true };
  return { text: s.sent, ok: true };
}

export function SandboxButton({ body, label, variant = "secondary" }: { body: Record<string, unknown>; label: string; variant?: ButtonVariant }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function run() {
    setPending(true);
    try {
      const data = await apiRequest(ENDPOINT, { method: "POST", body });
      const { text, ok } = summarize(t, data);
      toast(text, ok ? "success" : "error");
      router.refresh();
    } catch (error) {
      toast(errorText(t, locale, error), "error");
    } finally {
      setPending(false);
    }
  }
  return (
    <Button type="button" size="sm" variant={variant} loading={pending} onClick={run}>
      {label}
    </Button>
  );
}

export function SandboxForm({ extra, fields, submitLabel }: { extra: Record<string, unknown>; fields: FormFieldDef[]; submitLabel: string }) {
  const { t } = useI18n();
  return (
    <ApiForm
      endpoint={ENDPOINT}
      extra={extra}
      fields={fields}
      submitLabel={submitLabel}
      variant="secondary"
      columns={2}
      resetOnSuccess={false}
      onSuccess={(data) => {
        const { text, ok } = summarize(t, data);
        toast(text, ok ? "success" : "error");
      }}
    />
  );
}
