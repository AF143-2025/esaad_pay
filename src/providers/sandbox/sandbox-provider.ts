import { randomBytes } from "node:crypto";
import { prisma } from "@/database/client";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { providerEventSchema } from "../interfaces/events";
import type { PaymentProvider, ProviderTransactionStatus } from "../interfaces";
import { verifySignatureHeader } from "../webhook-signature";

/**
 * SANDBOX MODE — NO REAL MONEY.
 * Development/test implementation of every provider interface. It never contacts a bank,
 * card scheme or real payment network and never generates card numbers, CVVs or credentials.
 * Asynchronous outcomes (settlements, issuance, delivery, card purchases) are produced by the
 * sandbox simulator, which sends signed webhooks through the same pipeline a real partner would use.
 */
export const SANDBOX_PROVIDER_NAME = "sandbox";
export const SANDBOX_SIGNATURE_HEADER = "x-sandbox-signature";

export function sandboxRef(kind: string): string {
  return `SBX-${kind}-${randomBytes(6).toString("hex").toUpperCase()}`;
}

export class SandboxPaymentProvider implements PaymentProvider {
  readonly name = SANDBOX_PROVIDER_NAME;
  readonly mode = "sandbox" as const;
  readonly capabilities = {
    onboarding: true,
    kyc: true,
    wallets: true,
    deposits: true,
    withdrawals: true,
    transfers: true,
    cards: true,
    refunds: true,
    currencies: ["IQD", "USD"] as Array<"IQD" | "USD">,
    cardNetworks: ["VISA", "MASTERCARD"] as Array<"VISA" | "MASTERCARD">,
  };

  readonly onboarding = {
    registerCustomer: async (input: { customer: { customerNumber: string } }) => ({ providerCustomerId: `SBX-CUS-${input.customer.customerNumber}` }),
  };

  readonly kyc = {
    submitVerification: async () => ({ providerReference: sandboxRef("KYC"), status: "PENDING" as const }),
  };

  readonly wallets = {
    authorizeInternalTransfer: async () => ({ approved: true, providerReference: sandboxRef("TRF") }),
  };

  readonly deposits = {
    createDepositIntent: async (input: { reference: string; method: "BANK_TRANSFER" | "PARTNER_AGENT" }) => ({
      providerReference: sandboxRef("DEP"),
      status: "PENDING" as const,
      instructions: {
        method: input.method,
        beneficiaryName: "ESAAD PAY Sandbox Collection (fictional)",
        bankName: "Sandbox Partner Bank (fictional)",
        accountIban: "IQ00 SBOX 0000 0000 0000 000",
        paymentReference: input.reference,
        note: "SANDBOX MODE — NO REAL MONEY. Do not send funds. Settlement is simulated by an administrator in the sandbox console.",
      },
      expiresAt: new Date(Date.now() + 48 * 3_600_000),
    }),
  };

  readonly withdrawals = {
    initiateWithdrawal: async () => ({ providerReference: sandboxRef("WDR"), status: "PROCESSING" as const }),
  };

  readonly cards = {
    issueCard: async () => ({ providerReference: sandboxRef("CRQ"), status: "PENDING" as const }),
    activateCard: async () => ({ status: "ACTIVE" as const }),
    setCardStatus: async (input: { status: string }) => ({ status: input.status }),
    updateControls: async () => ({ ok: true as const }),
    createSecureDetailsSession: async () => ({
      type: "unavailable" as const,
      reason:
        "Sandbox cards have no real card number, expiry or CVV. In production, full card details are shown only inside the issuer's PCI DSS compliant hosted view.",
    }),
  };

  readonly transactions = {
    /** In sandbox the provider-side state lives in provider_references (updated by the simulator). */
    getTransactionStatus: async (providerReference: string): Promise<ProviderTransactionStatus> => {
      const ref = await prisma.providerReference.findUnique({
        where: { provider_externalId: { provider: SANDBOX_PROVIDER_NAME, externalId: providerReference } },
      });
      const known = ["PENDING", "PROCESSING", "COMPLETED", "FAILED", "REVERSED"] as const;
      const status = (known as readonly string[]).includes(ref?.status ?? "") ? (ref!.status as ProviderTransactionStatus["status"]) : "UNKNOWN";
      return { providerReference, status };
    },
  };

  readonly refunds = {
    initiateRefund: async () => ({ providerReference: sandboxRef("RFD"), status: "COMPLETED" as const }),
  };

  readonly webhooks = {
    verify: (rawBody: string, headers: Headers) => {
      const secret = getEnv().SANDBOX_WEBHOOK_SECRET;
      if (!secret) throw new AppError("PROVIDER_UNAVAILABLE", "Sandbox webhook secret not configured");
      verifySignatureHeader(rawBody, headers.get(SANDBOX_SIGNATURE_HEADER), secret);
    },
    parse: (rawBody: string) => providerEventSchema.parse(JSON.parse(rawBody)),
  };
}
