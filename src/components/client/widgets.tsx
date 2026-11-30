"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Check, Copy, FileUp, Languages, LogOut, Printer } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { buttonClasses } from "@/components/ui/button";
import { apiRequest, errorText } from "./api";
import { toast } from "./toast";

export function NavLink({
  href,
  children,
  className,
  activeClassName,
  exact,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  activeClassName?: string;
  exact?: boolean;
}) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn(className, active && activeClassName)}>
      {children}
    </Link>
  );
}

export function LanguageSwitcher({ className }: { className?: string }) {
  const { t, locale } = useI18n();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      aria-label={t.locale.switchLabel}
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await apiRequest("/api/v1/preferences/locale", { body: { locale: locale === "ar" ? "en" : "ar" } });
          window.location.reload();
        } catch (error) {
          toast(errorText(t, locale, error), "error");
          setPending(false);
        }
      }}
      className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-mist-200 hover:bg-white/[0.05] hover:text-white", className)}
    >
      <Languages aria-hidden className="h-4 w-4" />
      <span lang={locale === "ar" ? "en" : "ar"}>{t.locale.switchTo}</span>
    </button>
  );
}

export function SignOutButton({ endpoint = "/api/v1/auth/logout", className, compact }: { endpoint?: string; className?: string; compact?: boolean }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          const res = await apiRequest<{ next: string }>(endpoint, { body: {} });
          router.push(res.next);
          router.refresh();
        } catch (error) {
          toast(errorText(t, locale, error), "error");
          setPending(false);
        }
      }}
      className={cn("inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-mist-300 hover:bg-white/[0.05] hover:text-white", className)}
    >
      <LogOut aria-hidden className="h-4 w-4 rtl:rotate-180" />
      {!compact && t.common.signOut}
    </button>
  );
}

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value).catch(() => undefined);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-mist-400 hover:bg-white/[0.06] hover:text-white"
      aria-label={label ?? t.common.copy}
    >
      {copied ? <Check aria-hidden className="h-3.5 w-3.5 text-positive" /> : <Copy aria-hidden className="h-3.5 w-3.5" />}
      <span className="sr-only sm:not-sr-only">{copied ? t.common.copied : t.common.copy}</span>
    </button>
  );
}

export function PrintButton() {
  const { t } = useI18n();
  return (
    <button type="button" onClick={() => window.print()} className={buttonClasses("secondary", "sm")}>
      <Printer aria-hidden className="h-4 w-4" />
      {t.common.print}
    </button>
  );
}

export function OtpInput({ id, value, onChange, invalid }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  return (
    <input
      id={id}
      dir="ltr"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
      value={value}
      aria-invalid={invalid || undefined}
      onChange={(e) => onChange(e.target.value.replace(/[^0-9٠-٩]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).slice(0, 6))}
      className="num h-14 w-full rounded-xl border border-white/[0.08] bg-ink-800 text-center text-2xl tracking-[0.6em] text-white placeholder:text-mist-600 focus:border-gold/60 focus:outline-none focus:ring-2 focus:ring-gold/20 aria-[invalid=true]:border-negative/60"
      placeholder="••••••"
    />
  );
}

export interface UploadedFile {
  id: string;
  name: string | null;
  mimeType: string;
}

export function FileUpload({
  id,
  purpose,
  label,
  hint,
  value,
  onUploaded,
  error,
}: {
  id: string;
  purpose: "KYC_DOCUMENT" | "SUPPORT_ATTACHMENT";
  label: string;
  hint?: string;
  value?: UploadedFile | null;
  onUploaded: (file: UploadedFile) => void;
  error?: string | null;
}) {
  const { t, locale } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-mist-100">{label}</p>
      <div className={cn("flex items-center justify-between gap-3 rounded-xl border border-dashed bg-ink-800 px-4 py-3", error ? "border-negative/50" : value ? "border-positive/40" : "border-white/15")}>
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", value ? "bg-positive-soft text-positive" : "bg-ink-600 text-gold")}>
            {value ? <Check aria-hidden className="h-4 w-4" /> : <FileUp aria-hidden className="h-4 w-4" />}
          </span>
          <span className="truncate text-sm text-mist-300">{pending ? t.onboarding.uploading : value ? (value.name ?? t.onboarding.uploaded) : hint}</span>
        </div>
        <label htmlFor={id} className={buttonClasses("secondary", "sm", "cursor-pointer")}>
          {value ? t.onboarding.replaceFile : t.onboarding.upload}
        </label>
        <input
          ref={input}
          id={id}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setPending(true);
            try {
              const form = new FormData();
              form.set("file", file);
              form.set("purpose", purpose);
              const uploaded = await apiRequest<UploadedFile>("/api/v1/files", { formData: form });
              onUploaded(uploaded);
            } catch (err) {
              toast(errorText(t, locale, err), "error");
            } finally {
              setPending(false);
              if (input.current) input.current.value = "";
            }
          }}
        />
      </div>
      {error && <p className="text-[0.8rem] text-negative">{error}</p>}
    </div>
  );
}
