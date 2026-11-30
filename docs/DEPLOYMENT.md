# ESAAD PAY — Deployment guide

The application is one Next.js server (standalone output) plus PostgreSQL 14+ (16 recommended).
It runs in **sandbox mode** until a licensed partner adapter exists; production mode without an
adapter keeps every money feature disabled.

## 1. Requirements

- Node.js 20.18+ (22 LTS recommended) or Docker 24+.
- PostgreSQL 16 with a database and an application role.
- A persistent volume for encrypted uploads (`UPLOAD_DIR`), or object storage (see §7).
- HTTPS in front of the app (reverse proxy or load balancer).

## 2. Configuration

Copy `.env.example` to `.env` (or define the variables in your platform's secret manager).

```bash
openssl rand -hex 32   # run once per secret: SESSION_SECRET, ENCRYPTION_KEY, BLIND_INDEX_KEY
openssl rand -hex 24   # SANDBOX_WEBHOOK_SECRET (sandbox only)
```

| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` |
| `APP_URL` | `https://your-domain` (enables `Secure` + `__Host-` cookies) |
| `DATABASE_URL` | Application role, `sslmode=require` for managed databases |
| `SESSION_SECRET`, `ENCRYPTION_KEY`, `BLIND_INDEX_KEY` | 64 hex characters each, unique per environment. **Losing `ENCRYPTION_KEY` makes encrypted data unreadable — back it up in the secret manager.** |
| `TRUST_PROXY` | `true` only behind a proxy that sets `X-Forwarded-For` |
| `PAYMENT_PROVIDER_MODE` | `sandbox` for demos/staging; `production` only after the go-live checklist |
| `PROVIDER_PRODUCTION_ENABLED` | `false` until a partner adapter is implemented and approved |
| `SANDBOX_EXPOSE_OTP` | `true` only in sandbox demos (shows codes on screen); refused in production mode |
| `CUSTOMER_LOGIN_OTP` | `true` |
| `SMS_PROVIDER`, `EMAIL_PROVIDER` | `sandbox` logs only. Real providers must be integrated before launch |
| `UPLOAD_DIR` | Path on a persistent, backed-up volume |

The configuration is validated at first use; the server refuses to start requests with missing or
malformed secrets, `https` missing in production, or `SANDBOX_EXPOSE_OTP=true` in production mode.

## 3. Option A — Docker Compose (verified)

```bash
cp .env.example .env               # fill in the secrets and POSTGRES_PASSWORD
docker compose up -d --build       # db → migrate (migrations + reference data) → app
curl http://localhost:3000/api/health
```

What happens:
- `db`: PostgreSQL 16, data in the `pgdata` volume, not published to the host.
- `migrate`: one-off job running `prisma migrate deploy` (including the ledger integrity triggers)
  and `prisma/bootstrap.ts` (roles, permissions, system ledger accounts, default settings). It is
  idempotent and runs on every `up`.
- `app`: non-root user (uid 1001), read-only root filesystem, all capabilities dropped,
  `no-new-privileges`, health check on `/api/health`, uploads in the `uploads` volume.

Optional fictional demo data (sandbox only; refuses to run in production mode or on a non-empty
database), copying the generated admin TOTP secrets to your machine:

```bash
docker compose run --rm -e NODE_ENV=development -v "$PWD:/out" migrate \
  sh -c "npx tsx prisma/seed.ts && cp .seed-credentials.local.json /out/"
```

Behind a TLS-inspecting corporate proxy, pass its CA certificate as a build secret:
`docker build --secret id=extra_ca,src=./corp-ca.pem --build-arg HTTPS_PROXY=… .`

## 4. Option B — Node.js on a VM

```bash
npm ci
npm run build                      # prisma generate + next build (no secrets needed at build time)
npm run db:deploy                  # apply migrations
npm run db:bootstrap               # reference data (safe to repeat)
cp -r public .next/standalone/ && cp -r .next/static .next/standalone/.next/
NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 node .next/standalone/server.js
```

Run it under systemd or a process manager with automatic restart, as an unprivileged user.

## 5. Reverse proxy and TLS

- Terminate TLS 1.2+ at the proxy; redirect HTTP to HTTPS.
- Forward `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`; set `TRUST_PROXY=true`.
- Limit request bodies to ~8 MB (uploads are capped at `MAX_UPLOAD_MB`).
- Do not cache `/api/*` or authenticated pages (the app sends `no-store`).
- Allow-list the partner's IP ranges for `/api/webhooks/provider/*` if the partner publishes them.

Example (nginx):

```nginx
server {
  listen 443 ssl http2;
  server_name pay.example.iq;
  ssl_certificate     /etc/ssl/esaad/fullchain.pem;
  ssl_certificate_key /etc/ssl/esaad/privkey.pem;
  client_max_body_size 8m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
  }
}
```

## 6. Database

- Use a managed PostgreSQL with encryption at rest, automated backups and point-in-time recovery.
- Create two roles: a **migration role** (owner, runs `db:deploy`) and an **application role** with
  only `SELECT/INSERT/UPDATE/DELETE` on tables and `USAGE` on sequences. Never run the app as a
  superuser: superusers can bypass the ledger triggers.
- Do not run `npm run db:reset` or the seed against production.
- Test restores regularly; after a restore, run the admin **Ledger → integrity check** and
  **Audit log → verify chain**.

## 7. Files

Uploads are encrypted with AES-256-GCM before they touch the disk. Mount `UPLOAD_DIR` on a
persistent, backed-up volume shared by all app instances, or replace
`src/services/storage/file-storage.ts` with an S3-compatible implementation (keep the encryption).

## 8. Scheduled jobs

Run these with a scheduler (cron, Kubernetes CronJob) using the same environment:

| Job | Suggested frequency | Function |
|---|---|---|
| Notification dispatch (outbox) | every minute | `dispatchQueuedNotifications()` in `notification.service.ts` (also triggered after API mutations) |
| Purge expired rate-limit windows | hourly | `purgeExpiredRateLimits()` |
| Purge expired idempotency records | daily | `purgeExpiredIdempotencyRecords()` |
| Reconciliation | daily | Admin → Ledger → Run reconciliation (or `runReconciliation`) |

## 9. Monitoring

- Health: `GET /api/health` returns database status and provider mode.
- Logs: one JSON object per line with `requestId`; sensitive fields are redacted. Ship them to a
  central store and alert on `level: "error"`, failed webhooks (Admin → Settings → Webhooks),
  account lockouts and ledger integrity failures.
- Every response includes `x-request-id` for tracing support cases.

## 10. Release checklist

1. `npm run check` (typecheck, lint, unit + integration tests, build) passes in CI.
2. Database backup taken; `db:deploy` then `db:bootstrap` executed.
3. Smoke test: `/api/health`, sign-in with a staff account, Ledger integrity check, Audit chain verify.
4. Sandbox banner visible in sandbox environments; absent only in an approved production setup.
