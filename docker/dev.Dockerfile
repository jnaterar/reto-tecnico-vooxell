# syntax=docker/dockerfile:1

FROM node:22.23.4-slim

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/worker/package.json ./apps/worker/package.json
COPY packages/core/package.json ./packages/core/package.json
COPY packages/ui-kit/package.json ./packages/ui-kit/package.json
COPY scripts/sql-diagnostic/package.json ./scripts/sql-diagnostic/package.json

RUN npm ci --no-audit --no-fund \
  && node -e "const fs=require('node:fs'),c=require('node:crypto');const h=c.createHash('sha256').update(fs.readFileSync('/app/package-lock.json')).digest('hex');fs.writeFileSync('/app/node_modules/.dev-lock-hash',h);"
