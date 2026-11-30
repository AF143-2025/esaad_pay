"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { CopyButton, OtpInput } from "@/components/client/widgets";
import { apiRequest, useApiForm } from "@/components/client/api";
import { useI18n } from "@/lib/i18n/client";

export function AdminLoginForm() {
  const { t } = useI18n();
  const router = useRouter();
  const { pending, submit, message } = useApiForm();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await submit(() => apiRequest<{ next: string }>("/api/v1/admin/auth/login", { body: { email, password } }));
        if (res) {
          router.push(res.next);
          router.refresh();
        }
      }}
    >
      <Field label={t.admin.email} htmlFor="email">
        <Input id="email" type="email" dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label={t.auth.password} htmlFor="password">
        <Input id="password" type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {message && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">{message}</p>}
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        {t.common.signIn}
      </Button>
    </form>
  );
}

export function AdminMfaForm({ enroll }: { enroll: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const { pending, submit, message } = useApiForm();
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit(() => apiRequest<{ next: string }>("/api/v1/admin/auth/mfa", { body: { action: enroll ? "enroll_confirm" : "verify", code } }));
    if (res) {
      router.push(res.next);
      router.refresh();
    }
  }

  if (enroll && !setup) {
    return (
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-mist-300">{t.admin.mfaEnrollLead}</p>
        {message && <p role="alert" className="text-sm text-negative">{message}</p>}
        <Button
          loading={pending}
          onClick={async () => {
            const res = await submit(() => apiRequest<{ secret: string; qrDataUrl: string }>("/api/v1/admin/auth/mfa", { body: { action: "enroll_start" } }));
            if (res) setSetup(res);
          }}
        >
          {t.admin.mfaStart}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={confirm} className="space-y-5" noValidate>
      {setup && (
        <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-ink-700 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qrDataUrl} alt="QR" width={200} height={200} className="mx-auto rounded-xl bg-white p-2" />
          <p className="text-center text-xs text-mist-400">{t.admin.mfaManualKey}</p>
          <p className="flex items-center justify-center gap-2">
            <code dir="ltr" className="break-all rounded-lg bg-ink-800 px-3 py-1.5 text-xs tracking-wider text-white">
              {setup.secret}
            </code>
            <CopyButton value={setup.secret} />
          </p>
        </div>
      )}
      <Field label={t.admin.mfaCode} htmlFor="totp">
        <OtpInput id="totp" value={code} onChange={setCode} invalid={!!message} />
      </Field>
      {message && <p role="alert" className="text-sm text-negative">{message}</p>}
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={code.length !== 6}>
        {t.admin.mfaVerify}
      </Button>
    </form>
  );
}
