# The API (apps/api) with its workspace packages. Runs TypeScript directly with tsx.
# Built for Cloudflare Containers (apps/api/deploy) and runs anywhere Docker does.
FROM node:22.24.0-slim
RUN corepack enable
WORKDIR /app

# Dependencies first, so code changes don't reinstall them. Only the API and what it uses
# (plus the root, which has tsx) are installed, without development tools.
COPY .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/fairness/package.json packages/fairness/
# Every category package (apps/api/test/dockerfile.test.ts fails if one is missing).
COPY packages/categories/_template/package.json packages/categories/_template/
COPY packages/categories/bags/package.json packages/categories/bags/
COPY packages/categories/fragrances/package.json packages/categories/fragrances/
COPY packages/categories/gaming/package.json packages/categories/gaming/
COPY packages/categories/gold/package.json packages/categories/gold/
COPY packages/categories/makeup/package.json packages/categories/makeup/
COPY packages/categories/retail/package.json packages/categories/retail/
RUN pnpm install --frozen-lockfile --prod --filter rip-platform --filter "@rip/api..."

COPY . .

ARG RELEASE_SHA
ENV RELEASE_SHA=$RELEASE_SHA
ENV NODE_ENV=production
# libuv's pool runs argon2 (every email sign-in) and DNS lookups (every Whop/Resend/Apple call).
# The default 4 queues sign-ins behind each other in a burst; the container has 2 vCPUs.
ENV UV_THREADPOOL_SIZE=8
EXPOSE 4000
# node as PID 1 (no sh/pnpm wrapper) so SIGTERM reaches the server's graceful shutdown.
# The API migrates Postgres (DATABASE_URL) before it listens.
CMD ["node", "--import", "tsx", "apps/api/src/main.ts"]
