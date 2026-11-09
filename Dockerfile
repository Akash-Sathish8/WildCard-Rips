# The API (apps/api) with its workspace packages. Runs TypeScript directly with tsx,
# the same way `pnpm --filter @rip/api start` does locally.
FROM node:22-slim
RUN corepack enable
WORKDIR /app

# Dependencies first, so code changes don't reinstall them.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/categories/fragrances/package.json packages/categories/fragrances/
COPY packages/categories/_template/package.json packages/categories/_template/
RUN pnpm install --frozen-lockfile

COPY . .

ENV NODE_ENV=production
# Apply any new migrations, then serve. The host provides PORT.
CMD ["sh", "-c", "pnpm db:migrate && pnpm --filter @rip/api start"]
