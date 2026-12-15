# Sokra in one container: the Node server serves the API and the built web app on port 8787.
# All data (database, documents, keys, the local embedding model) lives in the /data volume.
#
#   docker run -d --name sokra -p 127.0.0.1:8787:8787 -v sokra-data:/data <namespace>/sokra
#
# Sokra has no login yet, so publish the port to 127.0.0.1 only (see docs/deployment.md).

ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS base
ENV CI=true CHECKPOINT_DISABLE=1
RUN npm install --global pnpm@10.28.0 && npm cache clean --force
WORKDIR /app

# Build the web app with all dependencies.
FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @sokra/web build

# Runtime: only the server's production dependencies (the server runs from source via tsx).
FROM base AS runtime
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile --prod --filter "@sokra/server..." \
  && pnpm store prune \
  && rm -rf /root/.cache /tmp/* \
  && mkdir -p /data \
  && chown -R node:node /data apps/server/src/generated
COPY --from=build /app/apps/web/dist apps/web/dist

ENV NODE_ENV=production \
  SOKRA_DATA_DIR=/data \
  SOKRA_HOST=0.0.0.0 \
  SOKRA_PORT=8787 \
  SOKRA_WEB_DIR=/app/apps/web/dist \
  SOKRA_INSTALL=docker
VOLUME /data
EXPOSE 8787
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
WORKDIR /app/apps/server
ENV PATH=/app/apps/server/node_modules/.bin:$PATH
# Apply pending migrations, then start (the same as `pnpm start`, without pnpm at runtime).
CMD ["sh", "-c", "tsx scripts/db.ts deploy && exec tsx src/index.ts"]
