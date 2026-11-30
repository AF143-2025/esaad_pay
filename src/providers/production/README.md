# Production provider adapter (disabled)

`production-provider.ts` is a deliberate placeholder. Every operation throws
`ProviderNotConfiguredError` (`PROVIDER_UNAVAILABLE`, HTTP 503) and every capability is `false`, so
no real money can move and no real card can be issued.

It stays this way until **all** go-live conditions are met:

1. A licensed Iraqi bank or payment service provider has been selected.
2. Official API documentation has been obtained.
3. Contracts are signed.
4. Required regulatory approvals are obtained.
5. Security and integration tests pass.

Then implement the partner adapter in `src/providers/production/<partner>/` following
`docs/PROVIDER_INTEGRATION.md`. Do not invent endpoints, payload formats or signature schemes:
use only the partner's official documentation. Never put credentials in code or in frontend
bundles.
