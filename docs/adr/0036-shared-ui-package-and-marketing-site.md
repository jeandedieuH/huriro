# ADR-0036: Shared `@huriro/ui` Package and the Marketing Site Architecture

- **Status:** Accepted
- **Date:** 2026-11-29
- **Plan refs:** marketing-pages-design-plan §3, §8 (P0 foundations), §6.3 (TanStack Start), Q6/Q7/Q8/Q14 answers

## Context

The marketing site (`huriro.xyz`) needs the same shadcn-contract primitives as
the product (button, dialog, tabs, command palette…). Apps may not import other
apps, so `apps/marketing` could not reuse `apps/platform/src/components/ui`, and
the docs site will need them next. Copying the primitives per app would fork the
component contract immediately. The marketing site also needed decisions on
framework, hosting, tokens, analytics, and i18n layout.

## Decision

1. **`packages/ui` (`@huriro/ui`) owns the shared primitives.**
   - Radix-based, matching `apps/platform`'s existing component contract — owned
     code, not a ui-kit dependency. One primitive per file, consumed through
     subpath exports (`@huriro/ui/button`) so apps tree-shake per import.
   - Primitives style with semantic tokens only and take user-facing labels as
     props (e.g. dialog `closeLabel`) — they never import an app i18n catalog.
   - Consumers add a Tailwind `@source` pointing at `packages/ui/src` so the
     utilities are scanned into each app's own CSS bundle.
   - `apps/platform` is NOT migrated in one sweep; it migrates incrementally
     primitive by primitive. `apps/marketing` consumes `@huriro/ui` from day one.
2. **The marketing site is TanStack Start, fully prerendered to static HTML, on
   Cloudflare Pages.** Same Vite+ toolchain and router as the platform — one
   framework in the repo. Output is plain static files served with CDN header
   and redirect rules (`public/_headers`, `public/_redirects`); there is no
   server to run and nothing authenticated ever reaches it (§22 public tier).
3. **Marketing design tokens live in `packages/design-tokens`** as an additive
   layer (`tokens/marketing.json` → `dist/marketing/theme.css`): display scale,
   hairline, brand glow, agent accent, showcase easing. They only ADD tokens and
   never override core semantic tokens; the docs site can consume them later.
4. **Analytics is self-hosted OpenPanel, cookieless, loaded on idle** from our
   own infra — no third-party requests, no cookie banner. Any missing env var
   disables it entirely. We never identify users.
5. **A separate marketing i18n catalog** in `packages/i18n`
   (`locales/marketing/`, own Lingui instance, `mt()`), hand-maintained typed
   like the app catalog — marketing copy never ships in the product bundle and
   vice versa.

## Consequences

- One component contract across platform, marketing, and (later) docs; fixes
  propagate once. Platform migration is gradual, so duplication exists
  temporarily and is tracked until the migration completes.
- The marketing site's initial JS budget (≤ 90 KB gzip landing) is CI-enforced
  in `scripts/check-bundles.ts`; static output means the apex domain is
  CDN-cacheable long-term.
- OpenPanel going down or being unconfigured can never break the site —
  analytics is inert by default (env-absent) and loads off the critical path.
- New locales (fr, rw) only require new marketing catalogs; the app catalog is
  untouched by marketing copy churn.
