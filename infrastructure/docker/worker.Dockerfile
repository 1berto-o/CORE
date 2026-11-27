FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY packages ./packages
COPY apps/worker/package.json ./apps/worker/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN pnpm install --frozen-lockfile || pnpm install

FROM base AS build
COPY --from=deps /app /app
COPY apps/worker ./apps/worker
COPY apps/api/prisma ./apps/api/prisma
COPY packages ./packages
WORKDIR /app
RUN pnpm --filter @core/contracts build
RUN pnpm --filter @core/api prisma:generate
RUN pnpm --filter @core/worker build

FROM node:20-alpine AS runner
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
CMD ["node", "apps/worker/dist/main.js"]
