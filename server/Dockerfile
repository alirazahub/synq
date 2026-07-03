# Build from the repo root so the shared workspace is available:
#   docker build -f server/Dockerfile -t liveboard-server .
FROM node:20-alpine
WORKDIR /app

# Install first with only the manifests so Docker caches this layer.
# Note: npm nests many server deps under server/node_modules rather than
# hoisting them, so we install in place and keep the full tree — never copy
# just the root node_modules between stages.
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY web/package.json ./web/
RUN npm ci --omit=dev

# Now the source (server/node_modules from the install above is preserved —
# COPY merges into existing directories, and .dockerignore excludes any host
# node_modules).
COPY shared ./shared
COPY server ./server

ENV NODE_ENV=production
# The server writes user uploads to <cwd>/uploads; pre-create it with the
# right owner since the container runs as the unprivileged "node" user.
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
EXPOSE 8000
USER node
CMD ["./node_modules/.bin/tsx", "server/src/index.ts"]
