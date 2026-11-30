import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType, type ZodTypeDef } from "zod";
import { Prisma } from "@prisma/client";
import { AppError, isAppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { toJsonSafe } from "@/lib/serialize";
import { getEnv } from "@/lib/env";
import type { RequestContext } from "@/modules/audit/audit.service";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface ApiContext<P> {
  params: P;
  requestId: string;
  context: RequestContext;
}

type Handler<P> = (req: NextRequest, ctx: ApiContext<P>) => Promise<Response | unknown>;

export interface ApiRouteOptions {
  /** Anti-CSRF check for cookie-authenticated mutations (default true). Disabled for signed webhooks. */
  csrf?: boolean;
}

/**
 * Wraps a route handler with: request id, CSRF protection, uniform JSON envelope
 * ({ data } / { error }), BigInt-safe serialization and safe error handling.
 */
export function apiRoute<P = Record<string, never>>(handler: Handler<P>, options: ApiRouteOptions = {}) {
  return async (req: NextRequest, segment: { params: Promise<P> }): Promise<Response> => {
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    try {
      if ((options.csrf ?? true) && MUTATING.has(req.method)) assertSameOriginRequest(req);
      const params = (segment?.params ? await segment.params : {}) as P;
      const result = await handler(req, { params, requestId, context: requestContext(req, requestId) });
      const response = result instanceof Response ? result : jsonData(result);
      response.headers.set("x-request-id", requestId);
      if (MUTATING.has(req.method) && response.status < 400) kickNotificationDispatch();
      return response;
    } catch (error) {
      return errorResponse(error, requestId);
    }
  };
}

export function jsonData(data: unknown, status = 200, headers?: Record<string, string>): NextResponse {
  return NextResponse.json(toJsonSafe({ data }), {
    status,
    headers: { "cache-control": "no-store", ...headers },
  });
}

export function errorResponse(error: unknown, requestId: string): NextResponse {
  let status = 500;
  let body: { code: string; message: string; details?: unknown };
  const headers: Record<string, string> = { "cache-control": "no-store", "x-request-id": requestId };

  if (isAppError(error)) {
    status = error.status;
    body = { code: error.code, message: error.message, details: error.details };
    const retry = (error.details as { retryAfterSec?: number } | undefined)?.retryAfterSec;
    if (error.code === "RATE_LIMITED" && retry) headers["retry-after"] = String(retry);
    if (status >= 500) logger.error("API error", { requestId, code: error.code, message: error.message });
  } else if (error instanceof ZodError) {
    status = 422;
    body = { code: "VALIDATION_ERROR", message: "Some fields are invalid", details: { fieldErrors: error.flatten().fieldErrors } };
  } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    status = 409;
    body = { code: "CONFLICT", message: "This record already exists" };
  } else {
    logger.error("Unhandled API error", { requestId, error });
    body = { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." };
  }
  return NextResponse.json(toJsonSafe({ error: body, requestId }), { status, headers });
}

export async function parseJson<T>(req: Request, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new AppError("VALIDATION_ERROR", "Request body must be valid JSON");
  }
  return schema.parse(body);
}

export function parseQuery<T>(req: NextRequest, schema: ZodType<T, ZodTypeDef, unknown>): T {
  return schema.parse(Object.fromEntries(req.nextUrl.searchParams.entries()));
}

/**
 * CSRF defence for cookie-authenticated mutations:
 *  1. custom header `X-Requested-With: esaadpay` (cannot be sent cross-site without a CORS preflight, which we never allow);
 *  2. Origin must match APP_URL (or the request host) when present;
 *  3. Sec-Fetch-Site must be same-origin when present.
 * Session cookies are additionally SameSite=Lax (customers) / Strict (admins).
 */
export function assertSameOriginRequest(req: Request): void {
  if (req.headers.get("x-requested-with")?.toLowerCase() !== "esaadpay") {
    throw new AppError("CSRF_REJECTED", "Request rejected (missing anti-CSRF header)");
  }
  const origin = req.headers.get("origin");
  if (origin && origin !== "null") {
    const allowed = new URL(getEnv().APP_URL).origin;
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new AppError("CSRF_REJECTED", "Request rejected (invalid origin)");
    }
    if (origin !== allowed && originHost !== req.headers.get("host")) {
      throw new AppError("CSRF_REJECTED", "Request rejected (cross-origin)");
    }
  } else if (origin === "null") {
    throw new AppError("CSRF_REJECTED", "Request rejected (opaque origin)");
  }
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new AppError("CSRF_REJECTED", "Request rejected (cross-site)");
  }
}

export function clientIp(req: Request): string | null {
  if (getEnv().TRUST_PROXY) {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) return forwarded.split(",")[0]!.trim().slice(0, 64);
    const real = req.headers.get("x-real-ip");
    if (real) return real.trim().slice(0, 64);
  }
  return null;
}

export function requestContext(req: Request, requestId?: string): RequestContext {
  return {
    ip: clientIp(req),
    userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
    requestId: requestId ?? req.headers.get("x-request-id"),
  };
}

export function idempotencyKey(req: Request): string | null {
  return req.headers.get("idempotency-key");
}

let dispatchScheduled = false;
/** After a successful mutation, deliver queued notifications (transactional outbox) without blocking the response. */
function kickNotificationDispatch(): void {
  if (dispatchScheduled || process.env.NODE_ENV === "test") return;
  dispatchScheduled = true;
  setTimeout(() => {
    dispatchScheduled = false;
    import("@/modules/notifications/notification.service")
      .then((m) => m.dispatchQueuedNotifications())
      .catch((error) => logger.warn("Notification dispatch failed", { error }));
  }, 25);
}
