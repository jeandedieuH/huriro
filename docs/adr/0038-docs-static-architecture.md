# ADR-0038: Static documentation site architecture

## Status

Accepted

## Context

`docs.huriro.app` is public documentation for users, operators, and developers. It must deploy to Cloudflare Pages without a server runtime while still providing navigation, browser search, generated error/CLI reference material, and interactive OpenAPI browsing.

## Decision

Use Fumadocs on TanStack Start in `apps/docs`, prerendered to static HTML. Documentation sources live in `apps/docs/content`; machine-owned reference pages are regenerated from repository contracts and API artifacts before dev/build.

The docs route loader is deliberately isomorphic and does not call TanStack server functions at runtime. MDX pages are lazy content chunks. OpenAPI pages are generated per intentionally curated API surface rather than one page per first path segment; split OpenAPI JSON documents are also lazy chunks, so static client-side navigation works on Cloudflare Pages. The live request playground is disabled for v1.

MCP tool reference pages are generated from `@huriro/agent-tools`, the same public registry consumed by the MCP server and CLI. This package is a documentation generation input, not a runtime server dependency. Public-site configuration is limited to URLs in `@huriro/env/docs`; no secrets can exist in the docs tier.

Fumadocs is the docs shell, not a second shared component system. Huriro-authored custom primitives continue to use `@huriro/ui` and semantic design tokens.

## Consequences

- Public URLs are root-level (`/self-host`, `/api`, `/cli`, `/errors/...`) rather than `/docs/...`.
- Static search uses a prerendered index at `/search-index`.
- Generated content is not hand-edited; generation drift is a build/verification concern.
- Static-output checks are part of postbuild, unit tests cover deterministic helpers, Playwright/axe checks cover the prerendered artifact, and docs bundle budgets are enforced by `scripts/check-bundles.ts`.
- The OpenAPI playground and any server proxy/OAuth helper are out of scope until a runtime-backed deployment decision is made.
