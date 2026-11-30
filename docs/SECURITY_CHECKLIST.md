# ESAAD PAY — Security checklist

Status legend: **Done** = implemented in this codebase and covered by tests or verified manually ·
**Partial** = implemented, needs production configuration or hardening · **To do** = required
before handling real money, outside the scope of application code or needing a partner/vendor.

## Authentication and sessions

| Control | Status | Where / notes |
|---|---|---|
| Passwords hashed with argon2id (never stored or logged in plain text) | Done | `src/lib/security/password.ts`; test asserts `$argon2id$` and no plain text |
| Password policy (length, letters + digits, common-password list, no e-mail/phone fragments) | Done | `passwordPolicyIssues`, unit tested |
| Constant-time behaviour for unknown accounts (dummy hash check) | Done | `dummyPasswordCheck` |
| Account lockout after 5 failed passwords (15 min), customers and admins | Done | `auth.service.ts`, `admin-auth.service.ts`; integration test |
| SMS OTP: 6 digits, HMAC-hashed, 5-minute TTL, 5 attempts, 60 s resend cooldown, hourly cap | Done | `otp.service.ts`; integration test |
| OTP shown on screen only in sandbox (`SANDBOX_EXPOSE_OTP`, refused in production mode) | Done | `env.ts` safety rule |
| Admin MFA (TOTP RFC 6238) mandatory, enrollment on first sign-in, replay protection | Done | RFC test vectors + integration test |
| MFA secrets encrypted at rest (AES-256-GCM, bound to admin id) | Done | `crypto.ts` |
| DB-backed sessions, random 256-bit tokens stored as SHA-256 hashes | Done | `session.service.ts` |
| `HttpOnly`, `Secure`, `__Host-` prefix (HTTPS), `SameSite=Lax` customers / `Strict` admins | Done | Requires `APP_URL=https://…` in production |
| Idle and absolute session timeouts (configurable) | Done | `*_IDLE_TIMEOUT_MINUTES`, `*_SESSION_TTL_HOURS` |
| Session rotation after OTP/MFA; other sessions revoked on password change | Done | Integration test checks the pending session is revoked |
| Customers can list and revoke their sessions | Done | Profile page, `/api/v1/auth/sessions` |
| Suspending a customer or disabling an admin revokes their sessions | Done | `customer-admin.service.ts`, `admin-user.service.ts` |

## Authorization

| Control | Status | Where / notes |
|---|---|---|
| RBAC: 6 roles, 31 permissions, checked server-side on every admin API call and page | Done | `rbac.ts`, `requireAdmin`, `requireAdminPage`; integration tests per role |
| Object-level checks (customers only see their own wallets, cards, files, tickets) | Done | Services filter by `userId`; test: another customer's card returns 404 |
| Maker-checker for adjustments, refunds, settings, exchange rates (checker ≠ maker) | Done | `approval.service.ts`; integration tests |
| No balance-editing endpoint or UI; balances guarded by a database trigger | Done | Migration `ledger_integrity`; integration test |
| Four-eyes approval for suspicious transaction reports | Done | `case.service.ts`; integration test |
| Sandbox simulator restricted to `sandbox.simulate` and refused outside sandbox mode | Done | `simulator.ts` |

## Web application security

| Control | Status | Where / notes |
|---|---|---|
| CSRF: custom header + Origin + Sec-Fetch-Site on all cookie-authenticated mutations | Done | `assertSameOriginRequest`; tests for missing header and foreign origin |
| Content-Security-Policy with per-request nonce and `'strict-dynamic'`, `object-src 'none'`, `frame-ancestors 'none'` | Done | `src/middleware.ts`; verified every `<script>` carries the nonce |
| HSTS, `X-Content-Type-Options`, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy, COOP/CORP | Done | `next.config.ts` |
| Input validation with Zod on every route; services re-validate critical input | Done | `src/lib/validation.ts`, services |
| Output encoding: React escaping; receipts HTML-escape every value | Done | `renderReceiptHtml` |
| Uploads: size limit, type detection by magic bytes (PDF/JPEG/PNG/WebP), sanitized names, encrypted at rest, served with `nosniff`, `private, no-store` and a sandboxed `default-src 'none'` CSP | Done | `file-storage.ts` |
| Rate limiting on sign-in, registration, OTP, MFA, lookups, uploads, tickets, contact form | Done | `services/rate-limit.ts` |
| Open-redirect protection on `next` parameter | Done | `safeNext` in login route |
| Uniform error envelope; internal errors never leak stack traces | Done | `errorResponse` |
| Structured logs with automatic redaction of passwords, tokens, OTPs, secrets | Done | `src/lib/logger.ts` |
| `poweredByHeader` disabled; robots `noindex` | Done | `next.config.ts`, root metadata |

## Data protection

| Control | Status | Where / notes |
|---|---|---|
| AES-256-GCM for ID numbers, payout destinations, MFA secrets and all files | Done | Key `ENCRYPTION_KEY` |
| Blind index (HMAC) for duplicate identity detection without decryption | Done | `BLIND_INDEX_KEY` |
| Only last four digits of ID documents and IBANs shown | Done | Masking helpers, test on stored document |
| Never store or display PAN, CVV, expiry; never generate card numbers | Done | Sandbox issues only a token + 4 random digits; test asserts no PAN-like data |
| Admin access to KYC documents is audited | Done | `kyc.document_viewed` audit entry |
| Secrets only from environment; `.env` git-ignored; `.env.example` has no values | Done | Use a secret manager in production |
| Key rotation procedure (versioned ciphertext prefix exists: `v1.`) | Partial | Rotation job not implemented; plan before launch |
| Data retention and deletion policy | To do | Needs legal input (CBI record-keeping rules) |
| Data residency (hosting location approved by the Central Bank of Iraq) | To do | Confirm with the partner and regulator |

## Financial integrity

| Control | Status | Where / notes |
|---|---|---|
| Integer minor units only (BIGINT columns, BigInt arithmetic) | Done | Test asserts every `*Minor` column is `bigint` |
| Double-entry, balanced per currency, enforced at commit by the database | Done | Deferred constraint triggers; tests |
| Append-only ledger and audit log | Done | Triggers; tests for UPDATE/DELETE/TRUNCATE |
| Row locking and retries; no overdraft under concurrency | Done | Concurrency integration test |
| Idempotency keys (API + unique columns) for every money operation | Done | Tests for replays and duplicate webhooks |
| Webhook HMAC verification on the raw body, 5-minute window, event de-duplication | Done | Tests for forged, stale, tampered and replayed events |
| Deposit amount/currency must match the partner confirmation | Done | Test |
| Reconciliation against the provider's view | Partial | Implemented for deposits/withdrawals in sandbox; partner statement import needed |
| Ledger integrity check and accounting equation on the admin Ledger page | Done | `checkLedgerIntegrity` |

## Infrastructure and operations (before production)

| Control | Status | Notes |
|---|---|---|
| TLS 1.2+ termination, HTTPS only, `APP_URL=https://…` | To do | Reverse proxy / load balancer |
| Run the app as non-root in a read-only container | Done | `Dockerfile`, `docker-compose.yml` (verified) |
| Separate database roles: app role without superuser or DDL rights; migrations with a separate role | To do | Triggers can be bypassed only by superusers |
| Encrypted backups, point-in-time recovery, restore drills | To do | Managed PostgreSQL recommended |
| Centralized logging, alerting on failed webhooks, integrity check failures, lockouts | Partial | Health endpoint and structured logs exist; wire to monitoring |
| Background worker for notification dispatch and cleanup (rate limits, idempotency records) | Partial | Functions exist (`dispatchQueuedNotifications`, `purgeExpired*`); schedule them |
| WAF / DDoS protection | To do | At the edge |
| Dependency and container scanning in CI; pinned versions | Partial | Versions pinned; add `npm audit`/scanner to CI |
| Independent penetration test and code review | To do | Required before go-live |
| Incident response and breach notification procedure | To do | Organizational |
| PCI DSS scope assessment with the issuer (expected SAQ A-level scope if hosted card view is used) | To do | With the card issuing partner |
| MFA and least privilege for cloud/infra accounts | To do | Organizational |
