# ESAAD PAY — Architecture and decisions

ESAAD PAY is a white-label digital wallet and card platform for Iraq (IQD and USD), built to sit in
front of a **licensed** Iraqi bank or payment service provider (PSP). ESAAD PAY does not hold
customer funds itself and has no direct connection to Visa, Mastercard or any Iraqi switch: every
real financial operation must be executed by the licensed partner and confirmed back through a
signed webhook. Until such a partner is contracted the platform runs in **SANDBOX MODE — NO REAL
MONEY** with a built-in simulator that plays the partner's role.

## 1. Overview

```
                   ┌──────────────────────── Next.js 15 (one deployable) ────────────────────────┐
 Customer (web,    │  App Router pages (React Server Components, Arabic RTL / English LTR)       │
 mobile browser) ──┼─▶  /(public) /(auth) /(app) /cards  ·  /admin (portal)                       │
                   │                                                                              │
 Admin staff ──────┼─▶ /api/v1/**  route handlers ── apiRoute(): CSRF, envelope, errors, req-id   │
                   │        │                                                                     │
 Licensed partner ─┼─▶ /api/webhooks/provider/:name  (signature verified on the raw body)        │
 (or sandbox)      │        ▼                                                                     │
                   │  src/modules/*  domain services (auth, kyc, wallet, ledger, cards, approvals,│
                   │                 compliance, reports, support, notifications, audit, …)       │
                   │        │                       │                                             │
                   │        ▼                       ▼                                             │
                   │  src/providers/*  PaymentProvider interface      src/services/*             │
                   │   ├─ sandbox  (simulator, signs its own webhooks)  rate limit, messaging,    │
                   │   └─ production (disabled until go-live)            encrypted file storage    │
                   └────────┬────────────────────────────────────────────────────────────────────┘
                            ▼
                PostgreSQL 16 (Prisma) — ledger triggers, append-only audit log, outbox
```

- **One application**, server-rendered. Pages read data on the server directly from the domain
  services; client components call the JSON API for mutations. There is no separate SPA.
- **Domain services own all business rules.** Route handlers only authenticate, validate and call
  a service. Services re-validate critical input (defence in depth) so they are safe to call from
  jobs, scripts or tests.
- **Providers are adapters.** Nothing outside `src/providers` knows which bank is behind the
  platform. The sandbox adapter and the future partner adapter implement the same interface.

## 2. Source layout

| Path | Contents |
|---|---|
| `src/app` | Pages, layouts, API route handlers, `manifest.ts`, error and not-found pages |
| `src/components` | Design system (`ui/`), brand (`brand/`), client helpers (`client/`), forms, layouts, admin tools |
| `src/modules` | Domain services: `auth`, `admin`, `kyc`, `wallet`, `ledger`, `transactions`, `cards`, `approvals`, `compliance`, `reports`, `support`, `notifications`, `settings`, `audit`, `webhooks`, `idempotency` |
| `src/providers` | `interfaces/` (contracts and normalized events), `sandbox/`, `production/`, `registry.ts`, `webhook-signature.ts`, `http-client.ts` |
| `src/services` | Rate limiting, SMS/e-mail/push adapters (sandbox = log only), encrypted file storage |
| `src/lib` | Money (BigInt), crypto, env validation, errors, i18n, phone/IBAN, TOTP, passwords, HTTP helpers |
| `prisma` | Schema (35 models), migrations (including `ledger_integrity`), bootstrap and dev seed |
| `tests` | Vitest unit tests and integration tests against a real PostgreSQL database |
| `docs` | This documentation |

## 3. Money and the ledger

### Representation
All amounts are `BigInt` integers in ISO 4217 minor units, stored in `BIGINT` columns and sent
as strings in JSON. Parsing, formatting, fee calculation and currency conversion are integer-only
(`src/lib/money.ts`). IQD uses exponent 3 (fils) for network compatibility but customers enter
and see whole dinars, and fees round half-up to whole dinars.

### Double-entry ledger
Every balance is a `LedgerAccount`. Customer wallets have one account per currency; the platform
has system accounts per currency:

| Account | Type | Normal side | Purpose |
|---|---|---|---|
| `SYS:PARTNER_SETTLEMENT:<CCY>` | Asset | Debit | Funds held at the licensed partner (safeguarding) |
| `SYS:WITHDRAWAL_CLEARING:<CCY>` | Liability | Credit | Withdrawals sent to the partner, not yet settled |
| `SYS:CARD_AUTH_CLEARING:<CCY>` | Liability | Credit | Card authorizations on hold |
| `SYS:FEE_REVENUE:<CCY>` | Revenue | Credit | Fees earned |
| `SYS:OPERATIONAL_ADJUSTMENTS:<CCY>` | Expense | Debit | Approved manual corrections |
| `SYS:SUSPENSE:<CCY>` | Liability | Credit | Unmatched items |
| Customer wallet | Liability | Credit | What ESAAD PAY owes the customer |

Posting rules (DR = debit, CR = credit):

| Event (trigger) | Entries |
|---|---|
| Deposit confirmed by partner webhook | DR partner settlement / CR wallet |
| Withdrawal requested | DR wallet (amount + fee) / CR withdrawal clearing |
| Withdrawal confirmed | DR withdrawal clearing / CR partner settlement (amount) + CR fee revenue (fee) |
| Withdrawal failed | DR withdrawal clearing / CR wallet (full release) |
| Internal transfer | DR sender wallet (amount + fee) / CR recipient wallet + CR fee revenue |
| Card fee | DR wallet / CR fee revenue |
| Card authorization approved | DR wallet / CR card-auth clearing |
| Card settlement | DR card-auth clearing / CR partner settlement (any unused hold back to the wallet) |
| Card reversal | DR card-auth clearing / CR wallet |
| Merchant refund | DR partner settlement / CR wallet |
| Approved fee refund | DR fee revenue / CR wallet |
| Approved adjustment | DR operational adjustments / CR wallet (or the reverse for a debit) |

### Integrity guarantees (enforced by PostgreSQL, migration `ledger_integrity`)
1. `ledger_entries`, `ledger_transactions` and `audit_logs` are **append-only** (UPDATE, DELETE
   and TRUNCATE raise errors). Corrections are new, reversing postings.
2. **Deferred constraint triggers** reject, at commit, any ledger transaction that does not balance
   per currency or has fewer than two entries.
3. Every entry must use its account's currency; amounts must be positive.
4. **No balance editing:** `ledger_accounts.balanceMinor` can only change while the posting service
   has set the transaction-local flag `esaad.ledger_posting = on`. A direct `UPDATE` from a SQL
   client or a buggy code path fails. Wallets and clearing accounts can never go negative (CHECK).
5. The cached balance is checked against the sum of entries by `checkLedgerIntegrity()` (admin
   Ledger page) together with the accounting equation per currency.

### Concurrency
Postings lock the affected ledger accounts with `SELECT … FOR UPDATE` in a deterministic order
(sorted ids) under READ COMMITTED, check balances and limits inside the lock, then post. Deadlocks
and serialization failures are retried. An integration test fires eight concurrent transfers at a
wallet that can afford three and verifies that exactly the affordable ones succeed.

### Idempotency
Each money operation has a unique idempotency column (`deposits.idempotencyKey`,
`transfers.idempotencyKey`, `ledger_transactions.idempotencyKey = "deposit:<id>"` …) plus the
API-level `Idempotency-Key` store. A replayed request or redelivered webhook can never post twice.

## 4. Balances change only through verified backend events

The customer UI can only *request* operations. A deposit request creates a `PENDING` deposit with
payment instructions; the wallet is credited only when the partner's signed `deposit.completed`
webhook arrives and its amount and currency match. The sandbox simulator uses exactly that path: it
builds the partner event, signs it with `SANDBOX_WEBHOOK_SECRET` and submits it to the same
`receiveProviderWebhook()` function as a real webhook, so the sandbox exercises the production code.

## 5. Security architecture (summary)

Details and status per control: `docs/SECURITY_CHECKLIST.md`.

- Passwords: argon2id. OTPs: 6 digits, HMAC-hashed with a per-challenge id, 5-minute expiry,
  5 attempts. Admin MFA: mandatory TOTP with replay protection; secrets encrypted.
- Sessions: database-backed, random 256-bit tokens stored as SHA-256 hashes, `HttpOnly`,
  `Secure` + `__Host-` prefix on HTTPS, `SameSite=Lax` (customers) / `Strict` (admins), idle and
  absolute timeouts, rotation after the second factor.
- CSRF: custom header + Origin + Sec-Fetch-Site checks on every cookie-authenticated mutation.
- CSP with a per-request nonce and `'strict-dynamic'`; `frame-ancestors 'none'`; HSTS; nosniff.
- PII at rest: identity document numbers, payout destinations, MFA secrets and every uploaded file
  are encrypted with AES-256-GCM (bound to their record id as associated data). Document numbers
  also get an HMAC blind index for duplicate detection without decryption.
- No PAN, CVV or expiry is ever generated, stored or displayed. Cards are referenced by an issuer
  token and the last four digits; full details are meant for the issuer's PCI DSS hosted view.
- RBAC with six roles and 31 permissions, loaded from the database on every admin request.
- Hash-chained audit log, serialized with an advisory lock, verifiable from the admin portal.

## 6. Compliance architecture (summary)

Details: `docs/COMPLIANCE_CHECKLIST.md`.

- KYC with six statuses; **no automatic approval** in any mode. Provider checks are advisory.
- AML rules (large transaction, velocity, structuring, new account high value, duplicate identity)
  raise alerts only; they never block, file or decide.
- Case management and a suspicious transaction report (STR) workflow with the four-eyes rule. The
  system never files a report: "filed" records that an authorized officer submitted it outside the
  system, with the authority's reference.
- Maker-checker for adjustments, refunds, settings and exchange rates.

## 7. Notifications

Notifications are written to the `notifications` table inside the same database transaction as the
business change (transactional outbox) and dispatched afterwards to SMS, e-mail and push adapters.
In sandbox mode the adapters only log (`[SANDBOX] SMS not sent`). In-app notifications are read
directly from the table.

## 8. Internationalization

Arabic is the default locale (`ep_locale` cookie, no locale prefix in URLs). Dictionaries in
`src/lib/i18n/dictionaries` are type-checked to have identical keys and a unit test checks keys,
list lengths and `{placeholders}`. Layout uses logical CSS properties (`ms-`, `pe-`, `start-`), so
one codebase serves RTL and LTR. Numbers use Western digits; dates use the Asia/Baghdad time zone.
Card faces, IBANs, phone numbers and amounts are isolated as LTR runs.

## 9. Design system

Palette from the brief: deep black `#090B10`, charcoal `#151922`, metallic gold `#D6B15E`, white
and light gray. Typefaces: **Reem Kufi** for display (Kufic script is named after Kufa, Iraq) and
**IBM Plex Sans Arabic** for the interface (Arabic and Latin designed together). The visual motif
is the cuneiform wedge — bookkeeping on clay tablets in southern Iraq produced the oldest known
ledgers — used in the logo (three wedges forming an "E") and as a quiet texture on cards and
panels. Card networks are written as plain text; no network, bank or Qi logos are imitated.

## 10. Decisions (ADR summary)

| # | Decision | Why | Consequence / revisit when |
|---|---|---|---|
| 1 | Single Next.js application for UI and API | One deployable, shared types, server rendering for slow mobile networks | Split admin or API into separate services if teams or load require it |
| 2 | Ledger in PostgreSQL with database triggers | Integrity holds even with buggy code or manual SQL access | Superuser can bypass triggers: restrict that role in production |
| 3 | BigInt minor units; IQD exponent 3, whole-dinar input | ISO 4217 and card network compatibility, no float errors | Display rounding is explicit and tested |
| 4 | Database sessions instead of JWT | Instant revocation (suspension, password change, logout everywhere) | One indexed lookup per request |
| 5 | CSRF via custom header + Origin checks | Works with SameSite cookies, no token plumbing in forms | Never enable permissive CORS |
| 6 | Rate limits in PostgreSQL | No extra infrastructure for the first deployment | Move to Redis at high traffic (interface is isolated in `services/rate-limit.ts`) |
| 7 | Transactional outbox for notifications | A notification is never sent for a rolled-back change | Run the dispatcher as a worker in production |
| 8 | Balances change only via provider webhooks | Matches the licensed-partner model; prevents fake money | Partner must support signed webhooks or polling (adapter can poll) |
| 9 | Maker-checker for every manual financial change; no balance editing UI | Separation of duties | Two finance users are needed in operations |
| 10 | AML rules alert only; STR filing recorded manually | Legal determinations need authorized humans | Thresholds are configurable settings |
| 11 | KYC never auto-approved | Required by the brief and regulators | Reviewer workload scales with sign-ups |
| 12 | No card credentials in the platform | Keeps ESAAD PAY out of PCI DSS cardholder-data scope | Requires issuer hosted card view / tokenization |
| 13 | Encrypted files on local disk behind a storage interface | Simple first deployment | Use S3-compatible object storage with server-side encryption at scale |
| 14 | `/cards` is shared: marketing page for visitors, card list for signed-in customers | Matches the page list in the brief | Detail and request pages are protected by middleware |
| 15 | Exchange rates typed in from an authorized source and approved | The platform must never invent live rates | Integrate the partner's rate feed later, still through approval |
| 16 | Fees and limits are settings with sample defaults | Real values depend on the partner contract and approvals | Change via maker-checker in Admin → Settings |
| 17 | Arabic-first, cookie-based locale | Primary audience; clean URLs | Add locale-prefixed URLs if SEO needs it |
