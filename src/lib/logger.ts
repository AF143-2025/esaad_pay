/**
 * Minimal structured JSON logger with automatic redaction of sensitive fields.
 * Each line is a single JSON object suitable for log shippers (Loki, CloudWatch, ELK).
 */
type Level = "debug" | "info" | "warn" | "error";

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SENSITIVE_KEYS = new Set(
  [
    "password", "passwordhash", "currentpassword", "newpassword", "confirmpassword",
    "token", "sessiontoken", "secret", "apikey", "api_key", "otp", "otpcode", "sandboxcode",
    "cvv", "cvc", "pan", "cardnumber", "authorization", "cookie", "set-cookie", "signature",
    "documentnumber", "iban", "accountnumber", "mfasecret", "totp", "privatekey",
  ].map((k) => k.toLowerCase()),
);

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[Truncated]";
  if (value === null || value === undefined) return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.has(k.toLowerCase()) ? "[REDACTED]" : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

function currentLevel(): Level {
  const l = (process.env.LOG_LEVEL ?? "info") as Level;
  return l in ORDER ? l : "info";
}

function write(level: Level, msg: string, context?: Record<string, unknown>, bindings?: Record<string, unknown>) {
  if (process.env.NODE_ENV === "test" && process.env.LOG_IN_TESTS !== "true" && level !== "error") return;
  if (ORDER[level] < ORDER[currentLevel()]) return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg,
    ...(redact(bindings ?? {}) as object),
    ...(redact(context ?? {}) as object),
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else process.stdout.write(`${line}\n`);
}

export interface Logger {
  debug(msg: string, ctx?: Record<string, unknown>): void;
  info(msg: string, ctx?: Record<string, unknown>): void;
  warn(msg: string, ctx?: Record<string, unknown>): void;
  error(msg: string, ctx?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

function makeLogger(bindings?: Record<string, unknown>): Logger {
  return {
    debug: (m, c) => write("debug", m, c, bindings),
    info: (m, c) => write("info", m, c, bindings),
    warn: (m, c) => write("warn", m, c, bindings),
    error: (m, c) => write("error", m, c, bindings),
    child: (b) => makeLogger({ ...bindings, ...b }),
  };
}

export const logger = makeLogger({ service: "esaad-pay" });
