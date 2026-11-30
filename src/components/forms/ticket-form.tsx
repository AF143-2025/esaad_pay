"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { apiRequest, errorText, useApiForm } from "@/components/client/api";
import { toast } from "@/components/client/toast";
import { useI18n } from "@/lib/i18n/client";
import { TICKET_CATEGORIES } from "@/lib/validation";
import { fmt } from "@/lib/i18n/config";

export function TicketForm() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { pending, submit, message, fieldError } = useApiForm();
  const [category, setCategory] = useState<string>("WALLET");
  const [priority, setPriority] = useState("NORMAL");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Array<{ id: string; name: string | null }>>([]);
  const [uploading, setUploading] = useState(false);

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await submit(() =>
          apiRequest<{ id: string; number: number }>("/api/v1/support/tickets", { body: { category, priority, subject, message: body, attachmentIds: files.map((f) => f.id) } }),
        );
        if (res) {
          toast(t.support.created);
          router.push(`/support/${res.id}`);
          router.refresh();
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.support.category} htmlFor="category">
          <Select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {TICKET_CATEGORIES.map((c) => (
              <option key={c} value={c}>{t.ticketCategories[c]}</option>
            ))}
          </Select>
        </Field>
        <Field label={t.support.priority} htmlFor="priority">
          <Select id="priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
            {(["LOW", "NORMAL", "HIGH"] as const).map((p) => (
              <option key={p} value={p}>{t.priorities[p]}</option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t.support.subject} htmlFor="subject" error={fieldError("subject")}>
        <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={140} />
      </Field>
      <Field label={t.support.message} htmlFor="message" error={fieldError("message")}>
        <Textarea id="message" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} />
      </Field>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {files.map((f) => (
            <span key={f.id} className="inline-flex items-center gap-1.5 rounded-lg bg-ink-600 px-2.5 py-1 text-xs text-mist-200">
              <Paperclip aria-hidden className="h-3.5 w-3.5" />
              {f.name ?? "file"}
              <button type="button" aria-label={t.common.close} onClick={() => setFiles((s) => s.filter((x) => x.id !== f.id))}>
                <X aria-hidden className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
        {files.length < 3 && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-gold-200 hover:text-gold">
            <Paperclip aria-hidden className="h-4 w-4" />
            {uploading ? t.onboarding.uploading : t.support.attach}
            <input
              type="file"
              className="sr-only"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setUploading(true);
                try {
                  const form = new FormData();
                  form.set("file", file);
                  form.set("purpose", "SUPPORT_ATTACHMENT");
                  const uploaded = await apiRequest<{ id: string; name: string | null }>("/api/v1/files", { formData: form });
                  setFiles((s) => [...s, uploaded]);
                } catch (error) {
                  toast(errorText(t, locale, error), "error");
                } finally {
                  setUploading(false);
                }
              }}
            />
          </label>
        )}
        <p className="text-xs text-mist-500">{fmt(t.onboarding.uploadHint, {})}</p>
      </div>
      {message && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">{message}</p>}
      <Button type="submit" loading={pending}>
        {t.support.submit}
      </Button>
    </form>
  );
}
