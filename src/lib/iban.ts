import { normalizeDigits } from "./money";

/** ISO 13616 IBAN validation (mod-97). Iraqi IBANs are 23 characters: IQkk BBBB SSS AAAAAAAAAAAA. */
export function normalizeIban(input: string): string {
  return normalizeDigits(input).replace(/\s+/g, "").toUpperCase();
}

export function isValidIban(input: string, country?: string): boolean {
  const iban = normalizeIban(input);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  if (country && !iban.startsWith(country)) return false;
  if (iban.startsWith("IQ") && iban.length !== 23) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    const digits = code >= 65 && code <= 90 ? String(code - 55) : ch;
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}

export function maskIban(input: string): string {
  const iban = normalizeIban(input);
  return `${iban.slice(0, 4)} •••• •••• ${iban.slice(-4)}`;
}
