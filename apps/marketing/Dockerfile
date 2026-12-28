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
COPY apps/marketing ./apps/marketing

ARG VITE_SITE_URL=https://huriro.xyz
ARG VITE_PLATFORM_URL=https://app.huriro.xyz
ARG VITE_DOCS_URL=https://docs.huriro.xyz
ARG VITE_GET_URL=https://get.huriro.xyz
ARG VITE_REPO_URL=https://github.com/jeandedieuH/huriro
ARG VITE_CONTACT_EMAIL=support@prestigetech.dev
ARG VITE_PRIVACY_EMAIL=support@prestigetech.dev
ARG VITE_OPENPANEL_SCRIPT_URL=
ARG VITE_OPENPANEL_API_URL=
ARG VITE_OPENPANEL_CLIENT_ID=

ENV VITE_SITE_URL=$VITE_SITE_URL \
	VITE_PLATFORM_URL=$VITE_PLATFORM_URL \
	VITE_DOCS_URL=$VITE_DOCS_URL \
	VITE_GET_URL=$VITE_GET_URL \
	VITE_REPO_URL=$VITE_REPO_URL \
	VITE_CONTACT_EMAIL=$VITE_CONTACT_EMAIL \
	VITE_PRIVACY_EMAIL=$VITE_PRIVACY_EMAIL \
	VITE_OPENPANEL_SCRIPT_URL=$VITE_OPENPANEL_SCRIPT_URL \
	VITE_OPENPANEL_API_URL=$VITE_OPENPANEL_API_URL \
	VITE_OPENPANEL_CLIENT_ID=$VITE_OPENPANEL_CLIENT_ID

RUN bun run --cwd apps/marketing build \
	&& bun -e 'import { existsSync, readFileSync } from "node:fs"; const html = readFileSync("apps/marketing/.output/public/index.html", "utf8"); const refs = [...new Set([...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((m) => m[1]))]; if (!refs.some((r) => r.endsWith(".css"))) throw new Error("No CSS asset in index.html"); for (const r of refs) { if (!existsSync("apps/marketing/.output/public" + r)) throw new Error("Missing built asset: " + r); }'

FROM caddy:2.11.9-alpine
ENV XDG_CONFIG_HOME=/tmp/caddy-config \
	XDG_DATA_HOME=/tmp/caddy-data
COPY apps/marketing/Caddyfile /etc/caddy/Caddyfile
COPY --from=builder /app/apps/marketing/.output/public /srv
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s \
	CMD ["wget", "-qO-", "http://127.0.0.1:8080/healthz"]
