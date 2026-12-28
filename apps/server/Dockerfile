# One image, three roles (ADR-0018): `bun dist/index.js serve --role=…`.
# Server bundle is built with Elysia AOT (build.ts) at image build time.
# Bundles built `apps/platform` static SPA assets into the same image.
# Non-root, read-only-rootfs compatible (compose sets tmpfs /tmp).

FROM oven/bun:1.5.0-slim AS manifests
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

FROM manifests AS web-builder
# Skip root postinstall (mobile EAS asset fetcher, no-op outside EAS and excluded by .dockerignore; aligns with §19.6).
RUN bun install --frozen-lockfile --ignore-scripts
COPY packages ./packages
# dist/ is excluded from the Docker context; rebuild the token artifacts from source.
RUN bun run --cwd packages/design-tokens gen
COPY apps/platform ./apps/platform
RUN bun run --cwd apps/platform build \
	&& bun -e 'import { existsSync, readFileSync } from "node:fs"; const html = readFileSync("apps/platform/.output/public/index.html", "utf8"); const refs = [...new Set([...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((m) => m[1]))]; if (!refs.some((r) => r.endsWith(".css"))) throw new Error("No CSS asset in index.html"); for (const r of refs) { if (!existsSync("apps/platform/.output/public" + r)) throw new Error("Missing built asset: " + r); }'

FROM manifests AS server-builder
RUN bun install --frozen-lockfile --ignore-scripts
COPY packages ./packages
COPY apps/server ./apps/server
RUN bun run --cwd apps/server build

FROM manifests AS prod-deps
RUN bun install --frozen-lockfile --production --ignore-scripts

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV NODE_ENV=production \
	BUN_ENV=production \
	HURIRO_STATIC_DIR=/app/apps/platform/.output/public
COPY packages ./packages
COPY apps/server ./apps/server
COPY --from=server-builder /app/apps/server/dist ./apps/server/dist
# Bun uses isolated node_modules per workspace; copy root store + workspace links.
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/packages ./packages
COPY --from=prod-deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=web-builder /app/apps/platform/.output/public ./apps/platform/.output/public
COPY package.json ./
# pg_dump/pg_restore for `huriro backup|restore` (§19.3) — matching major.
# Pre-create the fs blob mountpoint owned by bun so the named volume is writable.
USER root
RUN apt-get update \
	&& apt-get install -y --no-install-recommends postgresql-client-18 || apt-get install -y --no-install-recommends postgresql-client \
	&& rm -rf /var/lib/apt/lists/* \
	&& mkdir -p /var/lib/huriro/files \
	&& chown -R bun:bun /var/lib/huriro
USER bun
WORKDIR /app/apps/server
EXPOSE 3001 3005
ENTRYPOINT ["bun", "dist/index.js"]
CMD ["serve", "--role=all"]
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s \
	CMD ["bun", "dist/index.js", "health"]
