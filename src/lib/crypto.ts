import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { getEnv } from "./env";

/**
 * Symmetric encryption for data at rest (AES-256-GCM, random 96-bit IV, 128-bit tag).
 * Binary layout: [version=1][iv 12][tag 16][ciphertext]. String form: "v1.<base64url>".
 * Rotation: introduce a new version byte bound to a new key and re-encrypt lazily.
 */
const BINARY_VERSION = 1;
const STRING_PREFIX = "v1";

function encryptionKey(): Buffer {
  return Buffer.from(getEnv().ENCRYPTION_KEY, "hex");
}

export function encryptBuffer(plain: Buffer, aad?: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  if (aad) cipher.setAAD(Buffer.from(aad, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from([BINARY_VERSION]), iv, cipher.getAuthTag(), encrypted]);
}

export function decryptBuffer(payload: Buffer, aad?: string): Buffer {
  if (payload.length < 29 || payload[0] !== BINARY_VERSION) throw new Error("Unsupported ciphertext");
  const iv = payload.subarray(1, 13);
  const tag = payload.subarray(13, 29);
  const data = payload.subarray(29);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  if (aad) decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

export function encryptString(plain: string, aad?: string): string {
  return `${STRING_PREFIX}.${encryptBuffer(Buffer.from(plain, "utf8"), aad).toString("base64url")}`;
}

export function decryptString(payload: string, aad?: string): string {
  const [prefix, body] = payload.split(".");
  if (prefix !== STRING_PREFIX || !body) throw new Error("Unsupported ciphertext");
  return decryptBuffer(Buffer.from(body, "base64url"), aad).toString("utf8");
}

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function hmacSha256Hex(keyHexOrText: string, data: string): string {
  const key = /^[0-9a-fA-F]{64}$/.test(keyHexOrText) ? Buffer.from(keyHexOrText, "hex") : Buffer.from(keyHexOrText);
  return createHmac("sha256", key).update(data, "utf8").digest("hex");
}

/** Keyed, deterministic index for encrypted values (e.g. ID document numbers) to detect duplicates. */
export function blindIndex(value: string): string {
  const normalized = value.normalize("NFKC").replace(/[\s-]+/g, "").toUpperCase();
  return hmacSha256Hex(getEnv().BLIND_INDEX_KEY, `bi:${normalized}`);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function randomDigits(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += randomInt(0, 10).toString();
  return out;
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}
