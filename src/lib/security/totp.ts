import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** RFC 4226 (HOTP) / RFC 6238 (TOTP) implementation for administrator MFA. */
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx === -1) throw new Error("Invalid base32 character");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function hotp(secret: Buffer, counter: number, digits = 6): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", secret).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return (binary % 10 ** digits).toString().padStart(digits, "0");
}

export function totpStep(nowMs: number = Date.now(), periodSec = 30): number {
  return Math.floor(nowMs / 1000 / periodSec);
}

export function generateTotp(secretBase32: string, nowMs: number = Date.now(), digits = 6): string {
  return hotp(base32Decode(secretBase32), totpStep(nowMs), digits);
}

export interface TotpVerifyOptions {
  nowMs?: number;
  /** Accepted clock drift in 30s steps on each side. */
  window?: number;
  /** Replay protection: codes at or before this step are rejected. */
  lastUsedStep?: number | null;
}

export function verifyTotp(secretBase32: string, code: string, options: TotpVerifyOptions = {}): { valid: boolean; step?: number } {
  if (!/^\d{6}$/.test(code)) return { valid: false };
  const key = base32Decode(secretBase32);
  const current = totpStep(options.nowMs ?? Date.now());
  const window = options.window ?? 1;
  for (let i = -window; i <= window; i++) {
    const step = current + i;
    if (options.lastUsedStep !== null && options.lastUsedStep !== undefined && step <= options.lastUsedStep) continue;
    const expected = Buffer.from(hotp(key, step));
    if (timingSafeEqual(expected, Buffer.from(code))) return { valid: true, step };
  }
  return { valid: false };
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpAuthUri(secretBase32: string, accountLabel: string, issuer = "ESAAD PAY"): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountLabel)}`;
  const params = new URLSearchParams({ secret: secretBase32, issuer, algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${label}?${params.toString()}`;
}
