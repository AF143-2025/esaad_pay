# ESAAD PAY — API reference

All endpoints are served by the Next.js application under `/api`. This document describes the
conventions every endpoint follows and lists every route. Request/response schemas are defined
with Zod next to each handler (`src/app/api/**/route.ts`) and in `src/lib/validation.ts`;
those files are the source of truth.

> **SANDBOX MODE — NO REAL MONEY.** With `PAYMENT_PROVIDER_MODE=sandbox` no request moves real
> money or issues a real card. Balances change only when a (sandbox or licensed) provider
> confirms an operation through a signed webhook.

## Conventions

### Envelope

Successful responses: `{ "data": … }`. Errors:

```json
{ "error": { "code": "INSUFFICIENT_FUNDS", "message": "…", "details": { … } }, "requestId": "…" }
```

`details.fieldErrors` maps field names to i18n keys (e.g. `{ "iban": ["invalid_iban"] }`) so the
client can show localized messages. Every response carries `x-request-id` (sent back from an
incoming `x-request-id` when present) and `cache-control: no-store`.

### Money

- Amounts are **integers in ISO 4217 minor units**, serialized as **strings** in JSON
  (`"amountMinor": "25000000"`) because they are BigInt values. Never parse them as floats.
- IQD uses exponent 3 (1 IQD = 1000 minor units) for network compatibility; customers enter and
  see whole dinars. USD uses exponent 2.
- Request bodies take human input as a string field `amount` (`"25000"`, `"1250.50"`,
  Arabic-Indic digits accepted). The server converts it to minor units.

### Authentication

| Client | Mechanism |
|---|---|
| Customer app | `HttpOnly` session cookie `__Host-ep_session` (`ep_session` on plain-HTTP localhost), `SameSite=Lax`. Login is password + SMS OTP (stage `PENDING_OTP` until the code is verified). Idle timeout and absolute TTL are configurable. |
| Admin portal | `HttpOnly` cookie `__Host-ep_admin` (`ep_admin` on localhost), `SameSite=Strict`. Password + mandatory TOTP (RFC 6238). Sessions in `PENDING_MFA` / `PENDING_MFA_ENROLLMENT` can only call the MFA endpoint. |
| Provider webhooks | No cookies. HMAC signature over the raw body (see below). |

Session tokens are random 256-bit values; only their SHA-256 hash is stored. Tokens rotate after
OTP/MFA verification, and a password change signs out every other session.

### CSRF protection

Every cookie-authenticated `POST`/`PATCH`/`PUT`/`DELETE` must send `X-Requested-With: esaadpay`.
If an `Origin` header is present it must match `APP_URL` (or the request host), and
`Sec-Fetch-Site` must be `same-origin`/`none`. Otherwise the API answers `403 CSRF_REJECTED`.

### Idempotency

Money-moving customer endpoints (`POST /deposits`, `/withdrawals`, `/transfers`, `/cards`) require
an `Idempotency-Key` header (UUID recommended). Repeating a request with the same key and body
returns the original response with `idempotent-replayed: true`; reusing the key with a different
body returns `409 IDEMPOTENCY_CONFLICT`. Keys are kept for 24 hours and are additionally enforced by
unique database columns, so a retry can never create a second operation.

### Pagination

List endpoints accept `page` (1-based) and return `{ items, total, page, pages }`.

### Rate limits (fixed window, stored in PostgreSQL)

| Action | Limit |
|---|---|
| Registration | 10 per hour per client IP |
| Customer sign-in | 30 per 15 min per IP and 10 per 15 min per identifier; account locks for 15 min after 5 wrong passwords |
| OTP requests | 1 per 60 s and 5 per hour per user and purpose; 5 attempts per code; codes expire after 5 min |
| Admin sign-in | 20 per 15 min per IP, 8 per 15 min per e-mail; lock after 5 failures |
| Admin MFA | 5 attempts per 10 min per session; TOTP codes cannot be replayed |
| Recipient lookup | 20 per 10 min per customer |
| Password change | 5 per 15 min |
| Support tickets | 10 new tickets and 30 replies per hour; public contact form 5 per hour per IP |
| File uploads | 30 per hour per customer |

Exceeded limits return `429 RATE_LIMITED` with a `retry-after` header. Client IPs are taken from
`X-Forwarded-For` only when `TRUST_PROXY=true`.

### Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 422 | Invalid input; see `details.fieldErrors` |
| `UNAUTHENTICATED` | 401 | No valid session |
| `INVALID_CREDENTIALS` | 401 | Wrong e-mail/phone or password (does not reveal which) |
| `MFA_REQUIRED` | 401 | Admin session has not completed TOTP |
| `FORBIDDEN` | 403 | Missing permission, maker approving own request, four-eyes rule |
| `KYC_REQUIRED` | 403 | Feature needs approved identity verification |
| `VERIFICATION_REQUIRED` | 403 | Phone/e-mail not verified yet |
| `CSRF_REJECTED` | 403 | Missing anti-CSRF header or cross-site request |
| `ACCOUNT_SUSPENDED` | 403 | Account suspended or closed |
| `NOT_FOUND` | 404 | Resource does not exist or belongs to someone else |
| `CONFLICT` | 409 | Duplicate (e.g. phone already registered) |
| `INVALID_STATE` | 409 | Operation not allowed in the current state |
| `IDEMPOTENCY_CONFLICT` | 409 | Idempotency key reused with a different body |
| `PAYLOAD_TOO_LARGE` | 413 | Upload over `MAX_UPLOAD_MB` |
| `UNSUPPORTED_MEDIA` | 415 | Upload is not PDF/JPEG/PNG/WebP (checked by magic bytes) |
| `INSUFFICIENT_FUNDS` | 422 | Balance too low |
| `LIMIT_EXCEEDED` | 422 | Per-transaction/daily/monthly limit or card count |
| `CURRENCY_UNAVAILABLE` | 422 | Currency disabled in settings |
| `ACCOUNT_LOCKED` | 423 | Too many failed sign-ins |
| `RATE_LIMITED` | 429 | Too many requests |
| `OTP_INVALID` / `OTP_EXPIRED` | 400 | Wrong, exhausted or expired one-time code |
| `INVALID_SIGNATURE` | 401 | Webhook signature missing, wrong or outside the 5-minute window |
| `PROVIDER_ERROR` | 502 | Partner declined or returned an unexpected response |
| `PROVIDER_UNAVAILABLE` | 503 | Live provider not connected (production adapter disabled) |
| `INTERNAL_ERROR` | 500 | Unexpected error (details only in server logs) |

## Public

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/contact` | public contact form (rate limited, honeypot protected). |

## Customer authentication

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/auth/login` | password step. Returns stage PENDING_OTP when an SMS code is required. |
| `POST` | `/api/v1/auth/login/otp` | second login step (SMS code). Rotates the session token. |
| `POST` | `/api/v1/auth/logout` | revoke the current session. |
| `POST` | `/api/v1/auth/otp` | send (or resend) a one-time code for phone, e-mail or login verification. |
| `POST` | `/api/v1/auth/otp/verify` | confirm the phone number or e-mail address with a one-time code. |
| `POST` | `/api/v1/auth/password` | change password; signs out every other device. |
| `POST` | `/api/v1/auth/register` | create a customer account and start phone + e-mail verification. |
| `GET` | `/api/v1/auth/sessions` | signed-in devices. |
| `DELETE` | `/api/v1/auth/sessions/:id` | sign out another device. |

## Customer API

Most money endpoints also require approved KYC (`KYC_REQUIRED` otherwise).

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/cards` | customer cards (masked: last 4 digits only, never PAN/CVV). |
| `POST` | `/api/v1/cards` | request a virtual or physical card (requires approved KYC and Idempotency-Key). |
| `GET` | `/api/v1/cards/:id` | card detail with recent activity. |
| `PATCH` | `/api/v1/cards/:id` | online/international toggles and spending limits. |
| `POST` | `/api/v1/cards/:id/actions` | { action: freeze / unfreeze / activate / replace }. |
| `GET` | `/api/v1/cards/:id/secure-details` | a short-lived session for the issuer's PCI DSS compliant hosted card-details view. ESAAD PAY servers never see the PAN or CVV. Sandbox returns "unavailable". |
| `GET` | `/api/v1/deposits` | recent deposit requests. |
| `POST` | `/api/v1/deposits` | create a deposit request (requires Idempotency-Key). The balance changes only when the licensed partner confirms settlement via a signed webhook. |
| `POST` | `/api/v1/files` | multipart upload (field "file", field "purpose": KYC_DOCUMENT / SUPPORT_ATTACHMENT). |
| `GET` | `/api/v1/files/:id` | the owner downloads their own file (decrypted on the fly). |
| `GET` | `/api/v1/kyc` | verification status. |
| `POST` | `/api/v1/kyc` | submit identity verification (always reviewed by a human). |
| `GET` | `/api/v1/me` | current customer profile summary. |
| `PATCH` | `/api/v1/me` | update preferences (language). |
| `GET` | `/api/v1/notifications` | in-app notifications and unread count. |
| `POST` | `/api/v1/notifications/read` | mark some ({ ids }) or all ({}) notifications as read. |
| `POST` | `/api/v1/preferences/locale` | switch language (works signed in or out). |
| `GET` | `/api/v1/support/tickets` | the customer's tickets. |
| `POST` | `/api/v1/support/tickets` | open a ticket. |
| `GET` | `/api/v1/support/tickets/:id` | ticket thread (internal notes excluded). |
| `PATCH` | `/api/v1/support/tickets/:id` | close the ticket. |
| `POST` | `/api/v1/support/tickets/:id` | reply. |
| `GET` | `/api/v1/transactions` | search, category/status/currency filters, date range, pagination. |
| `GET` | `/api/v1/transactions/:id` | transaction detail. |
| `GET` | `/api/v1/transactions/:id/receipt` | downloadable, printable bilingual HTML receipt. |
| `POST` | `/api/v1/transfers` | instant internal transfer by recipient phone number (requires Idempotency-Key). |
| `GET` | `/api/v1/transfers/recipient` | masked recipient name for confirmation. |
| `GET` | `/api/v1/wallets` | IQD and USD wallet balances (minor units as strings). |
| `GET` | `/api/v1/withdrawals` | recent withdrawals (destination masked). |
| `POST` | `/api/v1/withdrawals` | withdraw to an Iraqi IBAN (requires Idempotency-Key). |

Card numbers: the API never returns a PAN, CVV or expiry. `GET /cards/:id/secure-details` returns a
short-lived session for the issuer's PCI DSS hosted view (in sandbox: `{ "type": "unavailable" }`).

## Admin API

Every admin route requires an `ACTIVE` admin session (TOTP completed) and the permission listed in
`src/modules/admin/rbac.ts`. Changes to balances, refunds, settings and exchange rates are only
possible through `POST /admin/approvals` followed by a decision from a **different** administrator.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/admin/admin-users` | list administrators, roles and MFA status. |
| `POST` | `/api/v1/admin/admin-users` | create an administrator (must enroll MFA on first sign-in). |
| `PATCH` | `/api/v1/admin/admin-users/:id` | change role or enable/disable. |
| `GET` | `/api/v1/admin/approvals` | maker-checker queue. |
| `POST` | `/api/v1/admin/approvals` | propose an adjustment, refund, settings change or exchange rate (maker). |
| `POST` | `/api/v1/admin/approvals/:id` | { decision: APPROVE / REJECT, note } (checker ≠ maker). |
| `GET` | `/api/v1/admin/audit-logs` | filter by `action`, `actorId`, `entityId`; 50 per page. |
| `POST` | `/api/v1/admin/audit-logs/verify` | recompute the hash chain. |
| `POST` | `/api/v1/admin/auth/login` | password step; TOTP verification or enrollment follows. |
| `POST` | `/api/v1/admin/auth/logout` | end the administrator session. |
| `POST` | `/api/v1/admin/auth/mfa` | verify a TOTP code, or enroll an authenticator on first sign-in. |
| `POST` | `/api/v1/admin/card-requests/:id` | { action: approve (submit to issuer) / reject }. |
| `GET` | `/api/v1/admin/cards` | card requests and issued cards (never PAN/CVV; tokens omitted). |
| `POST` | `/api/v1/admin/cards/:id` | { action: freeze / unfreeze / block, reason }. |
| `GET` | `/api/v1/admin/compliance/alerts` | AML alert queue. |
| `POST` | `/api/v1/admin/compliance/alerts/:id` | { action: dismiss / escalate, note, caseId? }. |
| `GET` | `/api/v1/admin/compliance/cases` | open cases (or `?status=`). |
| `POST` | `/api/v1/admin/compliance/cases` | open a case. |
| `GET` | `/api/v1/admin/compliance/cases/:id` | case detail with alerts and notes. |
| `POST` | `/api/v1/admin/compliance/cases/:id` | note / status / assign / str_draft / str_submit / str_approve / str_record_filing. |
| `GET` | `/api/v1/admin/customers` | search customers. |
| `GET` | `/api/v1/admin/customers/:id` | full customer profile for operations. |
| `POST` | `/api/v1/admin/customers/:id` | { action: suspend / reactivate, reason }. |
| `GET` | `/api/v1/admin/files/:id` | identity documents (kyc.read) and support attachments (support.read). Every view is audited. |
| `GET` | `/api/v1/admin/kyc` | review queue. |
| `GET` | `/api/v1/admin/kyc/:id` | application detail for the reviewer. |
| `POST` | `/api/v1/admin/kyc/:id` | start review, approve, reject or request information. Never automatic. |
| `GET` | `/api/v1/admin/ledger` | integrity report, system accounts and recent postings. |
| `POST` | `/api/v1/admin/ledger/reconciliation` | compare our statuses with the provider's view. |
| `GET` | `/api/v1/admin/metrics` | dashboard metrics. |
| `GET` | `/api/v1/admin/reports/:type` | `deposits`, `withdrawals`, `fees`, `refunds`, `daily`, `monthly`; `?from=&to=&currency=`; `&format=csv` needs `reports.export`. |
| `POST` | `/api/v1/admin/sandbox` | SANDBOX MODE ONLY: simulate partner/issuer events via signed webhooks. |
| `GET` | `/api/v1/admin/settings` | current settings, provider status and approved exchange rates. |
| `GET` | `/api/v1/admin/support/tickets` | ticket queue (`status`, `priority`, `q`). |
| `GET` | `/api/v1/admin/support/tickets/:id` | ticket with the full conversation. |
| `PATCH` | `/api/v1/admin/support/tickets/:id` | status, priority, assignee. |
| `POST` | `/api/v1/admin/support/tickets/:id` | reply to the customer or add an internal note. |
| `GET` | `/api/v1/admin/transactions` | all transactions with filters. |
| `GET` | `/api/v1/admin/transactions/:id` | detail including ledger postings. |
| `GET` | `/api/v1/admin/webhooks` | recent provider webhook events. |
| `POST` | `/api/v1/admin/webhooks/:id` | retry a failed event (idempotent processing). |

## Provider webhooks

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/webhooks/provider/:provider` | inbound partner events. Authenticated by signature (not cookies), so the CSRF check is disabled for this route only. The raw body is verified BEFORE parsing. |

The sandbox provider signs events with header `x-sandbox-signature: t=<unix seconds>,v1=<hex>`,
where `v1 = HMAC_SHA256(SANDBOX_WEBHOOK_SECRET, "<t>.<raw body>")`. The server verifies the
signature on the raw body before parsing, rejects timestamps more than 300 s away, stores every
event once per `(provider, eventId)` and processes it idempotently. Redeliveries return
`{ "duplicate": true }` (card authorizations return the original decision). Production adapters
must implement the partner's documented scheme with the same guarantees — see
`docs/PROVIDER_INTEGRATION.md`.

Event envelope (sandbox): `{ "id", "type", "occurredAt", "data" }` with types `deposit.completed`,
`deposit.failed`, `withdrawal.completed`, `withdrawal.failed`, `kyc.check.completed`, `card.issued`,
`card.issuance_failed`, `card.delivery_updated`, `card.authorization`, `card.settlement`,
`card.reversal`, `card.refund`.

## Example: sandbox deposit

```bash
# 1. Customer creates a deposit request (balance does NOT change yet)
curl -X POST https://app.example/api/v1/deposits \
  -H 'content-type: application/json' -H 'x-requested-with: esaadpay' \
  -H 'idempotency-key: 6f1c…' --cookie '__Host-ep_session=…' \
  -d '{"currency":"IQD","amount":"250000","method":"BANK_TRANSFER"}'
# → 201 { "data": { "id": "…", "reference": "DP-…", "status": "PENDING", "instructions": {…} } }

# 2. The partner confirms (in sandbox: Admin → Sandbox console → Confirm payment),
#    which sends a signed deposit.completed webhook. Only then is the wallet credited,
#    through a balanced ledger posting (partner settlement DR / customer wallet CR).
```
