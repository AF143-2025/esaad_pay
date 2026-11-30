"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { apiRequest, useApiForm } from "@/components/client/api";
import { useI18n } from "@/lib/i18n/client";

export const SANDBOX_OTP_STORAGE = "ep_sandbox_otp";

export function RegisterForm() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { pending, submit, message, fieldError } = useApiForm();
  const [values, setValues] = useState({ fullName: "", nameAr: "", nameEn: "", phone: "", email: "", password: "", confirmPassword: "" });
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const set = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit(() =>
      apiRequest<{ next: string; otp: { phone: { sandboxCode?: string }; email: { sandboxCode?: string } } }>("/api/v1/auth/register", {
        body: { ...values, acceptTerms, acceptPrivacy, locale },
      }),
    );
    if (!res) return;
    try {
      sessionStorage.setItem(SANDBOX_OTP_STORAGE, JSON.stringify({ phone: res.otp.phone.sandboxCode, email: res.otp.email.sandboxCode }));
    } catch {
      /* storage unavailable — codes can be re-sent */
    }
    router.push(res.next);
    router.refresh();
  }

  const input = (key: keyof typeof values, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Input id={key} value={values[key]} onChange={set(key)} aria-invalid={!!fieldError(key)} required {...props} />
  );

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <Field label={t.auth.fullName} htmlFor="fullName" hint={t.auth.fullNameHint} error={fieldError("fullName")}>
        {input("fullName", { autoComplete: "name" })}
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t.auth.nameAr} htmlFor="nameAr" error={fieldError("nameAr")}>
          {input("nameAr", { dir: "rtl", lang: "ar" })}
        </Field>
        <Field label={t.auth.nameEn} htmlFor="nameEn" hint={t.auth.nameEnHint} error={fieldError("nameEn")}>
          {input("nameEn", { dir: "ltr", lang: "en", autoComplete: "name" })}
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t.auth.phone} htmlFor="phone" hint={t.auth.phoneHint} error={fieldError("phone")}>
          {input("phone", { dir: "ltr", inputMode: "tel", autoComplete: "tel", placeholder: "07XX XXX XXXX" })}
        </Field>
        <Field label={t.auth.email} htmlFor="email" error={fieldError("email")}>
          {input("email", { type: "email", dir: "ltr", autoComplete: "email" })}
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t.auth.password} htmlFor="password" hint={t.auth.passwordHint} error={fieldError("password")}>
          {input("password", { type: "password", dir: "ltr", autoComplete: "new-password" })}
        </Field>
        <Field label={t.auth.confirmPassword} htmlFor="confirmPassword" error={fieldError("confirmPassword")}>
          {input("confirmPassword", { type: "password", dir: "ltr", autoComplete: "new-password" })}
        </Field>
      </div>
      <div className="space-y-3 pt-1">
        <Checkbox
          id="acceptTerms"
          checked={acceptTerms}
          onChange={(e) => setAcceptTerms(e.target.checked)}
          error={fieldError("acceptTerms")}
          label={
            <Link href="/terms" target="_blank" className="underline decoration-gold/50 underline-offset-4">
              {t.auth.acceptTerms}
            </Link>
          }
        />
        <Checkbox
          id="acceptPrivacy"
          checked={acceptPrivacy}
          onChange={(e) => setAcceptPrivacy(e.target.checked)}
          error={fieldError("acceptPrivacy")}
          label={
            <Link href="/privacy" target="_blank" className="underline decoration-gold/50 underline-offset-4">
              {t.auth.acceptPrivacy}
            </Link>
          }
        />
      </div>
      {message && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">{message}</p>}
      <Button type="submit" size="lg" className="w-full" loading={pending}>
        {t.auth.registerButton}
      </Button>
    </form>
  );
}
