FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY packages ./packages
COPY apps/api/package.json ./apps/api/package.json
RUN pnpm install --frozen-lockfile || pnpm install

FROM base AS build
COPY --from=deps /app /app
COPY apps/api ./apps/api
COPY packages ./packages
WORKDIR /app
RUN pnpm --filter @core/contracts build
RUN pnpm --filter @core/api prisma:generate
RUN pnpm --filter @core/api build

FROM node:20-alpine AS runner
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
EXPOSE 3000
CMD ["sh", "-c", "pnpm --filter @core/api prisma:migrate:deploy && pnpm --filter @core/api prisma:bootstrap && if [ \"${AUTO_SEED_ON_BOOT:-false}\" = \"true\" ] && [ \"${SEED_ENABLED:-false}\" = \"true\" ]; then pnpm --filter @core/api prisma:seed; fi && node apps/api/dist/src/main.js"]
