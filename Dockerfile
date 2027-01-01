# syntax=docker/dockerfile:1

# Pinned by digest so the same commit always starts from the same base image.
ARG NODE_IMAGE=node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

FROM ${NODE_IMAGE} AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true
WORKDIR /app
# The pnpm version and its checksum come from "packageManager" in package.json.
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY web ./web
RUN pnpm run build

FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod \
    # Install-time bookkeeping with timestamps in it. Nothing reads it at runtime.
    && rm -f node_modules/.modules.yaml node_modules/.pnpm-workspace-state*.json

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY migrations ./migrations
COPY --from=build /app/dist ./dist
COPY --from=build /app/web/dist ./web/dist
ARG GIT_COMMIT=unknown
ENV GIT_COMMIT=${GIT_COMMIT}
USER node
EXPOSE 8080
# Migrations are a separate step: `node dist/migrate.js`.
CMD ["node", "dist/main.js"]
