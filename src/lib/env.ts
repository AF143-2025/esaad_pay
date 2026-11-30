import { z } from "zod";

/**
 * Typed, validated environment configuration.
 * Parsed lazily on first use so `next build` does not require runtime secrets.
 */
const bool = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : v === "true" || v === "1"));

const hex64 = z
  .string({ required_error: "is required" })
  .regex(/^[0-9a-fA-F]{64}$/, "must be 64 hex characters (generate with: openssl rand -hex 32)");

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined));

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  TRUST_PROXY: bool(false),

  DATABASE_URL: z.string().min(1, "is required"),

  SESSION_SECRET: hex64,
  ENCRYPTION_KEY: hex64,
  BLIND_INDEX_KEY: hex64,

  CUSTOMER_SESSION_TTL_HOURS: positiveInt(12),
  CUSTOMER_IDLE_TIMEOUT_MINUTES: positiveInt(30),
  ADMIN_SESSION_TTL_HOURS: positiveInt(8),
  ADMIN_IDLE_TIMEOUT_MINUTES: positiveInt(15),
  CUSTOMER_LOGIN_OTP: bool(true),

  PAYMENT_PROVIDER_MODE: z.enum(["sandbox", "production"]).default("sandbox"),
  PROVIDER_PRODUCTION_ENABLED: bool(false),
  PROVIDER_NAME: optionalString,
  PROVIDER_API_BASE_URL: optionalString,
  PROVIDER_API_KEY: optionalString,
  PROVIDER_API_SECRET: optionalString,
  PROVIDER_WEBHOOK_SECRET: optionalString,
  PROVIDER_TIMEOUT_MS: positiveInt(15000),
  SANDBOX_WEBHOOK_SECRET: optionalString,
  SANDBOX_EXPOSE_OTP: bool(false),

  SMS_PROVIDER: z.enum(["sandbox", "disabled"]).default("sandbox"),
  SMS_PROVIDER_API_URL: optionalString,
  SMS_PROVIDER_API_KEY: optionalString,
  SMS_SENDER_ID: z.string().default("ESAADPAY"),
  EMAIL_PROVIDER: z.enum(["sandbox", "disabled"]).default("sandbox"),
  EMAIL_PROVIDER_API_URL: optionalString,
  EMAIL_PROVIDER_API_KEY: optionalString,
  EMAIL_FROM: z.string().default("ESAAD PAY <no-reply@example.com>"),
  PUSH_PROVIDER: z.enum(["sandbox", "disabled"]).default("sandbox"),
  PUSH_PROVIDER_API_KEY: optionalString,

  UPLOAD_DIR: z.string().default("./storage/uploads"),
  MAX_UPLOAD_MB: positiveInt(5),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const env = parsed.data;

  // Safety rules that must hold regardless of what an operator sets.
  if (env.PAYMENT_PROVIDER_MODE === "production" && env.SANDBOX_EXPOSE_OTP) {
    throw new Error("SANDBOX_EXPOSE_OTP must be false when PAYMENT_PROVIDER_MODE=production");
  }
  if (env.PAYMENT_PROVIDER_MODE === "sandbox" && (!env.SANDBOX_WEBHOOK_SECRET || env.SANDBOX_WEBHOOK_SECRET.length < 32)) {
    throw new Error("SANDBOX_WEBHOOK_SECRET (min 32 chars) is required when PAYMENT_PROVIDER_MODE=sandbox");
  }
  if (env.NODE_ENV === "production" && !env.APP_URL.startsWith("https://") && !isLocalUrl(env.APP_URL)) {
    throw new Error("APP_URL must use https:// in production");
  }
  cached = env;
  return env;
}

function isLocalUrl(url: string): boolean {
  const host = new URL(url).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

export function isSandboxMode(): boolean {
  return getEnv().PAYMENT_PROVIDER_MODE === "sandbox";
}

/** Test helper: forces the next getEnv() call to re-read process.env. */
export function resetEnvCache(): void {
  cached = null;
}
