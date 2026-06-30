# Build from the repo root so the shared workspace is available:
#   docker build -f server/Dockerfile -t liveboard-server .
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
RUN npm install --omit=dev --workspace liveboard-server --workspace @liveboard/shared

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY shared ./shared
COPY server ./server
EXPOSE 4000
USER node
CMD ["./node_modules/.bin/tsx", "server/src/index.ts"]
