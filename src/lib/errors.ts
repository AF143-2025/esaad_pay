export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INSUFFICIENT_FUNDS"
  | "LIMIT_EXCEEDED"
  | "KYC_REQUIRED"
  | "VERIFICATION_REQUIRED"
  | "INVALID_STATE"
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_ERROR"
  | "IDEMPOTENCY_CONFLICT"
  | "INVALID_SIGNATURE"
  | "CSRF_REJECTED"
  | "ACCOUNT_LOCKED"
  | "ACCOUNT_SUSPENDED"
  | "OTP_INVALID"
  | "OTP_EXPIRED"
  | "MFA_REQUIRED"
  | "CURRENCY_UNAVAILABLE"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA"
  | "INTERNAL_ERROR";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 422,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INSUFFICIENT_FUNDS: 422,
  LIMIT_EXCEEDED: 422,
  KYC_REQUIRED: 403,
  VERIFICATION_REQUIRED: 403,
  INVALID_STATE: 409,
  PROVIDER_UNAVAILABLE: 503,
  PROVIDER_ERROR: 502,
  IDEMPOTENCY_CONFLICT: 409,
  INVALID_SIGNATURE: 401,
  CSRF_REJECTED: 403,
  ACCOUNT_LOCKED: 423,
  ACCOUNT_SUSPENDED: 403,
  OTP_INVALID: 400,
  OTP_EXPIRED: 400,
  MFA_REQUIRED: 401,
  CURRENCY_UNAVAILABLE: 422,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA: 415,
  INTERNAL_ERROR: 500,
};

/** Expected, user-facing error. Message is safe to show; never put secrets or internals in it. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError || (typeof error === "object" && error !== null && (error as { name?: string }).name === "AppError");
}

export const errors = {
  validation: (message: string, details?: Record<string, unknown>) => new AppError("VALIDATION_ERROR", message, details),
  unauthenticated: (message = "Please sign in to continue") => new AppError("UNAUTHENTICATED", message),
  forbidden: (message = "You do not have permission to perform this action") => new AppError("FORBIDDEN", message),
  notFound: (what = "Resource") => new AppError("NOT_FOUND", `${what} not found`),
  conflict: (message: string, details?: Record<string, unknown>) => new AppError("CONFLICT", message, details),
  invalidState: (message: string, details?: Record<string, unknown>) => new AppError("INVALID_STATE", message, details),
};
