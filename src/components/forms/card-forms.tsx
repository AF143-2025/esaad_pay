"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Snowflake, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { Money } from "@/components/ui/display";
import { ActionButton } from "@/components/client/action-button";
import { ConfirmDialog } from "@/components/client/dialog";
import { apiRequest, errorText, newIdempotencyKey, useApiForm } from "@/components/client/api";
import { toast } from "@/components/client/toast";
import { useI18n } from "@/lib/i18n/client";
import type { CurrencyCode } from "@/lib/money";

type Form = "VIRTUAL" | "PHYSICAL";

export function CardRequestForm({
  options,
  fees,
}: {
  options: { networks: Array<"VISA" | "MASTERCARD">; productTypes: Array<"DEBIT" | "PREPAID">; forms: Form[]; currencies: CurrencyCode[] };
  fees: Record<Form, Record<CurrencyCode, string>>;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const key = useRef(newIdempotencyKey());
  const { pending, submit, message, fieldError } = useApiForm();
  const [form, setForm] = useState<Form>(options.forms[0]);
  const [network, setNetwork] = useState(options.networks[0]);
  const [productType, setProductType] = useState(options.productTypes[0]);
  const [currency, setCurrency] = useState<CurrencyCode>(options.currencies[0]);
  const [address, setAddress] = useState({ governorate: "", city: "", district: "", street: "", landmark: "", contactPhone: "" });
  const setA = (k: keyof typeof address) => (e: React.ChangeEvent<HTMLInputElement>) => setAddress((s) => ({ ...s, [k]: e.target.value }));
  const choice = (value: string, current: string, set: (v: never) => void, label: string) => (
    <button
      key={value}
      type="button"
      aria-pressed={value === current}
      onClick={() => set(value as never)}
      className={`rounded-xl border px-4 py-3 text-start text-sm transition-colors ${value === current ? "border-gold bg-gold/10 text-white" : "border-white/10 text-mist-300 hover:border-white/25"}`}
    >
      {label}
    </button>
  );

  return (
    <form
      className="space-y-6"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await submit(() =>
          apiRequest<{ cardId: string }>("/api/v1/cards", {
            body: { form, network, productType, currency, deliveryAddress: form === "PHYSICAL" ? address : undefined },
            idempotencyKey: key.current,
          }),
        );
        if (res) {
          key.current = newIdempotencyKey();
          toast(t.cards.requestSubmitted);
          router.push(`/cards/${res.cardId}`);
          router.refresh();
        }
      }}
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-mist-100">{t.cards.form}</legend>
        <div className="grid grid-cols-2 gap-2">{options.forms.map((f) => choice(f, form, setForm as (v: never) => void, t.cardForms[f]))}</div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-mist-100">{t.cards.network}</legend>
        <div className="grid grid-cols-2 gap-2">{options.networks.map((n) => choice(n, network, setNetwork as (v: never) => void, t.networks[n]))}</div>
      </fieldset>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t.cards.productType} htmlFor="productType">
          <Select id="productType" value={productType} onChange={(e) => setProductType(e.target.value as typeof productType)}>
            {options.productTypes.map((p) => (
              <option key={p} value={p}>{t.productTypes[p]}</option>
            ))}
          </Select>
        </Field>
        <Field label={t.cards.currency} htmlFor="currency">
          <Select id="currency" value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)}>
            {options.currencies.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </Select>
        </Field>
      </div>
      {form === "PHYSICAL" && (
        <fieldset className="space-y-4 rounded-2xl border border-white/[0.07] p-4">
          <legend className="px-1 text-sm font-medium text-mist-100">{t.cards.deliveryTitle}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {(["governorate", "city", "district", "street"] as const).map((k) => (
              <Field key={k} label={t.cards[k]} htmlFor={k} error={fieldError(`deliveryAddress`)} optionalLabel={k === "street" ? t.common.optional : undefined}>
                <Input id={k} value={address[k]} onChange={setA(k)} />
              </Field>
            ))}
          </div>
          <Field label={t.cards.landmark} htmlFor="landmark">
            <Input id="landmark" value={address.landmark} onChange={setA("landmark")} />
          </Field>
          <Field label={t.cards.contactPhone} htmlFor="contactPhone">
            <Input id="contactPhone" dir="ltr" inputMode="tel" placeholder="07XX XXX XXXX" value={address.contactPhone} onChange={setA("contactPhone")} />
          </Field>
        </fieldset>
      )}
      <div className="flex items-center justify-between rounded-xl bg-ink-800 px-4 py-3 text-sm">
        <span className="text-mist-400">{t.cards.issuanceFee}</span>
        <span className="font-semibold text-white">
          {BigInt(fees[form][currency]) === 0n ? t.public.feeFree : <Money minor={fees[form][currency]} currency={currency} locale={locale} />}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-mist-500">{t.cards.issuerNote}</p>
      {message && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">{message}</p>}
      <Button type="submit" size="lg" loading={pending}>
        {t.cards.submitRequest}
      </Button>
    </form>
  );
}

export function CardControls({
  card,
}: {
  card: {
    id: string;
    status: string;
    form: Form;
    currency: CurrencyCode;
    deliveryStatus: string;
    onlinePaymentsEnabled: boolean;
    internationalPaymentsEnabled: boolean;
    perTransactionLimit: string;
    dailyLimit: string;
    monthlyLimit: string;
    canReplace: boolean;
    frozenByAdmin: boolean;
  };
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const issued = ["ACTIVE", "FROZEN", "AWAITING_ACTIVATION"].includes(card.status);
  const [busy, setBusy] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [reason, setReason] = useState<"LOST" | "STOLEN" | "DAMAGED">("LOST");
  const [details, setDetails] = useState<string | null>(null);
  const limits = useApiForm();
  const [limitValues, setLimitValues] = useState({ perTransactionLimit: card.perTransactionLimit, dailyLimit: card.dailyLimit, monthlyLimit: card.monthlyLimit });

  async function patch(body: Record<string, unknown>, success: string) {
    setBusy(true);
    try {
      await apiRequest(`/api/v1/cards/${card.id}`, { method: "PATCH", body });
      toast(success);
      router.refresh();
    } catch (error) {
      toast(errorText(t, locale, error), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {card.status === "ACTIVE" && (
          <ActionButton
            endpoint={`/api/v1/cards/${card.id}/actions`}
            body={{ action: "freeze" }}
            label={t.cards.freeze}
            icon={<Snowflake aria-hidden className="h-4 w-4" />}
            confirm={{ title: t.cards.freeze, body: t.cards.freezeConfirm }}
            successMessage={t.status.card.FROZEN}
          />
        )}
        {card.status === "FROZEN" && !card.frozenByAdmin && (
          <ActionButton endpoint={`/api/v1/cards/${card.id}/actions`} body={{ action: "unfreeze" }} label={t.cards.unfreeze} icon={<Sun aria-hidden className="h-4 w-4" />} variant="primary" successMessage={t.status.card.ACTIVE} />
        )}
        {card.status === "AWAITING_ACTIVATION" && (
          <ActionButton endpoint={`/api/v1/cards/${card.id}/actions`} body={{ action: "activate" }} label={t.cards.activate} variant="primary" disabled={card.deliveryStatus !== "DELIVERED"} successMessage={t.status.card.ACTIVE} />
        )}
        {(card.status === "ACTIVE" || card.status === "FROZEN") && (
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              try {
                const res = await apiRequest<{ type: string; reason?: string; url?: string }>(`/api/v1/cards/${card.id}/secure-details`, { method: "GET" });
                setDetails(res.type === "unavailable" ? (res.reason ?? t.cards.detailsUnavailable) : (res.url ?? null));
              } catch (error) {
                toast(errorText(t, locale, error), "error");
              }
            }}
          >
            <Eye aria-hidden className="h-4 w-4" />
            {t.cards.showDetails}
          </Button>
        )}
        {card.canReplace && (
          <Button variant="ghost" size="sm" onClick={() => setReplaceOpen(true)}>
            {t.cards.replace}
          </Button>
        )}
      </div>
      {card.status === "AWAITING_ACTIVATION" && <p className="text-sm text-mist-400">{t.cards.activateHint}</p>}
      {details && (
        <div role="status" className="rounded-xl border border-informative/25 bg-informative-soft px-4 py-3 text-sm text-mist-100">
          <p className="font-medium text-informative">{t.cards.detailsUnavailable}</p>
          <p className="mt-1">{details}</p>
        </div>
      )}

      {issued && (
        <section className="rounded-2xl border border-white/[0.07] bg-ink-700 px-5">
          <h3 className="pt-4 text-sm font-semibold text-white">{t.cards.controls}</h3>
          <div className="divide-y divide-white/[0.06]">
            <Switch
              id="online"
              label={t.cards.onlinePayments}
              checked={card.onlinePaymentsEnabled}
              disabled={busy}
              onChange={(e) => patch({ onlinePaymentsEnabled: e.target.checked }, t.cards.controlsSaved)}
            />
            <Switch
              id="international"
              label={t.cards.internationalPayments}
              checked={card.internationalPaymentsEnabled}
              disabled={busy}
              onChange={(e) => patch({ internationalPaymentsEnabled: e.target.checked }, t.cards.controlsSaved)}
            />
          </div>
        </section>
      )}

      {issued && (
        <form
          className="space-y-4 rounded-2xl border border-white/[0.07] bg-ink-700 p-5"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await limits.submit(() =>
              apiRequest(`/api/v1/cards/${card.id}`, {
                method: "PATCH",
                body: {
                  perTransactionLimit: limitValues.perTransactionLimit || null,
                  dailyLimit: limitValues.dailyLimit || null,
                  monthlyLimit: limitValues.monthlyLimit || null,
                },
              }),
            );
            if (res) {
              toast(t.cards.limitsSaved);
              router.refresh();
            }
          }}
        >
          <h3 className="text-sm font-semibold text-white">
            {t.cards.limits} <span className="font-normal text-mist-500">({card.currency})</span>
          </h3>
          <div className="grid gap-4 sm:grid-cols-3">
            {(["perTransactionLimit", "dailyLimit", "monthlyLimit"] as const).map((k) => (
              <Field key={k} label={t.cards[k]} htmlFor={k} error={limits.fieldError(k)}>
                <Input
                  id={k}
                  dir="ltr"
                  inputMode="decimal"
                  placeholder={t.cards.limitPlaceholder}
                  value={limitValues[k]}
                  onChange={(e) => setLimitValues((s) => ({ ...s, [k]: e.target.value }))}
                />
              </Field>
            ))}
          </div>
          {limits.message && <p role="alert" className="text-sm text-negative">{limits.message}</p>}
          <Button type="submit" variant="secondary" size="sm" loading={limits.pending}>
            {t.cards.saveLimits}
          </Button>
        </form>
      )}

      <ConfirmDialog
        open={replaceOpen}
        title={t.cards.replaceTitle}
        body={
          <div className="space-y-3">
            <label htmlFor="replace-reason" className="block text-sm text-mist-200">
              {t.cards.replaceReason}
            </label>
            <Select id="replace-reason" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
              {(["LOST", "STOLEN", "DAMAGED"] as const).map((r) => (
                <option key={r} value={r}>{t.replaceReasons[r]}</option>
              ))}
            </Select>
            {reason !== "DAMAGED" && <p className="text-sm text-caution">{t.cards.replaceWarning}</p>}
          </div>
        }
        confirmLabel={t.cards.replaceSubmit}
        tone={reason === "DAMAGED" ? "primary" : "danger"}
        pending={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await apiRequest(`/api/v1/cards/${card.id}/actions`, { body: { action: "replace", reason } });
            setReplaceOpen(false);
            toast(t.cards.requestSubmitted);
            router.push("/cards");
            router.refresh();
          } catch (error) {
            toast(errorText(t, locale, error), "error");
          } finally {
            setBusy(false);
          }
        }}
        onClose={() => setReplaceOpen(false)}
      />
    </div>
  );
}
