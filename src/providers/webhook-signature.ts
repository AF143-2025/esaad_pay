import { createHmac, timingSafeEqual } from "node:crypto";
import { AppError } from "@/lib/errors";

/**
 * HMAC-SHA256 webhook signatures with replay protection.
 * Header format: `t=<unix seconds>,v1=<hex(hmac_sha256(secret, "<t>.<rawBody>"))>`.
 * Used by the sandbox provider. Production adapters implement their partner's documented scheme,
 * but must keep the same guarantees: signature over the raw body, constant-time comparison,
 * timestamp tolerance, and idempotent processing by event id.
 */
export const DEFAULT_TOLERANCE_SEC = 300;

export function computeSignature(secret: string, timestamp: number, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
}

export function signPayload(rawBody: string, secret: string, timestamp: number = Math.floor(Date.now() / 1000)): string {
  return `t=${timestamp},v1=${computeSignature(secret, timestamp, rawBody)}`;
}

export function verifySignatureHeader(
  rawBody: string,
  header: string | null,
  secret: string,
  options: { toleranceSec?: number; nowMs?: number } = {},
): void {
  if (!header) throw new AppError("INVALID_SIGNATURE", "Missing webhook signature");
  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const idx = part.indexOf("=");
      return [part.slice(0, idx).trim(), part.slice(idx + 1).trim()];
    }),
  );
  const timestamp = Number(parts.t);
  const signature = parts.v1;
  if (!Number.isInteger(timestamp) || !signature || !/^[0-9a-f]{64}$/.test(signature)) {
    throw new AppError("INVALID_SIGNATURE", "Malformed webhook signature");
  }
  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSec - timestamp) > (options.toleranceSec ?? DEFAULT_TOLERANCE_SEC)) {
    throw new AppError("INVALID_SIGNATURE", "Webhook timestamp outside tolerance");
  }
  const expected = Buffer.from(computeSignature(secret, timestamp, rawBody), "hex");
  const received = Buffer.from(signature, "hex");
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    throw new AppError("INVALID_SIGNATURE", "Invalid webhook signature");
  }
}
