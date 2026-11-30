"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { useI18n } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { apiRequest, newIdempotencyKey, useApiForm } from "./api";
import { ConfirmDialog } from "./dialog";
import { toast } from "./toast";

export interface FormFieldDef {
  name: string;
  label: string;
  type?: "text" | "email" | "password" | "number" | "textarea" | "select" | "date" | "datetime-local" | "hidden" | "checkbox";
  options?: Array<{ value: string; label: string }>;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  hint?: string;
  dir?: "ltr" | "rtl";
  inputMode?: "numeric" | "decimal" | "tel" | "email" | "text";
  /** Parse the textarea value as JSON before sending. */
  json?: boolean;
  /** Convert datetime-local to ISO string. */
  isoDate?: boolean;
  wide?: boolean;
}

/**
 * Generic API-backed form used by admin tools and simple customer forms.
 * Shows field-level validation errors returned by the API and refreshes server data on success.
 */
export function ApiForm({
  endpoint,
  method = "POST",
  fields,
  extra,
  submitLabel,
  successMessage,
  confirm,
  resetOnSuccess = true,
  redirectTo,
  idempotent,
  columns = 1,
  variant = "primary",
  onSuccess,
}: {
  endpoint: string;
  method?: "POST" | "PATCH";
  fields: FormFieldDef[];
  extra?: Record<string, unknown>;
  submitLabel: string;
  successMessage?: string;
  confirm?: { title: string; body?: string };
  resetOnSuccess?: boolean;
  redirectTo?: string;
  idempotent?: boolean;
  columns?: 1 | 2;
  variant?: ButtonVariant;
  onSuccess?: (data: unknown) => void;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const keyRef = useRef(newIdempotencyKey());
  const { pending, submit, message, fieldError } = useApiForm();
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pendingBody = useRef<Record<string, unknown> | null>(null);

  function collect(form: HTMLFormElement): Record<string, unknown> | null {
    const data = new FormData(form);
    const body: Record<string, unknown> = { ...extra };
    const errors: Record<string, string> = {};
    for (const f of fields) {
      if (f.type === "checkbox") {
        body[f.name] = data.get(f.name) === "on";
        continue;
      }
      const raw = String(data.get(f.name) ?? "").trim();
      if (!raw) {
        if (!f.required) continue;
      }
      if (f.json) {
        try {
          body[f.name] = JSON.parse(raw);
        } catch {
          errors[f.name] = "Invalid JSON";
        }
      } else if (f.isoDate && raw) {
        body[f.name] = new Date(raw).toISOString();
      } else {
        body[f.name] = raw;
      }
    }
    setLocalErrors(errors);
    return Object.keys(errors).length ? null : body;
  }

  async function send(body: Record<string, unknown>) {
    const data = await submit(() => apiRequest(endpoint, { method, body, idempotencyKey: idempotent ? keyRef.current : undefined }));
    if (data === undefined) return;
    keyRef.current = newIdempotencyKey();
    setConfirmOpen(false);
    if (successMessage) toast(successMessage);
    if (resetOnSuccess) formRef.current?.reset();
    onSuccess?.(data);
    if (redirectTo) router.push(redirectTo);
    router.refresh();
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = collect(e.currentTarget);
    if (!body) return;
    if (confirm) {
      pendingBody.current = body;
      setConfirmOpen(true);
      return;
    }
    void send(body);
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-4">
      <div className={cn("grid gap-4", columns === 2 && "sm:grid-cols-2")}>
        {fields.map((f) => {
          const id = `${formId}-${f.name}`;
          const error = localErrors[f.name] ?? fieldError(f.name);
          if (f.type === "hidden") return <input key={f.name} type="hidden" name={f.name} defaultValue={f.defaultValue} />;
          if (f.type === "checkbox") return <Checkbox key={f.name} id={id} name={f.name} label={f.label} defaultChecked={f.defaultValue === "true"} error={error} />;
          return (
            <Field key={f.name} label={f.label} htmlFor={id} hint={f.hint} error={error} optionalLabel={f.required ? undefined : t.common.optional} className={cn(f.wide && "sm:col-span-2")}>
              {f.type === "textarea" ? (
                <Textarea id={id} name={f.name} placeholder={f.placeholder} defaultValue={f.defaultValue} dir={f.dir} required={f.required} aria-invalid={!!error} className={f.json ? "min-h-[220px] font-mono text-xs" : undefined} />
              ) : f.type === "select" ? (
                <Select id={id} name={f.name} defaultValue={f.defaultValue} required={f.required} aria-invalid={!!error}>
                  {!f.required && <option value="">—</option>}
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input id={id} name={f.name} type={f.type ?? "text"} placeholder={f.placeholder} defaultValue={f.defaultValue} dir={f.dir} inputMode={f.inputMode} required={f.required} aria-invalid={!!error} />
              )}
            </Field>
          );
        })}
      </div>
      {message && (
        <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">
          {message}
        </p>
      )}
      <Button type="submit" variant={variant} loading={pending && !confirmOpen}>
        {submitLabel}
      </Button>
      {confirm && (
        <ConfirmDialog
          open={confirmOpen}
          title={confirm.title}
          body={confirm.body}
          confirmLabel={submitLabel}
          pending={pending}
          onConfirm={() => pendingBody.current && send(pendingBody.current)}
          onClose={() => setConfirmOpen(false)}
        />
      )}
    </form>
  );
}
