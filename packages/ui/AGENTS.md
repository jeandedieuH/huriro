# @huriro/ui

Shared shadcn-contract UI primitives (ADR-0036) — OWNED code, not a ui-kit
dependency. Radix-based, matching the platform's component contract so
apps/platform can migrate to it incrementally.

## Rules

- One primitive per file, exported via subpath exports (`@huriro/ui/button`) —
  consumers tree-shake per import. Never a barrel `index.ts` that re-exports all.
- Styling is semantic tokens only (`bg-primary`, `text-muted-foreground`) —
  never raw palette utilities or hex. Consumers must add a Tailwind `@source`
  pointing at this package's `src/` so utilities get scanned into their CSS.
- Props are semantic: `tone="danger"`, `size="sm"` — never `color="red"`.
- No app catalogs: primitives take user-facing labels as props (e.g. dialog
  `closeLabel`) — the consuming app passes its own localized strings.
- `cn` comes from the `cn` package via `@huriro/ui/cn` — do not reimplement.

## Commands

| `bun run lint` | biome |
| `bun run typecheck` | tsc |
| `bun run test` | vitest + jsdom (`vp test`) with axe smoke checks |
