# syntax=docker/dockerfile:1.7
# ESAAD PAY — multi-stage production image (Next.js standalone output, non-root runtime).

ARG NODE_IMAGE=node:22-bookworm-slim

# ── 1. Dependencies ──────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY prisma ./prisma
# Optional: behind a TLS-inspecting corporate proxy, pass its CA as a build secret
#   docker build --secret id=extra_ca,src=./corp-ca.pem --build-arg HTTPS_PROXY=... .
# The certificate is only mounted for this step and never stored in an image layer.
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci --no-audit --no-fund

# ── 2. Build ─────────────────────────────────────────────────────────────────
# Also used by the one-off "migrate" job (it has the Prisma CLI and tsx).
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# No secrets are needed at build time: configuration is validated lazily at runtime.
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npx prisma generate && npx next build

# ── 3. Runtime ───────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    UPLOAD_DIR=/app/storage/uploads
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 esaad && useradd --system --uid 1001 --gid esaad --home /app esaad \
  && mkdir -p /app/storage/uploads && chown -R esaad:esaad /app/storage && chmod 700 /app/storage
COPY --from=build --chown=esaad:esaad /app/.next/standalone ./
COPY --from=build --chown=esaad:esaad /app/.next/static ./.next/static
COPY --from=build --chown=esaad:esaad /app/public ./public
USER esaad
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]
