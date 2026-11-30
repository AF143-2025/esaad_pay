"use client";

import { useCallback, useState } from "react";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";
import type { Locale } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: { fieldErrors?: Record<string, string[]>; [key: string]: unknown },
  ) {
    super(message);
  }
}

/** Same-origin JSON API call with the anti-CSRF header and optional Idempotency-Key. */
export async function apiRequest<T = unknown>(
  url: string,
  options: { method?: string; body?: unknown; formData?: FormData; idempotencyKey?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = { "x-requested-with": "esaadpay", accept: "application/json" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.idempotencyKey) headers["idempotency-key"] = options.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? "POST",
      headers,
      body: options.formData ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", "Network error", 0);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(json?.error?.code ?? "INTERNAL_ERROR", json?.error?.message ?? "Request failed", res.status, json?.error?.details);
  }
  return (json?.data ?? json) as T;
}

export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function errorText(t: Dictionary, locale: Locale, error: unknown): string {
  if (!(error instanceof ApiError)) return t.common.unknownError;
  if (error.code === "NETWORK_ERROR") return t.common.networkError;
  const localized = (t.errors as Record<string, string>)[error.code];
  // English UI can show the more specific server message for state errors.
  if (locale === "en" && ["INVALID_STATE", "LIMIT_EXCEEDED", "NOT_FOUND", "FORBIDDEN", "CONFLICT"].includes(error.code) && error.message) return error.message;
  return localized ?? t.common.unknownError;
}

export function fieldErrorText(t: Dictionary, error: ApiError | null, name: string): string | null {
  const key = error?.details?.fieldErrors?.[name]?.[0];
  if (!key) return null;
  return (t.validation as Record<string, string>)[key] ?? key;
}

export function useApiForm() {
  const { t, locale } = useI18n();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const submit = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setPending(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError("INTERNAL_ERROR", "", 500));
      return undefined;
    } finally {
      setPending(false);
    }
  }, []);

  return {
    pending,
    error,
    submit,
    message: error ? errorText(t, locale, error) : null,
    fieldError: (name: string) => fieldErrorText(t, error, name),
    clear: () => setError(null),
  };
}
