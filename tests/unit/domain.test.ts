import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { isValidIban, maskIban } from "@/lib/iban";
import { maskPhone, normalizeIraqiPhone } from "@/lib/phone";
import { ALL_PERMISSIONS, ROLES, roleHasPermission } from "@/modules/admin/rbac";
import { balanceDelta, validatePostingLines } from "@/modules/ledger/ledger.service";
import { backoffDelayMs, createProviderHttpClient } from "@/providers/http-client";
import { detectMimeType, sanitizeFilename } from "@/services/storage/file-storage";

describe("double-entry posting validation", () => {
  const line = (direction: "DEBIT" | "CREDIT", amountMinor: bigint, accountId = "a") => ({ accountId, direction, amountMinor });

  it("accepts balanced postings", () => {
    expect(() => validatePostingLines([line("DEBIT", 500n), line("CREDIT", 300n, "b"), line("CREDIT", 200n, "c")])).not.toThrow();
  });

  it("rejects unbalanced, single-line, zero and negative postings", () => {
    expect(() => validatePostingLines([line("DEBIT", 500n), line("CREDIT", 499n)])).toThrow(/not balanced/);
    expect(() => validatePostingLines([line("DEBIT", 500n)])).toThrow(/at least two/);
    expect(() => validatePostingLines([line("DEBIT", 0n), line("CREDIT", 0n)])).toThrow(/positive/);
    expect(() => validatePostingLines([line("DEBIT", -5n), line("CREDIT", -5n)])).toThrow(/positive/);
  });

  it("computes balance deltas from the account's normal side", () => {
    expect(balanceDelta("CREDIT", "CREDIT", 100n)).toBe(100n);
    expect(balanceDelta("CREDIT", "DEBIT", 100n)).toBe(-100n);
    expect(balanceDelta("DEBIT", "DEBIT", 100n)).toBe(100n);
  });
});

describe("role-based access control", () => {
  it("gives the super admin every permission", () => {
    expect(ROLES.SUPER_ADMIN.permissions).toEqual(ALL_PERMISSIONS);
  });

  it("keeps the auditor read-only", () => {
    const writes = ROLES.READ_ONLY_AUDITOR.permissions.filter((p) => !p.endsWith(".read") && p !== "dashboard.view");
    expect(writes).toEqual([]);
  });

  it("separates duties", () => {
    expect(roleHasPermission("CUSTOMER_SUPPORT", "kyc.decide")).toBe(false);
    expect(roleHasPermission("CUSTOMER_SUPPORT", "adjustments.create")).toBe(false);
    expect(roleHasPermission("OPERATIONS_MANAGER", "adjustments.approve")).toBe(false);
    expect(roleHasPermission("OPERATIONS_MANAGER", "kyc.decide")).toBe(false);
    expect(roleHasPermission("COMPLIANCE_OFFICER", "kyc.decide")).toBe(true);
    expect(roleHasPermission("COMPLIANCE_OFFICER", "compliance.str.approve")).toBe(true);
    expect(roleHasPermission("FINANCE_OFFICER", "adjustments.approve")).toBe(true);
    expect(roleHasPermission("FINANCE_OFFICER", "sandbox.simulate")).toBe(false);
  });

  it("references only known permissions", () => {
    for (const role of Object.values(ROLES)) for (const p of role.permissions) expect(ALL_PERMISSIONS).toContain(p);
  });
});

describe("Iraqi phone numbers", () => {
  it.each(["07701234567", "7701234567", "9647701234567", "+9647701234567", "009647701234567", "٠٧٧٠١٢٣٤٥٦٧", "+964 770 123 4567"])(
    "normalizes %s",
    (input) => expect(normalizeIraqiPhone(input)).toBe("+9647701234567"),
  );

  it.each(["0612345678", "+9647701234", "+96477012345678", "+15551234567", "hello"])("rejects %s", (input) => {
    expect(normalizeIraqiPhone(input)).toBeNull();
  });

  it("masks for display", () => {
    expect(maskPhone("+9647701234567")).toBe("+964770•••567");
  });
});

describe("IBAN", () => {
  it("validates with mod-97 and the Iraqi length", () => {
    expect(isValidIban("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(isValidIban("GB82 WEST 1234 5698 7654 33")).toBe(false);
    expect(isValidIban("IQ98NBIQ850123456789012")).toBe(true);
    expect(isValidIban("IQ98NBIQ85012345678901")).toBe(false);
    expect(isValidIban("GB82WEST12345698765432", "IQ")).toBe(false);
    expect(maskIban("IQ98NBIQ850123456789012")).toBe("IQ98 •••• •••• 9012");
  });
});

describe("uploaded file checks", () => {
  it("detects types from magic bytes, not names", () => {
    expect(detectMimeType(Buffer.from("%PDF-1.7 ..."))).toBe("application/pdf");
    expect(detectMimeType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(detectMimeType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectMimeType(Buffer.from("RIFF1234WEBPVP8 "))).toBe("image/webp");
    expect(detectMimeType(Buffer.from("<script>alert(1)</script>"))).toBeNull();
    expect(detectMimeType(Buffer.from("MZ executable"))).toBeNull();
  });

  it("sanitizes file names", () => {
    expect(sanitizeFilename("../../etc/passwd")).not.toContain("/");
    expect(sanitizeFilename("هوية <b>.png")).toBe("هوية _b_.png");
  });
});

describe("provider HTTP client", () => {
  const schema = z.object({ ok: z.boolean() });
  const response = (status: number, body: unknown = { ok: true }) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("retries idempotent requests on 5xx with jittered backoff", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(503)).mockResolvedValueOnce(response(502)).mockResolvedValueOnce(response(200));
    const sleeps: number[] = [];
    const client = createProviderHttpClient({ baseUrl: "https://partner.example", timeoutMs: 1000, authHeaders: () => ({ authorization: "Bearer test" }), fetchImpl, sleepImpl: async (ms) => void sleeps.push(ms), random: () => 0.5 });
    await expect(client.request({ method: "POST", path: "/payouts", body: { a: 1n }, idempotencyKey: "k1", schema })).resolves.toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([100, 200]);
    const [, init] = fetchImpl.mock.calls[0];
    expect(init.headers["idempotency-key"]).toBe("k1");
    expect(init.body).toBe('{"a":"1"}');
  });

  it("does not retry non-idempotent requests", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(500));
    const client = createProviderHttpClient({ baseUrl: "https://partner.example", timeoutMs: 1000, authHeaders: () => ({}), fetchImpl, sleepImpl: async () => undefined });
    await expect(client.request({ method: "POST", path: "/payouts", body: {}, schema })).rejects.toMatchObject({ code: "PROVIDER_ERROR" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects responses that fail schema validation", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(200, { unexpected: true }));
    const client = createProviderHttpClient({ baseUrl: "https://partner.example", timeoutMs: 1000, authHeaders: () => ({}), fetchImpl });
    await expect(client.request({ method: "GET", path: "/status", schema })).rejects.toMatchObject({ code: "PROVIDER_ERROR" });
  });

  it("caps backoff", () => {
    expect(backoffDelayMs(10, () => 0.999)).toBeLessThan(5000);
  });
});
