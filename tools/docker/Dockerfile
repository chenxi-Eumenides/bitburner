# syntax=docker/dockerfile:1

ARG NODE_VERSION=24

# ---------------------------------------------------------------- build stage
# Builds the single-folder release package (dist/release/bitburner-server) with the
# repository's own build script. Requires network access for npm ci.
FROM node:${NODE_VERSION}-bookworm AS build

ARG NODE_VERSION
WORKDIR /app

# Install dependencies first so package.json/package-lock.json changes are the
# only thing that invalidates the npm layer.
COPY source/package.json source/package-lock.json ./source/
RUN cd source && npm ci --no-audit --no-fund

# Copy the rest of the repository inputs needed by tools/build-release.sh.
# source/node_modules, dist, .git etc. are excluded by
# Dockerfile.dockerignore.
COPY source/ ./source/
COPY tools/ ./tools/
COPY docs/ ./docs/

# Generates /app/dist/release/bitburner-server (server/, engine/, web/, node_modules/
# with ws + @swc/wasm-web, bitburner.sh/.cmd/.mjs, README.md, docs/).
RUN bash tools/build-release.sh

# -------------------------------------------------------------- runtime stage
FROM node:${NODE_VERSION}-bookworm-slim AS runtime

ARG NODE_VERSION
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8000

WORKDIR /app

# Only the self-contained release package is copied; no source/ or build deps.
COPY --from=build /app/dist/release/bitburner-server/ ./

# Runtime state (saves, snapshots, workspace, logs, generated config).
RUN mkdir -p /app/runtime

VOLUME ["/app/runtime"]
EXPOSE 8000

# Uses Node's built-in fetch, so no curl/wget is required in the slim image.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const p=process.env.PORT||8000;fetch('http://127.0.0.1:'+p+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

# Run the gateway directly as PID 1 (do not use bitburner.sh start in a container).
CMD ["node", "server/index.mjs"]
