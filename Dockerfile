# Sokra in one container: the Node server serves the API and the built web app on port 8787.
# All data (database, documents, keys, the local embedding model) lives in the /data volume.
#
#   docker run -d --name sokra -p 127.0.0.1:8787:8787 -v sokra-data:/data <namespace>/sokra
#
# Sokra has no login yet, so publish the port to 127.0.0.1 only (see docs/deployment.md).
#
# The runtime image is distroless: Node.js and the system libraries it needs, no shell, no package
# managers, running as an unprivileged user (uid 1000). Dependencies are installed in a build stage of the
# same Debian release and Node.js major version, so the native modules match.

ARG NODE_IMAGE=node:22-trixie-slim
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian13:nonroot

FROM ${NODE_IMAGE} AS base
ENV CI=true CHECKPOINT_DISABLE=1
RUN npm install --global pnpm@10.28.0 && npm cache clean --force
WORKDIR /app

# The web app, built with all dependencies.
FROM base AS web
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @sokra/web build

# Only the server's production dependencies (the server runs from source via tsx).
FROM base AS server
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile --prod --filter "@sokra/server..." && mkdir -p /data

FROM ${RUNTIME_IMAGE}
WORKDIR /app
COPY --from=server /app /app
COPY --from=web /app/apps/web/dist /app/apps/web/dist
# uid 1000 as in the node images before 0.1.1, so existing /data volumes stay writable.
COPY --from=server --chown=1000:1000 /data /data

ENV NODE_ENV=production \
  CHECKPOINT_DISABLE=1 \
  SOKRA_DATA_DIR=/data \
  SOKRA_HOST=0.0.0.0 \
  SOKRA_PORT=8787 \
  SOKRA_WEB_DIR=/app/apps/web/dist \
  SOKRA_INSTALL=docker
USER 1000:1000
VOLUME /data
EXPOSE 8787
WORKDIR /app/apps/server
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:8787/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# The base image's entrypoint is Node.js: migrations, then the server, in one process.
CMD ["--import", "tsx", "scripts/serve.ts"]
