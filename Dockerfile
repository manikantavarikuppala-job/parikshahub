# One image for every service, worker and simulator; each container picks its entry point.
FROM node:24-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json ./
COPY prisma ./prisma
# Generate each service's Prisma client (no database needed for this step).
RUN for cfg in prisma/*.config.ts; do npx prisma generate --config "$cfg"; done

COPY src ./src
COPY tests ./tests

ENV NODE_ENV=development
# TypeScript runs through tsx's loader in a single node process (signals reach the app directly).
CMD ["node", "--import", "tsx", "src/gateway/main.ts"]
