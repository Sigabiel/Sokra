# Sokra in one container: the Node server serves the API and the built web app on port 8787.
# All data (database, documents, keys, the local embedding model) lives in the /data volume.
#
#   docker run -d --name sokra -p 127.0.0.1:8787:8787 -v sokra-data:/data <namespace>/sokra
#
# Sokra has no login yet, so publish the port to 127.0.0.1 only (see docs/deployment.md).
#
# The runtime image holds as little as possible, since every package in it is something to patch:
# - distroless base: Node.js and the system libraries it needs, no shell, no package managers;
# - the server bundled into one file (scripts/bundle.ts): no TypeScript tooling, no Prisma CLI
#   (migrations are applied by Sokra itself);
# - only the packages that must stay on disk (native modules, pdf.js), pruned to this platform.
# Build stages use the same Debian release and Node.js major version, so the native modules match.

ARG NODE_IMAGE=node:22-trixie-slim
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian13:nonroot

FROM ${NODE_IMAGE} AS build
ENV CI=true CHECKPOINT_DISABLE=1
RUN npm install --global pnpm@10.28.0 && npm cache clean --force
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile \
  && pnpm --filter @sokra/web build \
  && pnpm --filter @sokra/server bundle

# The bundle's external packages, in the versions the bundle was built against.
FROM ${NODE_IMAGE} AS runtime-packages
WORKDIR /runtime
COPY --from=build /app/apps/server/dist/runtime-packages.json package.json
COPY apps/server/scripts/prune-runtime.mjs /tmp/prune-runtime.mjs
RUN npm install --omit=dev --no-audit --no-fund --no-package-lock \
  && node /tmp/prune-runtime.mjs /runtime \
  && mkdir -p /data

FROM ${RUNTIME_IMAGE}
WORKDIR /app
COPY --from=runtime-packages /runtime/node_modules node_modules
COPY --from=build /app/apps/server/dist/serve.mjs dist/serve.mjs
COPY --from=build /app/apps/server/prisma/migrations prisma/migrations
COPY --from=build /app/apps/web/dist web
COPY LICENSE LICENSE
# uid 1000 as in the images up to 0.1.0, so existing /data volumes stay writable.
COPY --from=runtime-packages --chown=1000:1000 /data /data

ENV NODE_ENV=production \
  SOKRA_DATA_DIR=/data \
  SOKRA_HOST=0.0.0.0 \
  SOKRA_PORT=8787 \
  SOKRA_WEB_DIR=/app/web \
  SOKRA_INSTALL=docker
USER 1000:1000
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["/nodejs/bin/node", "-e", "fetch(`http://127.0.0.1:${process.env.SOKRA_PORT}/api/health`).then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# The base image's entrypoint is Node.js: migrations, then the server, in one process.
CMD ["dist/serve.mjs"]
