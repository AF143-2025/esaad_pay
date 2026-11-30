/**
 * Money utilities. All amounts are BigInt integers in ISO 4217 minor units.
 * Floating point is never used for money: parsing and formatting are string/BigInt based.
 *
 * IQD uses ISO 4217 exponent 3 (fils) for network compatibility, while customers enter and see
 * whole dinars (inputDecimals = 0). USD uses exponent 2 (cents).
 */
export const CURRENCY_CODES = ["IQD", "USD"] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

export interface CurrencyMeta {
  code: CurrencyCode;
  exponent: number;
  inputDecimals: number;
  displayDecimals: number;
  symbol: { ar: string; en: string };
  name: { ar: string; en: string };
}

export const CURRENCIES: Record<CurrencyCode, CurrencyMeta> = {
  IQD: {
    code: "IQD",
    exponent: 3,
    inputDecimals: 0,
    displayDecimals: 0,
    symbol: { ar: "د.ع", en: "IQD" },
    name: { ar: "دينار عراقي", en: "Iraqi Dinar" },
  },
  USD: {
    code: "USD",
    exponent: 2,
    inputDecimals: 2,
    displayDecimals: 2,
    symbol: { ar: "$", en: "$" },
    name: { ar: "دولار أمريكي", en: "US Dollar" },
  },
};

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === "string" && (CURRENCY_CODES as readonly string[]).includes(value);
}

const DIGIT_MAP: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
  "٫": ".", "٬": "",
};

/** Converts Arabic-Indic / Persian digits and separators to ASCII. */
export function normalizeDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹٫٬]/g, (ch) => DIGIT_MAP[ch] ?? ch);
}

export function minorUnitFactor(currency: CurrencyCode): bigint {
  return 10n ** BigInt(CURRENCIES[currency].exponent);
}

/** Smallest amount a customer can transact (IQD: 1 dinar = 1000 minor, USD: 1 cent). */
export function smallestUsableUnit(currency: CurrencyCode): bigint {
  const meta = CURRENCIES[currency];
  return 10n ** BigInt(meta.exponent - meta.inputDecimals);
}

export function roundHalfUpToUnit(value: bigint, unit: bigint): bigint {
  if (unit <= 0n) throw new MoneyError("unit must be positive");
  if (value < 0n) return -roundHalfUpToUnit(-value, unit);
  const quotient = value / unit;
  const remainder = value % unit;
  return (remainder * 2n >= unit ? quotient + 1n : quotient) * unit;
}

export function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new MoneyError("denominator must be positive");
  if (numerator < 0n) return -roundHalfUpDiv(-numerator, denominator);
  const q = numerator / denominator;
  const r = numerator % denominator;
  return r * 2n >= denominator ? q + 1n : q;
}

/**
 * Parses a customer-entered amount ("25,000", "25000", "1250.50", "٢٥٠٠٠") into minor units.
 * Rejects negatives, exponents, and more decimals than the currency allows for input.
 */
export function parseAmountToMinor(input: string, currency: CurrencyCode): bigint {
  if (typeof input !== "string") throw new MoneyError("Amount must be a string");
  const meta = CURRENCIES[currency];
  const cleaned = normalizeDigits(input).replace(/[\s,]/g, "");
  const pattern =
    meta.inputDecimals > 0 ? new RegExp(`^(\\d{1,13})(?:\\.(\\d{1,${meta.inputDecimals}}))?$`) : /^(\d{1,13})$/;
  const match = pattern.exec(cleaned);
  if (!match) throw new MoneyError("Invalid amount");
  const major = BigInt(match[1]);
  const fraction = (match[2] ?? "").padEnd(meta.exponent, "0");
  return major * minorUnitFactor(currency) + BigInt(fraction || "0");
}

/** Plain decimal string without grouping, e.g. 25000000n IQD -> "25000", 125050n USD -> "1250.50". */
export function minorToDecimalString(minor: bigint, currency: CurrencyCode, decimals?: number): string {
  const meta = CURRENCIES[currency];
  const places = decimals ?? meta.displayDecimals;
  if (places > meta.exponent || places < 0) throw new MoneyError("Invalid decimals");
  const negative = minor < 0n;
  let abs = negative ? -minor : minor;
  const drop = meta.exponent - places;
  if (drop > 0) {
    const unit = 10n ** BigInt(drop);
    abs = roundHalfUpToUnit(abs, unit) / unit;
  }
  const digits = abs.toString().padStart(places + 1, "0");
  const intPart = places > 0 ? digits.slice(0, -places) : digits;
  const fracPart = places > 0 ? digits.slice(-places) : "";
  return `${negative ? "-" : ""}${intPart}${fracPart ? `.${fracPart}` : ""}`;
}

export function groupThousands(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export interface FormatMoneyOptions {
  signDisplay?: "auto" | "always" | "never";
  withSymbol?: boolean;
}

/** Display string with Western digits, e.g. "25,000 د.ع", "25,000 IQD", "$1,250.50". */
export function formatMoney(
  minor: bigint,
  currency: CurrencyCode,
  locale: "ar" | "en" = "en",
  options: FormatMoneyOptions = {},
): string {
  const { number, sign } = formatMoneyParts(minor, currency, options.signDisplay);
  if (options.withSymbol === false) return `${sign}${number}`;
  if (currency === "USD") return `${sign}$${number}`;
  return locale === "ar" ? `${sign}${number} ${CURRENCIES.IQD.symbol.ar}` : `${sign}${number} IQD`;
}

export function formatMoneyParts(
  minor: bigint,
  currency: CurrencyCode,
  signDisplay: FormatMoneyOptions["signDisplay"] = "auto",
): { number: string; sign: string } {
  const plain = minorToDecimalString(minor < 0n ? -minor : minor, currency);
  const [intPart, fracPart] = plain.split(".");
  const number = fracPart ? `${groupThousands(intPart)}.${fracPart}` : groupThousands(intPart);
  let sign = "";
  if (signDisplay !== "never") {
    if (minor < 0n) sign = "-";
    else if (signDisplay === "always" && minor > 0n) sign = "+";
  }
  return { number, sign };
}

export function sumMinor(values: readonly bigint[]): bigint {
  return values.reduce((acc, v) => acc + v, 0n);
}

export interface FeeRule {
  fixedMinor: bigint;
  /** basis points: 100 bps = 1% */
  bps: number;
  minMinor: bigint;
  maxMinor: bigint | null;
}

/** fee = fixed + amount × bps / 10,000, clamped to [min, max], rounded to the smallest usable unit. */
export function calculateFee(amountMinor: bigint, rule: FeeRule, currency: CurrencyCode): bigint {
  if (amountMinor <= 0n) return 0n;
  if (!Number.isInteger(rule.bps) || rule.bps < 0 || rule.bps > 10_000) throw new MoneyError("Invalid fee bps");
  let fee = rule.fixedMinor + roundHalfUpDiv(amountMinor * BigInt(rule.bps), 10_000n);
  if (fee < rule.minMinor) fee = rule.minMinor;
  if (rule.maxMinor !== null && fee > rule.maxMinor) fee = rule.maxMinor;
  if (fee <= 0n) return 0n;
  return roundHalfUpToUnit(fee, smallestUsableUnit(currency));
}

/** JSON-safe fee rule for passing to client components. */
export interface FeeRuleView {
  fixedMinor: string;
  bps: number;
  minMinor: string;
  maxMinor: string | null;
}

export function feeRuleToView(rule: FeeRule): FeeRuleView {
  return { fixedMinor: rule.fixedMinor.toString(), bps: rule.bps, minMinor: rule.minMinor.toString(), maxMinor: rule.maxMinor === null ? null : rule.maxMinor.toString() };
}

export function feeRuleFromView(view: FeeRuleView): FeeRule {
  return { fixedMinor: BigInt(view.fixedMinor), bps: view.bps, minMinor: BigInt(view.minMinor), maxMinor: view.maxMinor === null ? null : BigInt(view.maxMinor) };
}

/** Exchange rates are stored as decimals and converted to fixed-point BigInt with 8 decimals. */
export const RATE_SCALE = 100_000_000n;

export function decimalRateToScaled(rate: string): bigint {
  const match = /^(\d{1,12})(?:\.(\d{1,8}))?$/.exec(normalizeDigits(rate.trim()));
  if (!match) throw new MoneyError("Invalid exchange rate");
  const scaled = BigInt(match[1]) * RATE_SCALE + BigInt((match[2] ?? "").padEnd(8, "0") || "0");
  if (scaled <= 0n) throw new MoneyError("Exchange rate must be positive");
  return scaled;
}

/**
 * Converts minor units between currencies with a rate expressed as "units of `to` per 1 unit of `from`".
 * Used for reporting equivalents only; never invents rates (they come from an approved ExchangeRate record).
 */
export function convertMinor(amountMinor: bigint, from: CurrencyCode, to: CurrencyCode, rateScaled: bigint): bigint {
  if (from === to) return amountMinor;
  const numerator = amountMinor * rateScaled * minorUnitFactor(to);
  const denominator = minorUnitFactor(from) * RATE_SCALE;
  return roundHalfUpDiv(numerator, denominator);
}
