# Stage 1: Build the frontend bundle
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY shared ./shared
COPY src ./src

ARG APP_VERSION=""
ENV APP_VERSION=${APP_VERSION}

RUN npm run build

# Stage 2: Minimal production runtime (HTTP static + WebSocket multiplayer server)
FROM node:22-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8764
ENV DAILY_DATA_FILE=/app/data/daily-leaderboard.json
ENV STATS_DATA_FILE=/app/data/usage-stats.json

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY shared ./shared
COPY server ./server
RUN mkdir -p /app/data && chown -R node:node /app/data

EXPOSE 8764

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1 || exit 1

USER node

CMD ["node", "server/index.mjs"]
