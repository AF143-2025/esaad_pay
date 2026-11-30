/**
 * Deterministic TEST-ONLY configuration. These values are not secrets and are never used outside
 * the automated test suite.
 */
import os from "node:os";
import path from "node:path";

const defaults: Record<string, string> = {
  APP_URL: "http://localhost:3000",
  LOG_LEVEL: "error",
  SESSION_SECRET: "1111111111111111111111111111111111111111111111111111111111111111",
  ENCRYPTION_KEY: "2222222222222222222222222222222222222222222222222222222222222222",
  BLIND_INDEX_KEY: "3333333333333333333333333333333333333333333333333333333333333333",
  PAYMENT_PROVIDER_MODE: "sandbox",
  PROVIDER_PRODUCTION_ENABLED: "false",
  SANDBOX_WEBHOOK_SECRET: "test-sandbox-webhook-secret-0123456789abcdef",
  SANDBOX_EXPOSE_OTP: "true",
  CUSTOMER_LOGIN_OTP: "true",
  UPLOAD_DIR: path.join(os.tmpdir(), "esaad-pay-test-uploads"),
  DATABASE_URL: "postgresql://esaad:esaad@localhost:5432/esaad_pay_test?schema=public",
};

for (const [key, value] of Object.entries(defaults)) {
  if (!process.env[key]) process.env[key] = value;
}
