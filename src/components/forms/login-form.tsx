"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { OtpInput } from "@/components/client/widgets";
import { apiRequest, useApiForm } from "@/components/client/api";
import { SandboxCodeHint } from "./sandbox-code";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";

interface OtpInfo {
  destination: string;
  sandboxCode?: string;
}

export function useCountdown() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  return { seconds, start: (s = 60) => setSeconds(s) };
}

export function LoginForm({ next }: { next?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const { pending, submit, message, fieldError } = useApiForm();
  const [step, setStep] = useState<"password" | "otp">("password");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [otp, setOtp] = useState<OtpInfo | null>(null);
  const countdown = useCountdown();

  async function onPassword(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit(() =>
      apiRequest<{ stage: string; next: string | null; otp?: OtpInfo }>(`/api/v1/auth/login${next ? `?next=${encodeURIComponent(next)}` : ""}`, {
        body: { identifier, password },
      }),
    );
    if (!res) return;
    if (res.stage === "PENDING_OTP") {
      setOtp(res.otp ?? null);
      setStep("otp");
      countdown.start();
    } else {
      router.push(res.next ?? "/dashboard");
      router.refresh();
    }
  }

  async function onOtp(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit(() => apiRequest<{ next: string }>("/api/v1/auth/login/otp", { body: { code } }));
    if (res) {
      router.push(next && res.next === "/dashboard" ? next : res.next);
      router.refresh();
    }
  }

  async function resend() {
    const res = await submit(() => apiRequest<OtpInfo>("/api/v1/auth/otp", { body: { purpose: "LOGIN" } }));
    if (res) {
      setOtp(res);
      countdown.start();
    }
  }

  if (step === "otp") {
    return (
      <form onSubmit={onOtp} className="space-y-5" noValidate>
        <div>
          <h2 className="text-lg font-semibold text-white">{t.auth.otpTitle}</h2>
          <p className="mt-1 text-sm text-mist-300">{fmt(t.auth.otpLead, { destination: otp?.destination ?? "" })}</p>
        </div>
        <Field label={t.auth.otpTitle} htmlFor="login-otp" error={fieldError("code")}>
          <OtpInput id="login-otp" value={code} onChange={setCode} invalid={!!fieldError("code")} />
        </Field>
        <SandboxCodeHint code={otp?.sandboxCode} />
        {message && <p role="alert" className="text-sm text-negative">{message}</p>}
        <Button type="submit" size="lg" className="w-full" loading={pending} disabled={code.length !== 6}>
          {t.auth.otpButton}
        </Button>
        <button type="button" onClick={resend} disabled={countdown.seconds > 0 || pending} className="w-full text-sm text-mist-400 hover:text-white disabled:opacity-60">
          {countdown.seconds > 0 ? fmt(t.auth.resendIn, { seconds: countdown.seconds }) : t.auth.resend}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={onPassword} className="space-y-5" noValidate>
      <Field label={t.auth.identifier} htmlFor="identifier" error={fieldError("identifier")}>
        <Input id="identifier" dir="ltr" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
      </Field>
      <Field label={t.auth.password} htmlFor="password" error={fieldError("password")}>
        <Input id="password" type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      {message && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">{message}</p>}
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        {t.auth.loginButton}
      </Button>
    </form>
  );
}
