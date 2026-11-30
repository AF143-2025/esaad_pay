# ESAAD PAY — Compliance checklist

> ESAAD PAY does **not** hold a payment licence and has **no** regulatory approval. This software
> is built so that a licensed Iraqi bank or payment service provider can operate it under its own
> licence (white-label / Banking-as-a-Service). Nothing in this document is legal advice; every
> item marked "needs regulator/partner" must be confirmed with Iraqi counsel, the partner's
> compliance team and the Central Bank of Iraq (CBI).

Status legend: **Built** = supported by the software · **Configure** = built, needs real values or
procedures · **Needs regulator/partner** = cannot be completed by software.

## Licensing and structure

| Item | Status | Notes |
|---|---|---|
| Licensed bank / PSP selected as issuer, safeguarding institution and settlement partner | Needs regulator/partner | Go-live requirement 1 |
| CBI approval for the product, white-label arrangement and outsourcing | Needs regulator/partner | Go-live requirement 4 |
| Visa / Mastercard programme through the issuing partner (BIN sponsorship) | Needs regulator/partner | ESAAD PAY never connects to networks directly |
| Contracts: partner agreement, data processing, SLA, incident duties | Needs regulator/partner | Go-live requirement 3 |
| Product disclosures, fees schedule, terms and privacy approved by counsel | Configure | Pages exist (`/terms`, `/privacy`, `/fees`) with placeholder wording; versions recorded at sign-up |
| No claims of licensing or live service in the UI | Built | Sandbox banner on every page; marketing copy states the service starts only after partner contracts and approvals |

## Customer due diligence (KYC)

| Item | Status | Notes |
|---|---|---|
| Collection of name (Arabic + Latin), date of birth, nationality, address, phone, e-mail | Built | Onboarding wizard |
| Identity document capture (national ID, passport, residence permit), front/back/selfie | Built | Files encrypted at rest |
| Six KYC states: not submitted, pending, under review, approved, rejected, additional information required | Built | |
| Human review with checklist, internal reason and customer message | Built | Admin → KYC reviews |
| **No automatic approval** (provider checks are advisory only) | Built | Tested: a "clear" provider check does not approve |
| High-risk customers can only be approved by compliance | Built | `decideKyc` |
| Duplicate identity detection (blind index) raises an alert | Built | |
| Age check (18+) and document expiry validation | Built | Validation schema |
| Liveness / biometric verification and document authenticity checks | Needs regulator/partner | Integrate an approved eKYC vendor through the `KycProvider` interface |
| Tiered limits per KYC level | Configure | `kycTier` stored; limits are global settings today |
| Periodic review / re-KYC and document expiry monitoring | Configure | Data available; scheduling not implemented |
| Sanctions and PEP screening (UN, OFAC, EU, local lists) | Needs regulator/partner | Not implemented; add via provider or screening vendor |

## Anti-money laundering and counter-terrorist financing

| Item | Status | Notes |
|---|---|---|
| Transaction monitoring rules: large transaction, velocity, structuring, new account high value, duplicate identity | Built | `aml.service.ts`; thresholds in settings (sample values) |
| Rules raise alerts only — no automatic blocking, decisions or reports | Built | Tested |
| Customer risk rating (low/medium/high) updated from alerts | Built | `refreshCustomerRisk` |
| Alert triage (dismiss / escalate) with mandatory notes | Built | |
| Case management: notes, assignment, status, decision notes, closure rules | Built | |
| Suspicious transaction report: draft → approval by a second officer → filing recorded with authority reference | Built | The system never files; tested four-eyes rule |
| Thresholds calibrated to CBI / AML Office requirements | Needs regulator/partner | Sample defaults only |
| MLRO appointment, AML policy, training | Needs regulator/partner | Organizational |
| Reporting channel to Iraq's Anti-Money Laundering and Counter-Terrorism Financing Office | Needs regulator/partner | Officers file outside the system and record the reference |

## Payments, consumer protection and operations

| Item | Status | Notes |
|---|---|---|
| Configurable fees and limits per currency (per transaction, daily, monthly, max balance) | Configure | Change only through maker-checker approval |
| Fee disclosure before confirmation (deposit, withdrawal, transfer, card) | Built | Fee previews and confirmation dialogs |
| Receipts for every transaction | Built | Printable bilingual receipt |
| Complaints handling: support tickets with categories, priority, status, internal notes | Built | |
| Card controls: freeze, online/international toggles, limits, replacement | Built | |
| Exchange rates only from an authorized source, approved by a second officer | Built | No rates are fetched or invented |
| Reconciliation with partner records | Configure | Status reconciliation built; statement-level reconciliation needs partner files |
| Safeguarding of customer funds at the partner, daily balance reconciliation | Needs regulator/partner | Ledger account `PARTNER_SETTLEMENT` models it |
| Chargebacks and disputes with the card issuer | Needs regulator/partner | Not implemented |

## Records, audit and data

| Item | Status | Notes |
|---|---|---|
| Immutable, hash-chained audit log of administrative and security events | Built | Verification button in Admin → Audit log |
| Append-only ledger with full history | Built | |
| Regulatory and financial reports (deposits, withdrawals, fees, refunds, daily, monthly) with CSV export | Built | Exports are audited |
| Record retention periods | Needs regulator/partner | Define per CBI rules; no deletion jobs exist |
| Data protection: consent capture (terms/privacy versions and timestamps), encryption of sensitive data | Built | |
| Data residency and cross-border transfer approval | Needs regulator/partner | |
| Customer data export / correction requests | Configure | Support workflow; no self-service export |

## Before go-live (summary)

1. Sign the partner contract and obtain the partner's official API documentation.
2. Obtain the required CBI approvals for the product and the outsourcing arrangement.
3. Calibrate AML thresholds, fees and limits with the partner's compliance team and approve them in
   the admin portal (maker-checker).
4. Integrate sanctions/PEP screening and an approved eKYC vendor.
5. Finalize legal texts (Arabic and English) and record their versions.
6. Complete security and integration testing (see `SECURITY_CHECKLIST.md`) and an independent
   penetration test.
7. Only then implement the production adapter and set `PROVIDER_PRODUCTION_ENABLED=true`
   (see `PROVIDER_INTEGRATION.md`).
