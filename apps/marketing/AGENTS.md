# @huriro/marketing

huriro.app — the public marketing site. TanStack Start 1.x FULLY PRERENDERED
to static HTML (Vite+ toolchain, same as apps/platform), Tailwind v4,
`@huriro/ui` primitives, `@huriro/i18n` marketing catalog. Deployed to
Cloudflare Pages; `www` → apex redirect is a Cloudflare Redirect Rule in the
dashboard, not in this repo.

## Commands

| `bun run dev` | `vp dev` — dev server on port **3100** |
| `bun run build` | prerender → static output in **`.output/public`** (what CF Pages serves) + postbuild copies `/404` → `404.html` and fills CSP script hashes in `_headers` |
| `bun run test` | `vp test` — vitest + jsdom + axe (`expectNoViolations`) |
| `bun run gen` / `gen:check` | `.env.example` from `@huriro/env/marketing` |

## Rules

- **CTA URLs only via `src/lib/site-urls.ts`** — never hand-write platform/docs
  links; every CTA carries `utm_source=huriro.app&utm_medium=<section>`.
- **Strings only via `mt()`** from `@huriro/i18n/marketing` — add ids to
  `packages/i18n/locales/marketing/en.ts` and run `bun run gen` there.
  Exceptions: product/brand proper nouns and literal shell commands
  (`content/site.ts`).
- Styling is semantic tokens only + the marketing layer (`text-display-*`,
  `border-hairline`, `text-brand-ink`, `text-agent-ink`, `bg-canvas`,
  `shadow-float`, `ease-showcase`) — never raw palette utilities or hex.
  Biome can't parse Tailwind at-rules — `src/styles/` is lint-excluded.
- UI primitives come from `@huriro/ui/<primitive>` — never copy them locally,
  never import apps/platform.
- CSP script hashes are build-generated: `scripts/postbuild-static.ts`
  replaces the `__INLINE_SCRIPT_HASHES__` placeholder in `public/_headers`
  with the sha256 union of every executable inline script found in the
  prerendered html, and writes the filled file to `.output/public/_headers`.
  Never hand-edit hashes; the build fails if the placeholder is missing.
- No cookies, no third-party runtime requests (fonts are self-hosted, analytics
  is self-hosted OpenPanel and a no-op unless all three env vars are set).
- Every interactive component keeps working without JS motion: content never
  depends on effects; respect `prefers-reduced-motion` (§4.7).
- Marketing may import `@huriro/{design-tokens,env,i18n,ui}` only — the
  dependency-cruiser `marketing-allowed-deps` rule blocks db/sync-client/
  editor/test-utils/domain/contracts/agent-tools/cli and apps/server.

## Layout

- `src/routes` — file routes; `routeTree.gen.ts` is generated + committed.
- `src/components/{layout,brand,effects,shared,command-palette}` — chrome, the
  tile mark, decorative effects, section primitives, the lazy ⌘K palette.
- `src/components/sections/{landing,features,pricing}` — page sections (P2+).
- `src/content` — typed content modules (links, install command, repo stats).
- `src/lib` — env, site-urls, seo, analytics, motion presets, theme script.
- `scripts/fetch-repo-stats.ts` — prebuild; network failure never fails builds.

## Open decisions pending with the founder

- **Marketing JS budget**: initial landing JS is ~199 KB gz vs the 90 KB
  budget in `scripts/check-bundles.ts` — structurally impossible for a
  fully-hydrated React 19 SPA (react-dom alone is ~65 KB gz). Either relax
  the budget or commit to an islands/no-hydration architecture. Until
  decided, `check:bundles` is red on the marketing line only.
- **`VITE_CONTACT_EMAIL`**: defaults to `support@huriro.app` — the mailbox
  must exist (or the default change) before launch; pricing FAQ and support
  rows mailto it.
- **Billing backend must exist before launch**: the annual $100/workspace
  plan and the 14-day free trial are marketed on /pricing — the matching
  Polar (USD) and IremboPay (RWF) products + trial logic must be live, and
  MTN MoMo / Airtel Money checkout must actually work.
- **Platform sign-up attribution**: marketing CTAs link to
  `https://platform.huriro.app/sign-up?plan=cloud&utm_source=huriro.app&utm_medium=…`
  — the platform must read `?plan=cloud` on /sign-up (and ideally keep the
  utm attribution) or the CTAs lose meaning.
