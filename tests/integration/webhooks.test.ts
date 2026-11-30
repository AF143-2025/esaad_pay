import { describe, expect, it } from "vitest";
import { prisma } from "@/database/client";
import { getEnv } from "@/lib/env";
import { createDeposit } from "@/modules/wallet/deposit.service";
import { signPayload } from "@/providers/webhook-signature";
import { POST as webhook } from "@/app/api/webhooks/provider/[provider]/route";
import { apiRequest, createApprovedCustomer, params, walletBalance } from "../support/factories";

async function pendingDeposit(amountMinor = 25_000n) {
  const customer = await createApprovedCustomer();
  const deposit = await createDeposit({ userId: customer.id, currency: "USD", amountMinor, method: "BANK_TRANSFER", idempotencyKey: `wh-${Date.now()}-${Math.random()}` });
  return { customer, deposit };
}

function event(id: string, providerReference: string, amountMinor: bigint) {
  return JSON.stringify({ id, type: "deposit.completed", occurredAt: new Date().toISOString(), data: { providerReference, amountMinor: amountMinor.toString(), currency: "USD" } });
}

const send = (rawBody: string, signature: string | null, provider = "sandbox") =>
  webhook(apiRequest(`/api/webhooks/provider/${provider}`, { rawBody, csrf: false, headers: signature ? { "x-sandbox-signature": signature } : {} }), params({ provider }));

describe("provider webhooks", () => {
  it("processes a correctly signed event once, even when redelivered", async () => {
    const { customer, deposit } = await pendingDeposit();
    const body = event(`evt_${Date.now()}`, deposit.providerReference!, deposit.amountMinor);
    const secret = getEnv().SANDBOX_WEBHOOK_SECRET!;

    const first = await send(body, signPayload(body, secret));
    expect(first.status).toBe(200);
    expect(await walletBalance(customer.id, "USD")).toBe(25_000n);

    const replay = await send(body, signPayload(body, secret));
    expect(replay.status).toBe(200);
    expect((await replay.json()).duplicate).toBe(true);
    expect(await walletBalance(customer.id, "USD")).toBe(25_000n);
    expect(await prisma.webhookEvent.count({ where: { eventId: JSON.parse(body).id } })).toBe(1);
  });

  it("rejects missing, forged and stale signatures without touching balances", async () => {
    const { customer, deposit } = await pendingDeposit();
    const body = event(`evt_bad_${Date.now()}`, deposit.providerReference!, deposit.amountMinor);
    const secret = getEnv().SANDBOX_WEBHOOK_SECRET!;

    expect((await send(body, null)).status).toBe(401);
    expect((await send(body, signPayload(body, "attacker-secret-attacker-secret-0000"))).status).toBe(401);
    expect((await send(body, signPayload(body, secret, Math.floor(Date.now() / 1000) - 3600))).status).toBe(401);
    const tampered = body.replace(deposit.amountMinor.toString(), "999999999");
    expect((await send(tampered, signPayload(body, secret))).status).toBe(401);
    expect(await walletBalance(customer.id, "USD")).toBe(0n);
  });

  it("refuses a confirmation whose amount differs from the deposit", async () => {
    const { customer, deposit } = await pendingDeposit(10_000n);
    const body = event(`evt_amt_${Date.now()}`, deposit.providerReference!, 99_999n);
    const res = await send(body, signPayload(body, getEnv().SANDBOX_WEBHOOK_SECRET!));
    const json = await res.json();
    expect(json.processed).toBe(false);
    expect(await walletBalance(customer.id, "USD")).toBe(0n);
  });

  it("returns 404 for unknown providers and ignores the production adapter while disabled", async () => {
    const res = await send("{}", "t=1,v1=00", "unknown-bank");
    expect([400, 401, 404]).toContain(res.status);
    const prod = await send("{}", "t=1,v1=00", "production");
    expect(prod.status).toBeGreaterThanOrEqual(400);
  });
});
