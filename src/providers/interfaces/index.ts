import type { CurrencyCode } from "@/lib/money";
import type { NormalizedProviderEvent } from "./events";

/**
 * Payment provider adapter contracts.
 *
 * ESAAD PAY never moves money itself: a licensed Iraqi bank / PSP (Banking-as-a-Service partner)
 * holds funds, issues VISA / Mastercard cards and settles transactions. Each partner is integrated
 * by implementing these interfaces in src/providers/production/<partner>/ using the partner's
 * OFFICIAL API documentation. No partner endpoints are assumed or invented here.
 */
export type ProviderMode = "sandbox" | "production";
export type CardNetworkCode = "VISA" | "MASTERCARD";

export interface ProviderCapabilities {
  onboarding: boolean;
  kyc: boolean;
  wallets: boolean;
  deposits: boolean;
  withdrawals: boolean;
  transfers: boolean;
  cards: boolean;
  refunds: boolean;
  currencies: CurrencyCode[];
  cardNetworks: CardNetworkCode[];
}

export type ProviderCapability = Exclude<keyof ProviderCapabilities, "currencies" | "cardNetworks">;

export interface ProviderCustomerRef {
  customerId: string;
  customerNumber: string;
  providerCustomerId?: string | null;
}

export interface OnboardingProvider {
  registerCustomer(input: {
    customer: ProviderCustomerRef;
    fullName: string;
    nameEn: string;
    phone: string;
    email: string;
    dateOfBirth: string;
    nationality: string;
    idempotencyKey: string;
  }): Promise<{ providerCustomerId: string }>;
}

export interface KycProvider {
  /** Sends documents for automated checks. Results are ADVISORY: a human always makes the decision. */
  submitVerification(input: {
    customer: ProviderCustomerRef;
    applicationReference: string;
    documentType: string;
    issuingCountry: string;
    documentNumberLast4: string;
    fileIds: string[];
    idempotencyKey: string;
  }): Promise<{ providerReference: string; status: "PENDING" }>;
}

export interface WalletProvider {
  authorizeInternalTransfer(input: {
    reference: string;
    senderCustomerId: string;
    recipientCustomerId: string;
    amountMinor: bigint;
    currency: CurrencyCode;
    idempotencyKey: string;
  }): Promise<{ approved: boolean; providerReference: string; declineReason?: string }>;
}

export interface DepositInstructions {
  method: "BANK_TRANSFER" | "PARTNER_AGENT";
  beneficiaryName?: string;
  bankName?: string;
  accountIban?: string;
  paymentReference: string;
  note: string;
}

export interface DepositProvider {
  createDepositIntent(input: {
    reference: string;
    customer: ProviderCustomerRef;
    amountMinor: bigint;
    currency: CurrencyCode;
    method: "BANK_TRANSFER" | "PARTNER_AGENT";
    idempotencyKey: string;
  }): Promise<{ providerReference: string; status: "PENDING"; instructions: DepositInstructions; expiresAt?: Date }>;
}

export interface WithdrawalProvider {
  initiateWithdrawal(input: {
    reference: string;
    customer: ProviderCustomerRef;
    amountMinor: bigint;
    currency: CurrencyCode;
    destination: { type: "BANK_ACCOUNT"; bankName: string; accountHolder: string; iban: string };
    idempotencyKey: string;
  }): Promise<{ providerReference: string; status: "PROCESSING" }>;
}

export interface CardControls {
  onlinePaymentsEnabled: boolean;
  internationalPaymentsEnabled: boolean;
  perTransactionLimitMinor: bigint | null;
  dailyLimitMinor: bigint | null;
  monthlyLimitMinor: bigint | null;
}

export type SecureCardDetailsSession =
  | { type: "iframe"; url: string; expiresAt: Date }
  | { type: "unavailable"; reason: string };

export interface CardProvider {
  /** Asynchronous issuance: the result arrives as a `card.issued` / `card.issuance_failed` webhook. */
  issueCard(input: {
    requestReference: string;
    customer: ProviderCustomerRef;
    network: CardNetworkCode;
    productType: "DEBIT" | "PREPAID";
    form: "VIRTUAL" | "PHYSICAL";
    currency: CurrencyCode;
    nameOnCard: string;
    deliveryAddress?: Record<string, string> | null;
    idempotencyKey: string;
  }): Promise<{ providerReference: string; status: "PENDING" }>;
  activateCard(input: { cardToken: string; idempotencyKey: string }): Promise<{ status: "ACTIVE" }>;
  setCardStatus(input: { cardToken: string; status: "ACTIVE" | "FROZEN" | "BLOCKED"; reason?: string; idempotencyKey: string }): Promise<{ status: string }>;
  updateControls(input: { cardToken: string; controls: CardControls; idempotencyKey: string }): Promise<{ ok: true }>;
  /** Full card details are only ever shown inside the issuer's PCI DSS compliant hosted UI. */
  createSecureDetailsSession(input: { cardToken: string; customer: ProviderCustomerRef }): Promise<SecureCardDetailsSession>;
}

export interface ProviderTransactionStatus {
  providerReference: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" | "REVERSED" | "UNKNOWN";
  amountMinor?: bigint;
  currency?: CurrencyCode;
}

export interface TransactionProvider {
  getTransactionStatus(providerReference: string): Promise<ProviderTransactionStatus>;
}

export interface RefundProvider {
  initiateRefund(input: {
    reference: string;
    originalProviderReference?: string | null;
    amountMinor: bigint;
    currency: CurrencyCode;
    idempotencyKey: string;
  }): Promise<{ providerReference: string; status: "PENDING" | "COMPLETED" }>;
}

export interface WebhookAdapter {
  /** Throws AppError(INVALID_SIGNATURE) when the signature or timestamp is invalid. */
  verify(rawBody: string, headers: Headers): void;
  /** Maps the provider payload to a normalized ESAAD PAY event (validated). */
  parse(rawBody: string): NormalizedProviderEvent;
}

export interface PaymentProvider {
  readonly name: string;
  readonly mode: ProviderMode;
  readonly capabilities: ProviderCapabilities;
  readonly onboarding: OnboardingProvider;
  readonly kyc: KycProvider;
  readonly wallets: WalletProvider;
  readonly deposits: DepositProvider;
  readonly withdrawals: WithdrawalProvider;
  readonly cards: CardProvider;
  readonly transactions: TransactionProvider;
  readonly refunds: RefundProvider;
  readonly webhooks: WebhookAdapter;
}

export type { NormalizedProviderEvent } from "./events";
