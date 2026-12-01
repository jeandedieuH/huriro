# @huriro/docs

docs.huriro.app — public user/operator/developer documentation. Fumadocs on TanStack Start, fully prerendered static output in `.output/public` for Cloudflare Pages.

## Commands

- `bun run dev` — generate references, then dev server on port **3200**
- `bun run build` — regenerate references, prerender static output, then postbuild CSP/404 handling
- `bun run typecheck` / `bun run test`
- `bun run gen` / `bun run gen:check` — `.env.example` from `@huriro/env/docs`

## Rules

- Curated documentation lives in `content/`; generated OpenAPI, error, CLI, and MCP tool-reference files are machine-owned — edit their source or generator instead.
- Public URLs are root-level. Do not introduce a `/docs` prefix.
- Keep runtime fully static: route loaders must remain isomorphic and must not depend on server functions after prerendering.
- Fumadocs is the documentation shell. Use `@huriro/ui` only for Huriro-authored custom primitives, not as a replacement for Fumadocs layout/navigation.
- Use semantic design tokens and self-hosted fonts. No analytics or third-party runtime requests.
- The OpenAPI request playground is intentionally disabled in v1.
