# ESAAD PAY — Licensed provider integration guide

This guide explains how to connect ESAAD PAY to a licensed Iraqi bank or payment service provider
(the "partner") once a contract exists. **No partner API is implemented today and no endpoint of
APS, Tabadul, Qi, any bank, Visa or Mastercard has been invented or assumed.** Every integration
detail below must come from the partner's official documentation.

## 1. Where the boundary is

```
ESAAD PAY domain services ──▶ PaymentProvider interface ──▶ adapter ──▶ partner API
           ▲                                                   │
           └──── receiveProviderWebhook() ◀── signed events ◀──┘
```

- `src/providers/interfaces/index.ts` — the contract (`PaymentProvider` with `onboarding`, `kyc`,
  `wallets`, `deposits`, `withdrawals`, `cards`, `transactions`, `refunds`, `webhooks`).
- `src/providers/interfaces/events.ts` — normalized events the platform understands
  (`deposit.completed`, `card.authorization`, …). Adapters translate partner payloads into these.
- `src/providers/sandbox/` — reference implementation that simulates a partner.
- `src/providers/production/production-provider.ts` — the **disabled** production placeholder.
  Every method throws `PROVIDER_UNAVAILABLE` ("Live payment provider is not connected … No real
  financial operation was performed") and all capabilities are `false`, so the UI hides or
  refuses money features.
- `src/providers/registry.ts` — selects the adapter from `PAYMENT_PROVIDER_MODE`.

## 2. Go-live conditions (all required)

1. A licensed Iraqi bank or payment service provider has been selected.
2. Official API documentation has been obtained.
3. Contracts are signed.
4. Required regulatory approvals are obtained.
5. Security and integration tests pass.

The admin portal shows this list under **Settings → Provider**. Only after all five are met should
anyone implement the adapter and set `PAYMENT_PROVIDER_MODE=production` and
`PROVIDER_PRODUCTION_ENABLED=true`.

## 3. Implementing the adapter

1. Create `src/providers/production/<partner>/index.ts` with a class implementing
   `PaymentProvider`. Set `capabilities` to exactly what the contract covers (currencies, card
   networks, products). Anything `false` is refused by the services with `PROVIDER_UNAVAILABLE`.
2. Use `createProviderHttpClient()` (`src/providers/http-client.ts`) for outbound calls: base URL
   and credentials from `PROVIDER_API_BASE_URL`, `PROVIDER_API_KEY`, `PROVIDER_API_SECRET`
   (environment / secret manager only — never in code or the frontend), timeouts
   (`PROVIDER_TIMEOUT_MS`), idempotency keys, retries with jittered backoff for idempotent calls
   only, Zod validation of every response, redacted logs. Implement request signing / mTLS exactly
   as the partner documents.
3. Map each interface method to the documented partner operation:

| Interface method | Typical partner capability (confirm in their docs) |
|---|---|
| `onboarding.registerCustomer` | Create customer / account at the partner after KYC approval |
| `kyc.submitVerification` | Optional automated screening; result is advisory only |
| `wallets.authorizeInternalTransfer` | Approve a book transfer between two customer accounts |
| `deposits.createDepositIntent` | Virtual account / payment reference for bank transfer or agent cash-in |
| `withdrawals.initiateWithdrawal` | Outgoing transfer to an Iraqi IBAN |
| `cards.issueCard`, `activateCard`, `setCardStatus`, `updateControls` | Card management via the issuing processor |
| `cards.createSecureDetailsSession` | Issuer's PCI DSS hosted card-details view (never return PAN/CVV to ESAAD PAY) |
| `transactions.getTransactionStatus` | Status lookup used by reconciliation |
| `refunds.initiateRefund` | Refund through the partner where applicable |
| `webhooks.verify` / `webhooks.parse` | Signature verification and payload normalization |

4. **Webhooks.** Add the partner's secret as `PROVIDER_WEBHOOK_SECRET`. In `webhooks.verify`,
   verify the documented signature over the raw body with a constant-time comparison and a
   timestamp window; in `webhooks.parse`, map payloads to the normalized events with stable event
   ids. The route `POST /api/webhooks/provider/<adapter name>` and the processing pipeline
   (de-duplication, idempotent handlers, failure recording and retry from the admin portal) are
   already in place. If the partner cannot push events, implement polling that feeds the same
   pipeline.
5. Register the adapter in `registry.ts` for `PAYMENT_PROVIDER_MODE=production` when
   `PROVIDER_PRODUCTION_ENABLED=true`.
6. **Tests.** Copy the sandbox integration tests (`tests/integration/*`) to run against the
   partner's test environment: deposits credited only after confirmation, duplicate and forged
   webhooks rejected, withdrawals released on failure, card authorization declines, reconciliation.

## 4. Data the partner needs from ESAAD PAY

Customer reference (`customerNumber`), legal names (Arabic and Latin), date of birth, nationality,
phone, e-mail, KYC decision and documents (as agreed in the data processing agreement), wallet
currency, card product choices and delivery address. Exchange only what the contract requires.

## 5. Operational checklist for the switch

- [ ] Partner test credentials stored in the secret manager; production credentials separate.
- [ ] Webhook endpoint reachable over HTTPS from the partner's IP ranges (allow-list at the edge).
- [ ] Reconciliation: import daily partner statements and match them against `PARTNER_SETTLEMENT`
      postings and transaction references; investigate every difference.
- [ ] Fees, limits and AML thresholds approved by compliance and entered through maker-checker.
- [ ] `SANDBOX_EXPOSE_OTP=false`, real SMS/e-mail providers configured (`SMS_PROVIDER_*`,
      `EMAIL_PROVIDER_*`) and tested.
- [ ] Sandbox data never migrated into production; production starts from an empty database with
      `npm run db:deploy && npm run db:bootstrap` (no seed).
- [ ] Rollback plan: setting `PROVIDER_PRODUCTION_ENABLED=false` immediately disables every live
      operation while keeping the ledger and history readable.
