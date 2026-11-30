"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock3, UserRoundCheck } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Money } from "@/components/ui/display";
import { ConfirmDialog } from "@/components/client/dialog";
import { CopyButton } from "@/components/client/widgets";
import { apiRequest, newIdempotencyKey, useApiForm } from "@/components/client/api";
import { toast } from "@/components/client/toast";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";
import { calculateFee, feeRuleFromView, formatMoney, parseAmountToMinor, type CurrencyCode, type FeeRuleView } from "@/lib/money";

type FeeRules = Record<CurrencyCode, FeeRuleView>;

function useAmount(amount: string, currency: CurrencyCode, rules?: FeeRules) {
  return useMemo(() => {
    try {
      const minor = parseAmountToMinor(amount, currency);
      if (minor <= 0n) return null;
      const fee = rules ? calculateFee(minor, feeRuleFromView(rules[currency]), currency) : 0n;
      return { minor, fee, total: minor + fee };
    } catch {
      return null;
    }
  }, [amount, currency, rules]);
}

function CurrencySelect({ value, onChange, enabled }: { value: CurrencyCode; onChange: (c: CurrencyCode) => void; enabled: CurrencyCode[] }) {
  const { t } = useI18n();
  return (
    <Field label={t.common.currency} htmlFor="currency">
      <Select id="currency" value={value} onChange={(e) => onChange(e.target.value as CurrencyCode)}>
        {enabled.map((c) => (
          <option key={c} value={c}>
            {c === "IQD" ? `IQD — ${t.onboarding.countries.IQ}` : "USD"}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function FeeSummary({ fee, total, currency }: { fee: bigint; total: bigint; currency: CurrencyCode }) {
  const { t, locale } = useI18n();
  return (
    <dl className="divide-y divide-white/[0.06] rounded-xl bg-ink-800 text-sm">
      <div className="flex justify-between px-4 py-2.5">
        <dt className="text-mist-400">{t.wallet.feePreview}</dt>
        <dd className="text-white">
          <Money minor={fee} currency={currency} locale={locale} />
        </dd>
      </div>
      <div className="flex justify-between px-4 py-2.5">
        <dt className="text-mist-400">{t.wallet.totalPreview}</dt>
        <dd className="font-semibold text-white">
          <Money minor={total} currency={currency} locale={locale} />
        </dd>
      </div>
    </dl>
  );
}

export function DepositForm({ enabled, initialCurrency }: { enabled: CurrencyCode[]; initialCurrency: CurrencyCode }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const key = useRef(newIdempotencyKey());
  const { pending, submit, message, fieldError } = useApiForm();
  const [currency, setCurrency] = useState<CurrencyCode>(initialCurrency);
  const [method, setMethod] = useState<"BANK_TRANSFER" | "PARTNER_AGENT">("BANK_TRANSFER");
  const [amount, setAmount] = useState("");
  const parsed = useAmount(amount, currency);
  const [result, setResult] = useState<null | {
    reference: string;
    amountMinor: string;
    currency: CurrencyCode;
    instructions: { beneficiaryName?: string; bankName?: string; accountIban?: string; paymentReference: string; note: string };
    expiresAt: string | null;
  }>(null);

  if (result) {
    return (
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-2xl border border-caution/30 bg-caution-soft p-4">
          <Clock3 aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-caution" />
          <div>
            <p className="font-medium text-white">{t.wallet.depositCreated}</p>
            <p className="mt-1 text-sm text-mist-300">{t.wallet.awaitingConfirmation}</p>
          </div>
        </div>
        <section className="rounded-2xl border border-white/[0.07] bg-ink-700">
          <h2 className="border-b border-white/[0.06] px-5 py-3.5 font-semibold text-white">{t.wallet.depositInstructions}</h2>
          <dl className="divide-y divide-white/[0.06] text-sm">
            {[
              [t.common.amount, <Money key="a" minor={result.amountMinor} currency={result.currency} locale={locale} />],
              [t.wallet.beneficiary, result.instructions.beneficiaryName],
              [t.wallet.bank, result.instructions.bankName],
              [t.wallet.iban, result.instructions.accountIban],
              [t.wallet.paymentReference, result.instructions.paymentReference],
            ]
              .filter(([, v]) => v)
              .map(([label, value], i) => (
                <div key={i} className="flex items-center justify-between gap-4 px-5 py-3">
                  <dt className="text-mist-400">{label}</dt>
                  <dd dir={typeof value === "string" ? "ltr" : undefined} className="flex items-center gap-2 font-medium text-white">
                    {value}
                    {typeof value === "string" && <CopyButton value={value} />}
                  </dd>
                </div>
              ))}
          </dl>
          <p className="border-t border-white/[0.06] px-5 py-3 text-xs leading-relaxed text-caution">{result.instructions.note}</p>
        </section>
        <div className="flex gap-3">
          <ButtonLink href="/transactions" variant="secondary">
            {t.dashboard.history}
          </ButtonLink>
          <Button
            variant="ghost"
            onClick={() => {
              setResult(null);
              setAmount("");
              key.current = newIdempotencyKey();
            }}
          >
            {t.wallet.addTitle}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await submit(() => apiRequest<NonNullable<typeof result>>("/api/v1/deposits", { body: { currency, amount, method }, idempotencyKey: key.current }));
        if (res) {
          setResult(res);
          router.refresh();
        }
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <CurrencySelect value={currency} onChange={setCurrency} enabled={enabled} />
        <Field label={t.wallet.method} htmlFor="method">
          <Select id="method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
            <option value="BANK_TRANSFER">{t.depositMethods.BANK_TRANSFER}</option>
            <option value="PARTNER_AGENT">{t.depositMethods.PARTNER_AGENT}</option>
          </Select>
        </Field>
      </div>
      <Field label={t.wallet.amountLabel} htmlFor="amount" error={fieldError("amount")} hint={t.wallet.limitsHint}>
        <Input id="amount" dir="ltr" inputMode={currency === "USD" ? "decimal" : "numeric"} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={currency === "USD" ? "100.00" : "250000"} />
      </Field>
      {message && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">{message}</p>}
      <Button type="submit" size="lg" className="w-full sm:w-auto" loading={pending} disabled={!parsed}>
        {t.wallet.createDeposit}
      </Button>
    </form>
  );
}

export function WithdrawForm({ enabled, initialCurrency, feeRules }: { enabled: CurrencyCode[]; initialCurrency: CurrencyCode; feeRules: FeeRules }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const key = useRef(newIdempotencyKey());
  const { pending, submit, message, fieldError } = useApiForm();
  const [currency, setCurrency] = useState<CurrencyCode>(initialCurrency);
  const [v, setV] = useState({ amount: "", bankName: "", accountHolder: "", iban: "" });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const parsed = useAmount(v.amount, currency, feeRules);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));

  async function send() {
    const res = await submit(() => apiRequest("/api/v1/withdrawals", { body: { currency, ...v }, idempotencyKey: key.current }));
    setConfirmOpen(false);
    if (res) {
      key.current = newIdempotencyKey();
      toast(t.wallet.withdrawCreated);
      router.push("/transactions");
      router.refresh();
    }
  }

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed) setConfirmOpen(true);
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <CurrencySelect value={currency} onChange={setCurrency} enabled={enabled} />
        <Field label={t.wallet.amountLabel} htmlFor="amount" error={fieldError("amount")}>
          <Input id="amount" dir="ltr" inputMode={currency === "USD" ? "decimal" : "numeric"} value={v.amount} onChange={set("amount")} />
        </Field>
        <Field label={t.wallet.bankName} htmlFor="bankName" error={fieldError("bankName")}>
          <Input id="bankName" value={v.bankName} onChange={set("bankName")} />
        </Field>
        <Field label={t.wallet.accountHolder} htmlFor="accountHolder" error={fieldError("accountHolder")}>
          <Input id="accountHolder" value={v.accountHolder} onChange={set("accountHolder")} />
        </Field>
      </div>
      <Field label={t.wallet.iban} htmlFor="iban" error={fieldError("iban")}>
        <Input id="iban" dir="ltr" autoComplete="off" placeholder="IQ00 XXXX 000 000000000000" value={v.iban} onChange={set("iban")} />
      </Field>
      {parsed && <FeeSummary fee={parsed.fee} total={parsed.total} currency={currency} />}
      {message && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">{message}</p>}
      <Button type="submit" size="lg" className="w-full sm:w-auto" loading={pending} disabled={!parsed || !v.iban || !v.bankName || !v.accountHolder}>
        {t.wallet.withdrawButton}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        title={t.wallet.withdrawTitle}
        body={
          parsed &&
          fmt(t.wallet.withdrawConfirm, {
            amount: formatMoney(parsed.minor, currency, locale),
            fee: formatMoney(parsed.fee, currency, locale),
            total: formatMoney(parsed.total, currency, locale),
          })
        }
        confirmLabel={t.wallet.withdrawButton}
        pending={pending}
        onConfirm={send}
        onClose={() => setConfirmOpen(false)}
      />
    </form>
  );
}

export function TransferForm({ enabled, initialCurrency, feeRules }: { enabled: CurrencyCode[]; initialCurrency: CurrencyCode; feeRules: FeeRules }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const key = useRef(newIdempotencyKey());
  const lookup = useApiForm();
  const { pending, submit, message, fieldError } = useApiForm();
  const [phone, setPhone] = useState("");
  const [recipient, setRecipient] = useState<{ ar: string; en: string } | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>(initialCurrency);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const parsed = useAmount(amount, currency, feeRules);
  const name = recipient ? recipient[locale] : "";

  if (sent) {
    return (
      <div className="rounded-2xl border border-positive/25 bg-ink-700 p-6">
        <p className="flex items-center gap-2 font-semibold text-white">
          <CheckCircle2 aria-hidden className="h-5 w-5 text-positive" />
          {sent}
        </p>
        <div className="mt-5 flex gap-3">
          <ButtonLink href="/transactions" variant="secondary">
            {t.dashboard.history}
          </ButtonLink>
          <ButtonLink href="/dashboard" variant="ghost">
            {t.nav.home}
          </ButtonLink>
        </div>
      </div>
    );
  }

  if (!recipient) {
    return (
      <form
        className="space-y-5"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const res = await lookup.submit(() => apiRequest<{ name: { ar: string; en: string } }>(`/api/v1/transfers/recipient?phone=${encodeURIComponent(phone)}`, { method: "GET" }));
          if (res) setRecipient(res.name);
        }}
      >
        <Field label={t.wallet.recipientPhone} htmlFor="phone" error={lookup.fieldError("phone")}>
          <Input id="phone" dir="ltr" inputMode="tel" placeholder="07XX XXX XXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        {lookup.message && <p role="alert" className="text-sm text-negative">{lookup.message}</p>}
        <Button type="submit" loading={lookup.pending} disabled={phone.length < 10}>
          {t.wallet.findRecipient}
        </Button>
      </form>
    );
  }

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed) setConfirmOpen(true);
      }}
    >
      <div className="flex items-center justify-between gap-3 rounded-xl border border-gold/25 bg-ink-800 px-4 py-3">
        <span className="flex items-center gap-2 text-sm text-white">
          <UserRoundCheck aria-hidden className="h-4 w-4 text-gold" />
          {fmt(t.wallet.recipientFound, { name })}
        </span>
        <button type="button" onClick={() => setRecipient(null)} className="text-xs text-mist-400 hover:text-white">
          {t.common.back}
        </button>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <CurrencySelect value={currency} onChange={setCurrency} enabled={enabled} />
        <Field label={t.wallet.amountLabel} htmlFor="amount" error={fieldError("amount")}>
          <Input id="amount" dir="ltr" inputMode={currency === "USD" ? "decimal" : "numeric"} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
      </div>
      <Field label={t.wallet.noteLabel} htmlFor="note" optionalLabel={t.common.optional} error={fieldError("note")}>
        <Input id="note" maxLength={140} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {parsed && <FeeSummary fee={parsed.fee} total={parsed.total} currency={currency} />}
      {message && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">{message}</p>}
      <p className="text-xs text-mist-500">{t.wallet.limitsHint}</p>
      <Button type="submit" size="lg" loading={pending} disabled={!parsed}>
        {t.wallet.transferButton}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        title={t.wallet.transferTitle}
        body={parsed && fmt(t.wallet.transferConfirm, { amount: formatMoney(parsed.minor, currency, locale), name, fee: formatMoney(parsed.fee, currency, locale) })}
        confirmLabel={t.wallet.transferButton}
        pending={pending}
        onConfirm={async () => {
          const res = await submit(() => apiRequest("/api/v1/transfers", { body: { currency, amount, recipientPhone: phone, note: note || undefined }, idempotencyKey: key.current }));
          setConfirmOpen(false);
          if (res && parsed) {
            key.current = newIdempotencyKey();
            setSent(fmt(t.wallet.transferSent, { amount: formatMoney(parsed.minor, currency, locale), name }));
            router.refresh();
          }
        }}
        onClose={() => setConfirmOpen(false)}
      />
      <Link href="/wallet" className="sr-only">
        {t.wallet.title}
      </Link>
    </form>
  );
}
