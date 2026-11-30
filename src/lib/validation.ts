import { z } from "zod";
import { CURRENCY_CODES, normalizeDigits } from "./money";
import { normalizeIraqiPhone } from "./phone";
import { isValidIban, normalizeIban } from "./iban";
import { ageInYears, parseDateOnly } from "./time";

/**
 * Shared request schemas (safe for client and server).
 * Error messages are i18n keys resolved by the UI (see src/lib/i18n/dictionaries).
 */
export const currencySchema = z.enum(CURRENCY_CODES, { errorMap: () => ({ message: "invalid_currency" }) });

export const emailSchema = z
  .string({ required_error: "required" })
  .trim()
  .toLowerCase()
  .min(1, "required")
  .max(254, "too_long")
  .email("invalid_email");

export const phoneSchema = z
  .string({ required_error: "required" })
  .trim()
  .min(1, "required")
  .transform((value, ctx) => {
    const phone = normalizeIraqiPhone(value);
    if (!phone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid_phone" });
      return z.NEVER;
    }
    return phone;
  });

const optionalPhoneSchema = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (!value) return undefined;
    const phone = normalizeIraqiPhone(value);
    if (!phone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid_phone" });
      return z.NEVER;
    }
    return phone;
  });

export const passwordSchema = z
  .string({ required_error: "required" })
  .min(10, "password_weak")
  .max(128, "too_long")
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "password_weak");

const personName = z.string({ required_error: "required" }).trim().min(2, "required").max(100, "too_long");
const shortText = (max: number) => z.string({ required_error: "required" }).trim().min(2, "required").max(max, "too_long");

export const registerSchema = z
  .object({
    fullName: personName,
    nameAr: personName.refine((v) => /[؀-ۿ]/.test(v), "arabic_required"),
    nameEn: personName.refine((v) => /^[A-Za-z][A-Za-z .'-]*$/.test(v), "latin_required"),
    phone: phoneSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string({ required_error: "required" }),
    acceptTerms: z.literal(true, { errorMap: () => ({ message: "must_accept" }) }),
    acceptPrivacy: z.literal(true, { errorMap: () => ({ message: "must_accept" }) }),
    locale: z.enum(["ar", "en"]).optional(),
  })
  .refine((d) => d.password === d.confirmPassword, { path: ["confirmPassword"], message: "password_mismatch" });

export const loginSchema = z.object({
  identifier: z.string({ required_error: "required" }).trim().min(3, "required").max(254, "too_long"),
  password: z.string({ required_error: "required" }).min(1, "required").max(128, "too_long"),
});

export const otpCodeSchema = z
  .string({ required_error: "required" })
  .transform((v) => normalizeDigits(v).replace(/\s/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, "invalid_code"));

export const otpSendSchema = z.object({ purpose: z.enum(["PHONE_VERIFICATION", "EMAIL_VERIFICATION", "LOGIN"]) });
export const otpVerifySchema = z.object({ purpose: z.enum(["PHONE_VERIFICATION", "EMAIL_VERIFICATION"]), code: otpCodeSchema });
export const loginOtpSchema = z.object({ code: otpCodeSchema });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "required"),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, { path: ["confirmPassword"], message: "password_mismatch" });

const dateOnlySchema = z.string({ required_error: "required" }).refine((v) => parseDateOnly(v) !== null, "invalid_date");
const countryCodeSchema = z.string({ required_error: "required" }).trim().toUpperCase().regex(/^[A-Z]{2}$/, "invalid_country");

export const kycSubmitSchema = z
  .object({
    dateOfBirth: dateOnlySchema
      .refine((v) => {
        const d = parseDateOnly(v);
        return !!d && ageInYears(d) >= 18;
      }, "underage")
      .refine((v) => {
        const d = parseDateOnly(v);
        return !!d && ageInYears(d) <= 120;
      }, "invalid_date"),
    nationality: countryCodeSchema,
    country: countryCodeSchema,
    city: shortText(80),
    addressLine: shortText(200),
    documentType: z.enum(["NATIONAL_ID", "PASSPORT", "RESIDENCE_PERMIT"]),
    documentNumber: z
      .string({ required_error: "required" })
      .trim()
      .transform((v) => normalizeDigits(v).toUpperCase().replace(/\s/g, ""))
      .pipe(z.string().regex(/^[A-Z0-9-]{5,20}$/, "invalid_document_number")),
    issuingCountry: countryCodeSchema,
    expiryDate: dateOnlySchema.refine((v) => {
      const d = parseDateOnly(v);
      return !!d && d.getTime() > Date.now();
    }, "document_expired"),
    frontFileId: z.string({ required_error: "required" }).min(1, "required"),
    backFileId: z.string().optional().nullable(),
    selfieFileId: z.string().optional().nullable(),
  })
  .refine((d) => d.documentType === "PASSPORT" || !!d.backFileId, { path: ["backFileId"], message: "required" });

export const amountInputSchema = z.string({ required_error: "required" }).trim().min(1, "required").max(24, "invalid_amount");

export const depositSchema = z.object({
  currency: currencySchema,
  amount: amountInputSchema,
  method: z.enum(["BANK_TRANSFER", "PARTNER_AGENT"]),
});

export const withdrawalSchema = z.object({
  currency: currencySchema,
  amount: amountInputSchema,
  bankName: shortText(80),
  accountHolder: shortText(100),
  iban: z
    .string({ required_error: "required" })
    .transform(normalizeIban)
    .refine((v) => isValidIban(v, "IQ"), "invalid_iban"),
});

export const transferSchema = z.object({
  currency: currencySchema,
  amount: amountInputSchema,
  recipientPhone: phoneSchema,
  note: z.string().trim().max(140, "too_long").optional(),
});

export const deliveryAddressSchema = z.object({
  governorate: shortText(60),
  city: shortText(60),
  district: shortText(80),
  street: z.string().trim().max(120, "too_long").optional().default(""),
  landmark: z.string({ required_error: "required" }).trim().min(3, "required").max(160, "too_long"),
  contactPhone: phoneSchema,
});

export const cardRequestSchema = z
  .object({
    form: z.enum(["VIRTUAL", "PHYSICAL"]),
    network: z.enum(["VISA", "MASTERCARD"]),
    productType: z.enum(["DEBIT", "PREPAID"]),
    currency: currencySchema,
    deliveryAddress: deliveryAddressSchema.optional(),
  })
  .refine((d) => d.form === "VIRTUAL" || !!d.deliveryAddress, { path: ["deliveryAddress"], message: "required" });

export const cardActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("freeze") }),
  z.object({ action: z.literal("unfreeze") }),
  z.object({ action: z.literal("activate") }),
  z.object({
    action: z.literal("replace"),
    reason: z.enum(["LOST", "STOLEN", "DAMAGED"]),
    deliveryAddress: deliveryAddressSchema.optional(),
  }),
]);

export const cardControlsSchema = z.object({
  onlinePaymentsEnabled: z.boolean().optional(),
  internationalPaymentsEnabled: z.boolean().optional(),
  perTransactionLimit: amountInputSchema.nullable().optional(),
  dailyLimit: amountInputSchema.nullable().optional(),
  monthlyLimit: amountInputSchema.nullable().optional(),
});

export const TICKET_CATEGORIES = ["ACCOUNT", "KYC", "WALLET", "CARDS", "TRANSACTIONS", "TECHNICAL", "COMPLAINT", "OTHER"] as const;

export const ticketCreateSchema = z.object({
  category: z.enum(TICKET_CATEGORIES),
  priority: z.enum(["LOW", "NORMAL", "HIGH"]).default("NORMAL"),
  subject: z.string({ required_error: "required" }).trim().min(3, "required").max(140, "too_long"),
  message: z.string({ required_error: "required" }).trim().min(5, "required").max(4000, "too_long"),
  attachmentIds: z.array(z.string()).max(3, "too_many_files").default([]),
});

export const ticketReplySchema = z.object({
  message: z.string({ required_error: "required" }).trim().min(1, "required").max(4000, "too_long"),
  attachmentIds: z.array(z.string()).max(3, "too_many_files").default([]),
});

export const contactSchema = z.object({
  name: personName,
  email: emailSchema,
  phone: optionalPhoneSchema,
  subject: z.string({ required_error: "required" }).trim().min(3, "required").max(140, "too_long"),
  message: z.string({ required_error: "required" }).trim().min(10, "required").max(4000, "too_long"),
  /** Honeypot: must stay empty. */
  website: z.string().max(0).optional(),
});

export const localeSchema = z.object({ locale: z.enum(["ar", "en"]) });

export type RegisterInput = z.infer<typeof registerSchema>;
export type KycSubmitInput = z.infer<typeof kycSubmitSchema>;
export type CardRequestInput = z.infer<typeof cardRequestSchema>;
export type DeliveryAddress = z.infer<typeof deliveryAddressSchema>;
