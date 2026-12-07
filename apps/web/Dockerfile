# syntax=docker/dockerfile:1

FROM node:22.23.4-slim AS builder

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/worker/package.json ./apps/worker/package.json
COPY packages/core/package.json ./packages/core/package.json
COPY packages/ui-kit/package.json ./packages/ui-kit/package.json
COPY scripts/sql-diagnostic/package.json ./scripts/sql-diagnostic/package.json

RUN npm ci

COPY packages/core ./packages/core
COPY packages/ui-kit ./packages/ui-kit
COPY apps/web ./apps/web

# Compila paquetes compartidos antes de Next.js standalone (sin DB viva ni secretos).
RUN npm run build:packages \
  && npm --workspace=@promotion-console/web run build \
  && mkdir -p /app/apps/web/public

FROM node:22.23.4-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=builder --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public

USER node

EXPOSE 3000

CMD ["node", "apps/web/server.js"]
