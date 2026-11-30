import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import type { PaymentProvider, ProviderCapability } from "./interfaces";
import { SandboxPaymentProvider } from "./sandbox/sandbox-provider";
import { GO_LIVE_REQUIREMENTS, ProviderNotConfiguredError, UnconfiguredProductionProvider } from "./production/production-provider";

let cached: PaymentProvider | null = null;

/**
 * Resolves the active provider adapter.
 *  - sandbox:    built-in simulator (SANDBOX MODE — NO REAL MONEY)
 *  - production: disabled placeholder until a licensed partner adapter is implemented and
 *                PROVIDER_PRODUCTION_ENABLED=true after the go-live checklist is complete.
 */
export function getPaymentProvider(): PaymentProvider {
  if (cached) return cached;
  const env = getEnv();
  if (env.PAYMENT_PROVIDER_MODE === "sandbox") {
    cached = new SandboxPaymentProvider();
  } else {
    const detail = env.PROVIDER_PRODUCTION_ENABLED
      ? "No licensed partner adapter has been implemented yet"
      : "PROVIDER_PRODUCTION_ENABLED is false (go-live checklist not complete)";
    cached = new UnconfiguredProductionProvider(detail);
  }
  return cached;
}

export function getProviderByName(name: string): PaymentProvider {
  const provider = getPaymentProvider();
  if (provider.name !== name) throw new AppError("NOT_FOUND", "Unknown payment provider");
  return provider;
}

export function assertProviderCapability(provider: PaymentProvider, capability: ProviderCapability): void {
  if (!provider.capabilities[capability]) throw new ProviderNotConfiguredError(capability);
}

export function getProviderStatus() {
  const env = getEnv();
  const provider = getPaymentProvider();
  return {
    mode: provider.mode,
    name: provider.name,
    sandbox: provider.mode === "sandbox",
    productionEnabledFlag: env.PROVIDER_PRODUCTION_ENABLED,
    capabilities: provider.capabilities,
    goLiveRequirements: [...GO_LIVE_REQUIREMENTS],
  };
}

/** Test helper. */
export function resetProviderCache(): void {
  cached = null;
}
