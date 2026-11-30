import { ZodError, type ZodType, type ZodTypeDef } from "zod";
import { AppError, isAppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { toJsonSafe } from "@/lib/serialize";

/**
 * Resilient HTTP client for production provider adapters:
 * authentication headers, timeouts, idempotency keys, retries with exponential backoff and full
 * jitter (only for safe/idempotent requests), response validation and redacted logging.
 */
export interface ProviderHttpClientOptions {
  baseUrl: string;
  timeoutMs: number;
  maxRetries?: number;
  authHeaders: () => Record<string, string> | Promise<Record<string, string>>;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  random?: () => number;
}

export interface ProviderRequest<T> {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  body?: unknown;
  idempotencyKey?: string;
  schema: ZodType<T, ZodTypeDef, unknown>;
}

export function backoffDelayMs(attempt: number, random: () => number = Math.random, baseMs = 200, capMs = 5_000): number {
  return Math.floor(random() * Math.min(capMs, baseMs * 2 ** attempt));
}

export function createProviderHttpClient(options: ProviderHttpClientOptions) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleepImpl ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxRetries = options.maxRetries ?? 3;
  const random = options.random ?? Math.random;

  async function request<T>(req: ProviderRequest<T>): Promise<T> {
    const retryable = req.method === "GET" || Boolean(req.idempotencyKey);
    const url = new URL(req.path.replace(/^\//, ""), options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`);
    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs);
      try {
        const response = await fetchImpl(url, {
          method: req.method,
          headers: {
            accept: "application/json",
            ...(req.body !== undefined ? { "content-type": "application/json" } : {}),
            ...(req.idempotencyKey ? { "idempotency-key": req.idempotencyKey } : {}),
            ...(await options.authHeaders()),
          },
          body: req.body !== undefined ? JSON.stringify(toJsonSafe(req.body)) : undefined,
          signal: controller.signal,
        });
        if (response.status === 429 || response.status >= 500) {
          if (retryable && attempt < maxRetries) {
            const retryAfter = Number(response.headers.get("retry-after"));
            await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoffDelayMs(attempt, random));
            continue;
          }
          throw new AppError("PROVIDER_ERROR", `Provider responded with status ${response.status}`, { status: response.status });
        }
        if (!response.ok) {
          throw new AppError("PROVIDER_ERROR", `Provider rejected the request (status ${response.status})`, { status: response.status });
        }
        return req.schema.parse(await response.json());
      } catch (error) {
        if (error instanceof ZodError) throw new AppError("PROVIDER_ERROR", "Provider returned an unexpected response");
        if (isAppError(error)) throw error;
        if (retryable && attempt < maxRetries) {
          logger.warn("Provider request failed, retrying", { path: req.path, attempt });
          await sleep(backoffDelayMs(attempt, random));
          continue;
        }
        throw new AppError("PROVIDER_UNAVAILABLE", "Payment provider is unreachable");
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return { request };
}
