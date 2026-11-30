import { describe, expect, it } from "vitest";
import { blindIndex, decryptBuffer, decryptString, encryptBuffer, encryptString, hmacSha256Hex, safeEqual } from "@/lib/crypto";
import { base32Decode, base32Encode, generateTotp, hotp, verifyTotp } from "@/lib/security/totp";
import { hashPassword, passwordPolicyIssues, verifyPassword } from "@/lib/security/password";
import { signPayload, verifySignatureHeader } from "@/providers/webhook-signature";

describe("AES-256-GCM encryption", () => {
  it("round-trips strings and buffers with a random IV", () => {
    const a = encryptString("4111 national id", "ctx");
    const b = encryptString("4111 national id", "ctx");
    expect(a).not.toBe(b);
    expect(decryptString(a, "ctx")).toBe("4111 national id");
    const buf = Buffer.from([1, 2, 3, 4]);
    expect(decryptBuffer(encryptBuffer(buf)).equals(buf)).toBe(true);
  });

  it("detects tampering and wrong associated data", () => {
    const payload = encryptBuffer(Buffer.from("secret"), "file:1");
    const tampered = Buffer.from(payload);
    tampered[tampered.length - 1] ^= 0xff;
    expect(() => decryptBuffer(tampered, "file:1")).toThrow();
    expect(() => decryptBuffer(payload, "file:2")).toThrow();
  });

  it("computes stable blind indexes that ignore spacing and case", () => {
    expect(blindIndex("ab 12-34")).toBe(blindIndex("AB1234"));
    expect(blindIndex("AB1234")).not.toBe(blindIndex("AB1235"));
    expect(hmacSha256Hex("k", "x")).toHaveLength(64);
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
  });
});

describe("TOTP (RFC 4226 / RFC 6238)", () => {
  const rfcSecret = Buffer.from("12345678901234567890", "ascii");

  it("matches the RFC 4226 HOTP test vectors", () => {
    const expected = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
    expected.forEach((code, counter) => expect(hotp(rfcSecret, counter)).toBe(code));
  });

  it("matches the RFC 6238 SHA-1 vectors (8 digits)", () => {
    const vectors: Array<[number, string]> = [
      [59, "94287082"],
      [1_111_111_109, "07081804"],
      [1_111_111_111, "14050471"],
      [1_234_567_890, "89005924"],
      [2_000_000_000, "69279037"],
    ];
    for (const [seconds, code] of vectors) expect(hotp(rfcSecret, Math.floor(seconds / 30), 8)).toBe(code);
  });

  it("base32 round-trips and verifies with drift window and replay protection", () => {
    const secret = base32Encode(rfcSecret);
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret).equals(rfcSecret)).toBe(true);
    const now = 1_700_000_000_000;
    const code = generateTotp(secret, now);
    const result = verifyTotp(secret, code, { nowMs: now });
    expect(result.valid).toBe(true);
    expect(verifyTotp(secret, generateTotp(secret, now - 30_000), { nowMs: now }).valid).toBe(true);
    expect(verifyTotp(secret, generateTotp(secret, now - 120_000), { nowMs: now }).valid).toBe(false);
    expect(verifyTotp(secret, code, { nowMs: now, lastUsedStep: result.step }).valid).toBe(false);
    expect(verifyTotp(secret, "12345", { nowMs: now }).valid).toBe(false);
  });
});

describe("passwords", () => {
  it("hashes with argon2id and verifies", async () => {
    const hash = await hashPassword("Correct-Horse-42");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hash, "Correct-Horse-42")).toBe(true);
    expect(await verifyPassword(hash, "wrong-Horse-42")).toBe(false);
  });

  it("enforces the password policy", () => {
    expect(passwordPolicyIssues("short1")).toContain("password_weak");
    expect(passwordPolicyIssues("onlyletterslong")).toContain("password_weak");
    expect(passwordPolicyIssues("baghdad123")).toContain("password_common");
    expect(passwordPolicyIssues("ahmedsecure99", { email: "ahmed@example.test" })).toContain("password_contains_identity");
    expect(passwordPolicyIssues("Xy7-strong-pass-2026")).toEqual([]);
  });
});

describe("webhook signatures", () => {
  const secret = "test-secret-with-enough-entropy-123456";
  const body = JSON.stringify({ id: "evt_1", type: "deposit.completed" });

  it("accepts a valid signature", () => {
    const now = 1_700_000_000_000;
    expect(() => verifySignatureHeader(body, signPayload(body, secret, now / 1000), secret, { nowMs: now })).not.toThrow();
  });

  it("rejects tampered bodies, wrong secrets, stale timestamps and malformed headers", () => {
    const now = 1_700_000_000_000;
    const header = signPayload(body, secret, now / 1000);
    expect(() => verifySignatureHeader(`${body} `, header, secret, { nowMs: now })).toThrow(/Invalid/);
    expect(() => verifySignatureHeader(body, header, "other-secret", { nowMs: now })).toThrow(/Invalid/);
    expect(() => verifySignatureHeader(body, header, secret, { nowMs: now + 301_000 })).toThrow(/tolerance/);
    expect(() => verifySignatureHeader(body, null, secret)).toThrow(/Missing/);
    expect(() => verifySignatureHeader(body, "t=abc,v1=zz", secret)).toThrow(/Malformed/);
  });
});
