# ESAAD PAY — إسعاد باي

> **SANDBOX MODE — NO REAL MONEY · وضع التجربة — لا توجد أموال حقيقية**
>
> منصة محفظة رقمية وبطاقات للعراق (دينار ودولار) مبنية للعمل خلف مصرف أو مزوّد خدمات دفع **مرخّص**.
> لا تتحرك أموال حقيقية ولا تُصدر بطاقات حقيقية حتى يتم التعاقد مع شريك مرخّص والحصول على الموافقات التنظيمية.
> ESAAD PAY لا تملك ترخيصاً ولا موافقة تنظيمية حالياً.

A complete Arabic-first (RTL) / English fintech application by ESAAD Digital Advertising &
Marketing: customer wallet app, card management, admin portal with maker-checker, compliance
tooling, an immutable double-entry ledger and a provider adapter layer with a built-in sandbox
partner. Real money movement requires a licensed Iraqi bank or PSP adapter (see
[docs/PROVIDER_INTEGRATION.md](docs/PROVIDER_INTEGRATION.md)).

## Features

**Customers** — registration with phone/e-mail OTP verification · password + SMS OTP sign-in ·
6-state KYC with document upload · IQD and USD wallets · deposit requests, withdrawals to Iraqi
IBANs, instant transfers by phone number · fee previews and receipts · virtual/physical,
debit/prepaid Visa or Mastercard cards (via the issuing partner) with freeze, controls, limits,
replacement and delivery tracking · transaction search and filters · notifications · support
tickets · session management · Arabic and English.

**Administrators** (`/admin`, mandatory TOTP) — dashboard metrics · customer search and
suspension · KYC review queue (never automatic) · card requests and card actions · transactions
with ledger postings · ledger integrity, reconciliation · maker-checker approvals (adjustments,
fee refunds, settings, exchange rates) · AML alerts, cases and STR workflow (four-eyes, no
automatic filing) · reports with CSV export · support queue · settings, provider status, admin
users, webhooks · sandbox console · hash-chained audit log. Six roles, 31 permissions.

**Platform** — integer minor units everywhere · append-only ledger and audit log enforced by
PostgreSQL triggers · balances change only through signed provider webhooks · idempotency ·
AES-256-GCM encryption of PII and files · CSP with nonces · rate limiting · transactional outbox.

## Stack

Next.js 15 (App Router) · React 19 · TypeScript 5.9 (strict) · Tailwind CSS 3 · PostgreSQL 16 ·
Prisma 6 · Zod · argon2id · Vitest. Fonts: Reem Kufi, IBM Plex Sans Arabic (self-hosted).

## Quick start (local)

Requirements: Node.js 20.18+ (22 recommended), PostgreSQL 14+ (16 recommended).

```bash
npm ci
cp .env.example .env
# Fill SESSION_SECRET, ENCRYPTION_KEY, BLIND_INDEX_KEY (openssl rand -hex 32 each),
# SANDBOX_WEBHOOK_SECRET (openssl rand -hex 24) and DATABASE_URL.

npm run db:deploy        # migrations, including the ledger integrity triggers
npm run db:bootstrap     # roles, permissions, system ledger accounts, default settings
npm run db:seed          # optional: fictional sandbox data driven through the real workflows
npm run dev              # http://localhost:3000
```

Fictional seed accounts (password `Sandbox!2026pass`, or `SEED_PASSWORD` if set):

| Who | Sign in | Notes |
|---|---|---|
| Customer (approved, funded, cards) | `ahmed@esaadpay.test` or `+9647000000101` | SMS code is shown on screen in sandbox |
| Customer (approved) | `sara@esaadpay.test` | |
| Customer (KYC pending) | `omar@esaadpay.test` | Appears in the KYC queue |
| Customer (unverified) | `zainab@esaadpay.test` | |
| Admins | `super@`, `ops@`, `support@`, `compliance@`, `compliance2@`, `finance@`, `finance2@`, `auditor@esaadpay.test` at `/admin/login` | TOTP secrets in `.seed-credentials.local.json` (git-ignored). Current code: `npm run totp -- super@esaadpay.test` |

Try it: as `ops@`, open **Admin → Sandbox console** and confirm Sara's pending deposit; her
balance changes only then. As `finance@`, propose an adjustment; sign in as `finance2@` to approve.

## Docker

```bash
cp .env.example .env     # fill secrets and POSTGRES_PASSWORD
docker compose up -d --build
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for production settings, TLS, database roles,
backups and scheduled jobs.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Develop, build (runs `prisma generate`), serve |
| `npm run typecheck` / `lint` | TypeScript and ESLint |
| `npm run test:unit` | Unit tests (no database) |
| `npm run test:integration` | Integration tests: drops and recreates the database in `TEST_DATABASE_URL` (its name must end in `_test`; the role needs `CREATEDB`) |
| `npm run check` | Typecheck + lint + all tests + build |
| `npm run db:deploy` / `db:bootstrap` / `db:seed` | Migrations, reference data, sandbox demo data |
| `npm run db:reset` | Development only: reset the database and seed |
| `npm run totp -- <admin e-mail>` | Development only: current TOTP code for a seeded admin |

## Project layout

```
src/app          pages (public, auth, customer app, /cards, /admin) and /api route handlers
src/components   design system, brand, forms, layouts, admin tools
src/modules      domain services (auth, kyc, wallet, ledger, cards, approvals, compliance, …)
src/providers    provider interfaces, sandbox simulator, disabled production adapter
src/services     rate limiting, messaging (sandbox), encrypted file storage
src/lib          money, crypto, i18n, validation, env, errors, TOTP, passwords
prisma           schema, migrations, bootstrap, seed
tests            unit and integration tests
docs             architecture, API, deployment, security, compliance, provider integration, report
```

## Documentation

- [Implementation report (Arabic)](docs/IMPLEMENTATION_REPORT.md)
- [Architecture and decisions](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Deployment guide](docs/DEPLOYMENT.md)
- [Security checklist](docs/SECURITY_CHECKLIST.md)
- [Compliance checklist](docs/COMPLIANCE_CHECKLIST.md)
- [Licensed provider integration](docs/PROVIDER_INTEGRATION.md)

## Important

- No real financial transactions, card issuance or money transfers are active. They require an
  authorized provider integration and regulatory approval.
- Fees, limits and AML thresholds are sample values for development.
- Visa and Mastercard are trademarks of their owners and are named only to describe planned card
  networks; no network or bank logos are used.
- All people, accounts and documents in the seed are fictional.
