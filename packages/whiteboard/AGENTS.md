# @huriro/whiteboard

Pure TypeScript headless whiteboard core shared across `apps/server`, `apps/platform`,
and `apps/mobile` ([whiteboard-plan.md](../../docs/plan/whiteboard-plan.md),
[ADR-0040](../../docs/adr/0040-in-house-whiteboard-engine.md)).

## Owns

- `src/schema/board-doc.ts` — Y.Doc root layout (`meta`, `elements`, `session`, `ghost`), element readers, `upgradeBoard`
- `src/ops/mutations.ts` — typed `applyBoardOps`, `createElement`, `updateElement`, `moveElements`, `deleteElements`, `reorderElement`, `replaceBoardContent`, `repairBoardInvariants`
- `src/geometry/` — bounds, rotation-aware hit testing, `rbush` spatial index
- `src/strokes/codec.ts` — quantized delta-encoded `Uint8Array` stroke codec and `perfect-freehand` outlines
- `src/text/extract.ts` — plain-text/heading extraction for `doc_state` + re-export of `createBoardMiniExtensions`
- `src/convert/svg.ts` — `renderBoardThumbnailSvg` (<= 256 KB) and deterministic `boardToSvg` fallback/export

## Never do

- Never import React, `pixi.js`, DOM globals (`window`, `document`), `@huriro/db`, `@huriro/test-utils`, or `apps/*`.
- Never store entity metadata, file bytes, or secrets inside the whiteboard `Y.Doc`.

## Testing

- Run `bun test packages/whiteboard` (includes unit tests + multi-replica convergence fuzz test).
