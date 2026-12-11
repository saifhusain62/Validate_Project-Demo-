FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @validate/api... build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=base /repo /app
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/main.js"]
