import { AppError } from "@/lib/errors";
import type { PaymentProvider } from "../interfaces";

/**
 * Production provider placeholder — intentionally DISABLED.
 *
 * A live adapter will be implemented here only after ALL of the following are true:
 *  1. A licensed Iraqi bank or payment service provider has been selected.
 *  2. Its official API documentation has been obtained.
 *  3. Contracts are signed.
 *  4. Required regulatory approvals are obtained.
 *  5. Security and integration tests pass against the partner's certification environment.
 *
 * Until then every operation fails honestly with PROVIDER_UNAVAILABLE. No APS, Tabadul, Qi, bank,
 * Visa or Mastercard endpoints are assumed. See docs/PROVIDER_INTEGRATION.md.
 */
export const GO_LIVE_REQUIREMENTS = [
  "A licensed Iraqi bank or payment service provider has been selected",
  "Official API documentation has been obtained",
  "Contracts are signed",
  "Required regulatory approvals are obtained",
  "Security and integration tests pass",
] as const;

export class ProviderNotConfiguredError extends AppError {
  constructor(operation: string, detail?: string) {
    super(
      "PROVIDER_UNAVAILABLE",
      `Live payment provider is not connected (${operation}). No real financial operation was performed.`,
      { operation, detail, requirements: [...GO_LIVE_REQUIREMENTS] },
    );
  }
}

const unavailable = (operation: string, detail: string) => async (): Promise<never> => {
  throw new ProviderNotConfiguredError(operation, detail);
};

export class UnconfiguredProductionProvider implements PaymentProvider {
  readonly name = "production";
  readonly mode = "production" as const;
  readonly capabilities = {
    onboarding: false,
    kyc: false,
    wallets: false,
    deposits: false,
    withdrawals: false,
    transfers: false,
    cards: false,
    refunds: false,
    currencies: [] as Array<"IQD" | "USD">,
    cardNetworks: [] as Array<"VISA" | "MASTERCARD">,
  };
  readonly onboarding;
  readonly kyc;
  readonly wallets;
  readonly deposits;
  readonly withdrawals;
  readonly cards;
  readonly transactions;
  readonly refunds;
  readonly webhooks;

  constructor(readonly detail: string) {
    this.onboarding = { registerCustomer: unavailable("onboarding", detail) };
    this.kyc = { submitVerification: unavailable("kyc", detail) };
    this.wallets = { authorizeInternalTransfer: unavailable("transfers", detail) };
    this.deposits = { createDepositIntent: unavailable("deposits", detail) };
    this.withdrawals = { initiateWithdrawal: unavailable("withdrawals", detail) };
    this.cards = {
      issueCard: unavailable("cards", detail),
      activateCard: unavailable("cards", detail),
      setCardStatus: unavailable("cards", detail),
      updateControls: unavailable("cards", detail),
      createSecureDetailsSession: unavailable("cards", detail),
    };
    this.transactions = { getTransactionStatus: unavailable("transactions", detail) };
    this.refunds = { initiateRefund: unavailable("refunds", detail) };
    this.webhooks = {
      verify: () => {
        throw new ProviderNotConfiguredError("webhooks", detail);
      },
      parse: () => {
        throw new ProviderNotConfiguredError("webhooks", detail);
      },
    };
  }
}
