# Build from the repo root so the shared workspace is available:
#   docker build -f server/Dockerfile -t liveboard-server .
FROM node:20-alpine AS deps
WORKDIR /app
# All workspace manifests must be present — npm resolves the whole tree even
# when we only need the server's dependencies at runtime.
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY web/package.json ./web/
RUN npm ci --omit=dev

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY shared ./shared
COPY server ./server
# The server writes user uploads to <cwd>/uploads; pre-create it with the
# right owner since the container runs as the unprivileged "node" user.
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
EXPOSE 8000
USER node
CMD ["./node_modules/.bin/tsx", "server/src/index.ts"]
