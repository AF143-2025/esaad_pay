import { normalizeDigits } from "./money";

/**
 * Iraqi mobile numbers: +964 7XX XXX XXXX.
 * Accepts 07XXXXXXXXX, 7XXXXXXXXX, 9647XXXXXXXXX, +9647XXXXXXXXX, 009647XXXXXXXXX (Arabic digits too).
 * Returns E.164 (+9647XXXXXXXXX) or null.
 */
export const IRAQ_COUNTRY_CODE = "+964";

export function normalizeIraqiPhone(input: string): string | null {
  let digits = normalizeDigits(input).replace(/[\s\-().]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("964")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  if (!/^7\d{9}$/.test(digits)) return null;
  return `${IRAQ_COUNTRY_CODE}${digits}`;
}

export function maskPhone(e164: string): string {
  if (e164.length < 8) return "•••";
  return `${e164.slice(0, 7)}•••${e164.slice(-3)}`;
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "•••";
  return `${user.slice(0, 2)}${"•".repeat(Math.max(2, Math.min(5, user.length - 2)))}@${domain}`;
}

export function formatIraqiPhone(e164: string): string {
  const m = /^\+964(7\d{2})(\d{3})(\d{4})$/.exec(e164);
  return m ? `+964 ${m[1]} ${m[2]} ${m[3]}` : e164;
}
