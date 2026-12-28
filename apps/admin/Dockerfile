FROM oven/bun:1.5.0-slim AS builder
WORKDIR /app

# The root tsconfig.json is a solution file with project references outside this
# partial build context; omit it so Vite uses each app/package tsconfig instead.
COPY .gitignore package.json bun.lock bunfig.toml ./
COPY packages/agent-tools/package.json packages/agent-tools/
COPY packages/cli/package.json packages/cli/
COPY packages/config/package.json packages/config/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/design-tokens/package.json packages/design-tokens/
COPY packages/domain/package.json packages/domain/
COPY packages/editor/package.json packages/editor/
COPY packages/env/package.json packages/env/
COPY packages/i18n/package.json packages/i18n/
COPY packages/sync-client/package.json packages/sync-client/
COPY packages/test-utils/package.json packages/test-utils/
COPY packages/ui/package.json packages/ui/
COPY packages/whiteboard/package.json packages/whiteboard/
COPY apps/admin/package.json apps/admin/
COPY apps/desktop/package.json apps/desktop/
COPY apps/docs/package.json apps/docs/
COPY apps/marketing/package.json apps/marketing/
COPY apps/mobile/package.json apps/mobile/
COPY apps/platform/package.json apps/platform/
COPY apps/server/package.json apps/server/

# Skip root postinstall (mobile EAS asset fetcher, no-op outside EAS and excluded by .dockerignore; aligns with §19.6).
RUN bun install --frozen-lockfile --ignore-scripts

COPY packages ./packages
# dist/ is excluded from the Docker context; rebuild the token artifacts from source.
RUN bun run --cwd packages/design-tokens gen
COPY apps/admin ./apps/admin

ARG VITE_API_URL=
ARG VITE_ADMIN_ENV_LABEL="HURIRO CLOUD ADMIN"

ENV VITE_API_URL=$VITE_API_URL \
	VITE_ADMIN_ENV_LABEL=$VITE_ADMIN_ENV_LABEL

RUN bun run --cwd apps/admin build

FROM caddy:2.11.9-alpine
ENV XDG_CONFIG_HOME=/tmp/caddy-config \
	XDG_DATA_HOME=/tmp/caddy-data \
	HURIRO_API_UPSTREAM=http://huriro:3001
COPY apps/admin/Caddyfile /etc/caddy/Caddyfile
COPY --from=builder /app/apps/admin/dist /srv
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s \
	CMD ["wget", "-qO-", "http://127.0.0.1:8080/healthz"]
