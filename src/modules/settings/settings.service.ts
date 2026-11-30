import { z } from "zod";
import { prisma, type Db } from "@/database/client";
import type { CurrencyCode, FeeRule } from "@/lib/money";
import { AppError } from "@/lib/errors";

/**
 * Configurable business settings (fees, limits, card rules, currency availability, AML thresholds).
 * Stored as JSON in system_settings; amounts are integer strings in minor units.
 * Changes go through the maker-checker approval workflow (modules/approvals).
 *
 * The defaults below are SAMPLE values for development only. Real values must be agreed with the
 * licensed partner and approved by compliance/finance before launch.
 */
const minor = z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]).transform((v) => BigInt(v));
const perCurrency = <T extends z.ZodTypeAny>(schema: T) => z.object({ IQD: schema, USD: schema });

const feeRuleSchema = z.object({
  fixedMinor: minor,
  bps: z.number().int().min(0).max(10_000),
  minMinor: minor,
  maxMinor: minor.nullable(),
});

export const settingSchemas = {
  fees: z.object({
    transfer: perCurrency(feeRuleSchema),
    withdrawal: perCurrency(feeRuleSchema),
    deposit: perCurrency(feeRuleSchema),
    cardVirtual: perCurrency(feeRuleSchema),
    cardPhysical: perCurrency(feeRuleSchema),
    cardReplacement: perCurrency(feeRuleSchema),
  }),
  limits: perCurrency(
    z.object({
      minTransactionMinor: minor,
      perTransactionMaxMinor: minor,
      dailyOutgoingMaxMinor: minor,
      monthlyOutgoingMaxMinor: minor,
      depositPerTransactionMaxMinor: minor,
      maxBalanceMinor: minor,
    }),
  ),
  cards: z.object({
    maxActiveCardsPerCustomer: z.number().int().min(1).max(20),
    networks: z.array(z.enum(["VISA", "MASTERCARD"])).min(1),
    productTypes: z.array(z.enum(["DEBIT", "PREPAID"])).min(1),
    forms: z.array(z.enum(["VIRTUAL", "PHYSICAL"])).min(1),
    currencies: z.array(z.enum(["IQD", "USD"])).min(1),
    maxPerTransactionMinor: perCurrency(minor),
    maxDailyMinor: perCurrency(minor),
    maxMonthlyMinor: perCurrency(minor),
  }),
  currencies: z.object({ enabled: z.array(z.enum(["IQD", "USD"])).min(1) }),
  transfers: z.object({ recipientMustBeKycApproved: z.boolean() }),
  aml: z.object({
    largeTransactionMinor: perCurrency(minor),
    velocityCount: z.number().int().min(2).max(1000),
    velocityWindowMinutes: z.number().int().min(1).max(1440),
    structuringCount: z.number().int().min(2).max(100),
    structuringWindowHours: z.number().int().min(1).max(168),
    newAccountDays: z.number().int().min(1).max(365),
  }),
} as const;

export type SettingKey = keyof typeof settingSchemas;
export type SettingValue<K extends SettingKey> = z.infer<(typeof settingSchemas)[K]>;
export const SETTING_KEYS = Object.keys(settingSchemas) as SettingKey[];

const fee = (fixedMinor: string, bps = 0, minMinor = "0", maxMinor: string | null = null) => ({ fixedMinor, bps, minMinor, maxMinor });

export const DEFAULT_SETTINGS: Record<SettingKey, unknown> = {
  fees: {
    transfer: { IQD: fee("0"), USD: fee("0") },
    withdrawal: { IQD: fee("1000000", 50, "1000000", "25000000"), USD: fee("100", 50, "100", "2000") },
    deposit: { IQD: fee("0"), USD: fee("0") },
    cardVirtual: { IQD: fee("7500000"), USD: fee("500") },
    cardPhysical: { IQD: fee("20000000"), USD: fee("1500") },
    cardReplacement: { IQD: fee("15000000"), USD: fee("1000") },
  },
  limits: {
    IQD: {
      minTransactionMinor: "1000000",
      perTransactionMaxMinor: "5000000000",
      dailyOutgoingMaxMinor: "10000000000",
      monthlyOutgoingMaxMinor: "50000000000",
      depositPerTransactionMaxMinor: "10000000000",
      maxBalanceMinor: "100000000000",
    },
    USD: {
      minTransactionMinor: "100",
      perTransactionMaxMinor: "500000",
      dailyOutgoingMaxMinor: "1000000",
      monthlyOutgoingMaxMinor: "3000000",
      depositPerTransactionMaxMinor: "1000000",
      maxBalanceMinor: "5000000",
    },
  },
  cards: {
    maxActiveCardsPerCustomer: 4,
    networks: ["VISA", "MASTERCARD"],
    productTypes: ["DEBIT", "PREPAID"],
    forms: ["VIRTUAL", "PHYSICAL"],
    currencies: ["USD", "IQD"],
    maxPerTransactionMinor: { IQD: "3000000000", USD: "250000" },
    maxDailyMinor: { IQD: "6000000000", USD: "500000" },
    maxMonthlyMinor: { IQD: "30000000000", USD: "2000000" },
  },
  currencies: { enabled: ["IQD", "USD"] },
  transfers: { recipientMustBeKycApproved: true },
  aml: {
    largeTransactionMinor: { IQD: "9000000000", USD: "600000" },
    velocityCount: 10,
    velocityWindowMinutes: 60,
    structuringCount: 3,
    structuringWindowHours: 24,
    newAccountDays: 7,
  },
};

export async function getSetting<K extends SettingKey>(key: K, db: Db = prisma): Promise<SettingValue<K>> {
  const row = await db.systemSetting.findUnique({ where: { key } });
  const raw = row?.value ?? DEFAULT_SETTINGS[key];
  const parsed = settingSchemas[key].safeParse(raw);
  if (!parsed.success) {
    throw new AppError("INTERNAL_ERROR", `System setting "${key}" is invalid`);
  }
  return parsed.data as SettingValue<K>;
}

export function validateSettingValue(key: SettingKey, value: unknown): void {
  const parsed = settingSchemas[key].safeParse(value);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", `Invalid value for setting "${key}"`, { issues: parsed.error.issues });
  }
}

export async function getFeeRule(
  kind: keyof SettingValue<"fees">,
  currency: CurrencyCode,
  db: Db = prisma,
): Promise<FeeRule> {
  const fees = await getSetting("fees", db);
  return fees[kind][currency];
}

export async function assertCurrencyEnabled(currency: CurrencyCode, db: Db = prisma): Promise<void> {
  const { enabled } = await getSetting("currencies", db);
  if (!enabled.includes(currency)) {
    throw new AppError("CURRENCY_UNAVAILABLE", `${currency} is not currently available`);
  }
}
