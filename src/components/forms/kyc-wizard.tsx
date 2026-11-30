"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { FileUpload, type UploadedFile } from "@/components/client/widgets";
import { apiRequest, useApiForm } from "@/components/client/api";
import { useI18n } from "@/lib/i18n/client";
import { fmt } from "@/lib/i18n/config";
import { cn } from "@/lib/utils";

const COUNTRY_CODES = ["IQ", "JO", "SY", "LB", "TR", "IR", "SA", "KW", "AE", "EG", "US", "GB"] as const;
const STEP_FIELDS: string[][] = [
  ["dateOfBirth", "nationality", "country", "city", "addressLine"],
  ["documentType", "documentNumber", "issuingCountry", "expiryDate"],
  ["frontFileId", "backFileId", "selfieFileId"],
  [],
];

export function KycWizard({
  names,
  initial,
}: {
  names: { fullName: string; nameAr: string; nameEn: string };
  initial: { dateOfBirth: string | null; nationality: string | null; country: string | null; city: string | null; addressLine: string | null };
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { pending, submit, message, fieldError, error } = useApiForm();
  const [step, setStep] = useState(0);
  const [done, setDone] = useState<string | null>(null);
  const [v, setV] = useState({
    dateOfBirth: initial.dateOfBirth ?? "",
    nationality: initial.nationality ?? "IQ",
    country: initial.country ?? "IQ",
    city: initial.city ?? "",
    addressLine: initial.addressLine ?? "",
    documentType: "NATIONAL_ID",
    documentNumber: "",
    issuingCountry: "IQ",
    expiryDate: "",
  });
  const [files, setFiles] = useState<{ front?: UploadedFile; back?: UploadedFile; selfie?: UploadedFile }>({});
  const set = (key: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((s) => ({ ...s, [key]: e.target.value }));
  const countryOptions = COUNTRY_CODES.map((c) => (
    <option key={c} value={c}>
      {t.onboarding.countries[c]}
    </option>
  ));
  const needsBack = v.documentType !== "PASSPORT";
  const canContinue = [
    !!(v.dateOfBirth && v.city && v.addressLine),
    !!(v.documentNumber && v.expiryDate),
    !!(files.front && (!needsBack || files.back)),
    true,
  ][step];

  async function onSubmit() {
    const res = await submit(() =>
      apiRequest<{ reference: string }>("/api/v1/kyc", {
        body: { ...v, frontFileId: files.front?.id, backFileId: needsBack ? files.back?.id : null, selfieFileId: files.selfie?.id ?? null },
      }),
    );
    if (res) {
      setDone(res.reference);
      router.refresh();
      return;
    }
  }

  // Jump back to the first step containing a server-side field error.
  const errorStep = error?.details?.fieldErrors ? STEP_FIELDS.findIndex((fields) => fields.some((f) => error.details?.fieldErrors?.[f])) : -1;
  useEffect(() => {
    if (errorStep >= 0) setStep((current) => (errorStep < current ? errorStep : current));
  }, [errorStep]);

  if (done) {
    return (
      <div className="rounded-2xl border border-positive/25 bg-ink-700 p-6">
        <p className="flex items-center gap-2 font-semibold text-white">
          <CheckCircle2 aria-hidden className="h-5 w-5 text-positive" />
          {t.onboarding.submittedTitle}
        </p>
        <p className="mt-2 text-sm text-mist-300">{fmt(t.onboarding.submittedBody, { reference: done })}</p>
        <ButtonLink href="/dashboard" className="mt-5">
          {t.nav.home}
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-ink-700">
      <ol className="flex border-b border-white/[0.06]">
        {t.onboarding.steps.map((label, i) => (
          <li key={label} className={cn("flex-1 border-b-2 px-2 py-3 text-center text-xs sm:text-sm", i === step ? "border-gold text-white" : i < step ? "border-gold/30 text-mist-300" : "border-transparent text-mist-500")}>
            <span className="num me-1">{i + 1}.</span>
            <span className="hidden sm:inline">{label}</span>
          </li>
        ))}
      </ol>

      <div className="space-y-5 p-5 sm:p-6">
        {step === 0 && (
          <>
            <div className="rounded-xl bg-ink-800 px-4 py-3 text-sm text-mist-300">
              <p className="font-medium text-white">{names.fullName}</p>
              <p>
                <span lang="ar">{names.nameAr}</span> <span className="text-mist-500">/</span> <span dir="ltr" lang="en">{names.nameEn}</span>
              </p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label={t.onboarding.dateOfBirth} htmlFor="dateOfBirth" error={fieldError("dateOfBirth")}>
                <Input id="dateOfBirth" type="date" dir="ltr" value={v.dateOfBirth} onChange={set("dateOfBirth")} />
              </Field>
              <Field label={t.onboarding.nationality} htmlFor="nationality" error={fieldError("nationality")}>
                <Select id="nationality" value={v.nationality} onChange={set("nationality")}>
                  {countryOptions}
                </Select>
              </Field>
              <Field label={t.onboarding.country} htmlFor="country" error={fieldError("country")}>
                <Select id="country" value={v.country} onChange={set("country")}>
                  {countryOptions}
                </Select>
              </Field>
              <Field label={t.onboarding.city} htmlFor="city" error={fieldError("city")}>
                <Input id="city" value={v.city} onChange={set("city")} />
              </Field>
            </div>
            <Field label={t.onboarding.addressLine} htmlFor="addressLine" hint={t.onboarding.addressHint} error={fieldError("addressLine")}>
              <Input id="addressLine" value={v.addressLine} onChange={set("addressLine")} />
            </Field>
          </>
        )}

        {step === 1 && (
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={t.onboarding.documentType} htmlFor="documentType" error={fieldError("documentType")}>
              <Select id="documentType" value={v.documentType} onChange={set("documentType")}>
                {(["NATIONAL_ID", "PASSPORT", "RESIDENCE_PERMIT"] as const).map((d) => (
                  <option key={d} value={d}>
                    {t.documentTypes[d]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.onboarding.documentNumber} htmlFor="documentNumber" error={fieldError("documentNumber")}>
              <Input id="documentNumber" dir="ltr" autoComplete="off" value={v.documentNumber} onChange={set("documentNumber")} />
            </Field>
            <Field label={t.onboarding.issuingCountry} htmlFor="issuingCountry" error={fieldError("issuingCountry")}>
              <Select id="issuingCountry" value={v.issuingCountry} onChange={set("issuingCountry")}>
                {countryOptions}
              </Select>
            </Field>
            <Field label={t.onboarding.expiryDate} htmlFor="expiryDate" error={fieldError("expiryDate")}>
              <Input id="expiryDate" type="date" dir="ltr" value={v.expiryDate} onChange={set("expiryDate")} />
            </Field>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <FileUpload id="front" purpose="KYC_DOCUMENT" label={t.onboarding.front} hint={t.onboarding.uploadHint} value={files.front} onUploaded={(f) => setFiles((s) => ({ ...s, front: f }))} error={fieldError("frontFileId")} />
            {needsBack && (
              <FileUpload id="back" purpose="KYC_DOCUMENT" label={t.onboarding.back} hint={t.onboarding.uploadHint} value={files.back} onUploaded={(f) => setFiles((s) => ({ ...s, back: f }))} error={fieldError("backFileId")} />
            )}
            <FileUpload id="selfie" purpose="KYC_DOCUMENT" label={`${t.onboarding.selfie} (${t.common.optional})`} hint={t.onboarding.uploadHint} value={files.selfie} onUploaded={(f) => setFiles((s) => ({ ...s, selfie: f }))} />
          </div>
        )}

        {step === 3 && (
          <div>
            <h2 className="font-semibold text-white">{t.onboarding.reviewTitle}</h2>
            <dl className="mt-3 divide-y divide-white/[0.06] rounded-xl bg-ink-800 text-sm">
              {[
                [t.onboarding.dateOfBirth, v.dateOfBirth],
                [t.onboarding.nationality, t.onboarding.countries[v.nationality as (typeof COUNTRY_CODES)[number]] ?? v.nationality],
                [t.onboarding.city, v.city],
                [t.onboarding.addressLine, v.addressLine],
                [t.onboarding.documentType, t.documentTypes[v.documentType as keyof typeof t.documentTypes]],
                [t.onboarding.documentNumber, `•••• ${v.documentNumber.slice(-4)}`],
                [t.onboarding.expiryDate, v.expiryDate],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 px-4 py-2.5">
                  <dt className="text-mist-400">{label}</dt>
                  <dd className="text-end text-white">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {message && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-sm text-negative">{message}</p>}

        <div className="flex justify-between gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
            {t.common.back}
          </Button>
          {step < 3 ? (
            <Button type="button" onClick={() => setStep((s) => s + 1)} disabled={!canContinue}>
              {t.common.next}
            </Button>
          ) : (
            <Button type="button" onClick={onSubmit} loading={pending}>
              {t.onboarding.submit}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
