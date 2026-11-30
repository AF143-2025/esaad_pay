"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Mail, Smartphone } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { OtpInput } from "@/components/client/widgets";
import { apiRequest, useApiForm } from "@/components/client/api";
import { SandboxCodeHint } from "./sandbox-code";
import { useCountdown } from "./login-form";
import { SANDBOX_OTP_STORAGE } from "./register-form";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";

type Channel = "phone" | "email";

function ContactBlock({
  channel,
  destination,
  verified,
  initialCode,
  onVerified,
}: {
  channel: Channel;
  destination: string;
  verified: boolean;
  initialCode?: string;
  onVerified: () => void;
}) {
  const { t } = useI18n();
  const { pending, submit, message } = useApiForm();
  const [code, setCode] = useState("");
  const [sandboxCode, setSandboxCode] = useState<string | undefined>(initialCode);
  const countdown = useCountdown();
  const purpose = channel === "phone" ? "PHONE_VERIFICATION" : "EMAIL_VERIFICATION";
  const Icon = channel === "phone" ? Smartphone : Mail;

  useEffect(() => setSandboxCode(initialCode), [initialCode]);

  if (verified) {
    return (
      <div className="flex items-center justify-between rounded-2xl border border-positive/25 bg-ink-700 px-4 py-4">
        <span className="flex items-center gap-3 text-sm text-white">
          <Icon aria-hidden className="h-4 w-4 text-mist-400" />
          {channel === "phone" ? t.auth.verifyPhone : t.auth.verifyEmail}
          <span dir="ltr" className="text-mist-400">{destination}</span>
        </span>
        <span className="flex items-center gap-1.5 text-sm text-positive">
          <CheckCircle2 aria-hidden className="h-4 w-4" />
          {t.auth.verified}
        </span>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="space-y-4 rounded-2xl border border-white/[0.07] bg-ink-700 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await submit(() => apiRequest("/api/v1/auth/otp/verify", { body: { purpose, code } }));
        if (ok !== undefined) onVerified();
      }}
    >
      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-white">
        <Icon aria-hidden className="h-4 w-4 text-gold" />
        {channel === "phone" ? t.auth.verifyPhone : t.auth.verifyEmail}
        <span dir="ltr" className="font-normal text-mist-400">{destination}</span>
      </p>
      <OtpInput id={`otp-${channel}`} value={code} onChange={setCode} invalid={!!message} />
      <SandboxCodeHint code={sandboxCode} />
      {message && <p role="alert" className="text-sm text-negative">{message}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="submit" loading={pending} disabled={code.length !== 6}>
          {t.auth.verifyButton}
        </Button>
        <button
          type="button"
          disabled={countdown.seconds > 0 || pending}
          onClick={async () => {
            const res = await submit(() => apiRequest<{ sandboxCode?: string }>("/api/v1/auth/otp", { body: { purpose } }));
            if (res) {
              setSandboxCode(res.sandboxCode);
              countdown.start();
            }
          }}
          className="text-sm text-mist-400 hover:text-white disabled:opacity-60"
        >
          {countdown.seconds > 0 ? fmt(t.auth.resendIn, { seconds: countdown.seconds }) : t.auth.resend}
        </button>
      </div>
    </form>
  );
}

export function VerifyContactForm({ phone, email }: { phone: { verified: boolean; destination: string }; email: { verified: boolean; destination: string } }) {
  const { t } = useI18n();
  const router = useRouter();
  const [phoneVerified, setPhoneVerified] = useState(phone.verified);
  const [emailVerified, setEmailVerified] = useState(email.verified);
  const [codes, setCodes] = useState<{ phone?: string; email?: string }>({});

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(SANDBOX_OTP_STORAGE);
      if (stored) setCodes(JSON.parse(stored));
    } catch {
      /* ignore */
    }
  }, []);

  const done = phoneVerified && emailVerified;
  useEffect(() => {
    if (done) {
      try {
        sessionStorage.removeItem(SANDBOX_OTP_STORAGE);
      } catch {
        /* ignore */
      }
      router.refresh();
    }
  }, [done, router]);

  return (
    <div className="space-y-4">
      <ContactBlock channel="phone" destination={phone.destination} verified={phoneVerified} initialCode={codes.phone} onVerified={() => setPhoneVerified(true)} />
      <ContactBlock channel="email" destination={email.destination} verified={emailVerified} initialCode={codes.email} onVerified={() => setEmailVerified(true)} />
      {done && (
        <div className="rounded-2xl border border-gold/30 bg-ink-700 p-5">
          <p className="text-[0.95rem] text-white">{t.auth.verifyDone}</p>
          <ButtonLink href="/onboarding" className="mt-4">
            {t.auth.goToOnboarding}
          </ButtonLink>
        </div>
      )}
    </div>
  );
}
