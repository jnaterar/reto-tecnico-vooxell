# syntax=docker/dockerfile:1

FROM node:22.23.4-slim AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/worker/package.json ./apps/worker/package.json
COPY packages/core/package.json ./packages/core/package.json
COPY packages/ui-kit/package.json ./packages/ui-kit/package.json
COPY scripts/sql-diagnostic/package.json ./scripts/sql-diagnostic/package.json

RUN npm ci

COPY packages/core ./packages/core
COPY apps/worker ./apps/worker

RUN npm --workspace=@promotion-console/core run build \
  && npm --workspace=@promotion-console/worker run build

FROM node:22.23.4-slim AS prod-deps

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/worker/package.json ./apps/worker/package.json
COPY packages/core/package.json ./packages/core/package.json
COPY packages/ui-kit/package.json ./packages/ui-kit/package.json
COPY scripts/sql-diagnostic/package.json ./scripts/sql-diagnostic/package.json

RUN npm ci --omit=dev --workspace=@promotion-console/worker --workspace=@promotion-console/core

FROM node:22.23.4-slim AS runner

WORKDIR /app

ENV NODE_ENV=production

COPY --from=prod-deps --chown=node:node /app/package.json ./package.json
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/packages/core/package.json ./packages/core/package.json
COPY --from=prod-deps --chown=node:node /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=builder --chown=node:node /app/packages/core/dist ./packages/core/dist
COPY --from=builder --chown=node:node /app/apps/worker/dist ./apps/worker/dist

USER node

CMD ["node", "apps/worker/dist/main.js"]
