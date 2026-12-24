# ADR-0040: In-House Whiteboard Engine, PixiJS v8 Renderer & `doc_page` Room Reuse

- **Status:** Accepted
- **Date:** 2026-12-07
- **Plan refs:** [whiteboard-plan.md](../plan/whiteboard-plan.md), [28-whiteboards.md](../plan/28-whiteboards.md), [ADR-0015](./0015-agpl-license-and-oss-boundary.md)

## Context

Huriro needs real-time collaborative whiteboards integrated directly with Docs, Tasks, Chat, Meetings, Search, AI, and MCP. Evaluating off-the-shelf canvas libraries surfaced two blockers:

1. **tldraw:** Requires a commercial license key (watermark/key enforcement violates ADR-0015's AGPL-3.0 self-hostable OSS guarantee).
2. **Excalidraw:** Couples our storage and feature model to Excalidraw's element schema, lacks native live entity cards (`{entityType, entityId}` resolved per viewer), and relies on Canvas2D rather than WebGL batching at 20k+ elements.

## Decision

1. **In-house headless core (`packages/whiteboard`, AGPL-3.0):**
   - Pure TypeScript core shared across server (`apps/server`), web (`apps/platform`), and mobile (`apps/mobile`).
   - Owns Y.Doc layout (`meta`, `elements: Y.Map<id, Y.Map>`, `session`, `ghost`), typed mutation ops (`applyBoardOps`), `rbush` spatial index, delta-encoded `Uint8Array` stroke codec + `perfect-freehand` outlines, fractional `z` ordering via `@huriro/domain`, `extractBoardText`, `renderBoardThumbnailSvg`, and deterministic `boardToSvg`.
   - Zero dependency on React, PixiJS, DOM globals, or `@huriro/db`.
2. **Lazy-loaded PixiJS v8 WebGL2 renderer (`apps/platform`):**
   - `pixi.js` (MIT) is imported strictly inside `apps/platform/src/features/whiteboard/renderer/pixi/`, behind `React.lazy`, keeping the initial web shell `<= 200 KB` gzip.
   - Automatic `webglcontextlost`/`webglcontextrestored` recovery, with a read-only `SvgFallback` when WebGL2 is unavailable or context recovery fails repeatedly.
   - Only one TipTap mini editor (`createBoardMiniExtensions` from `@huriro/editor`) is mounted as a DOM overlay when editing an element's `Y.XmlFragment`; all other text is rasterized on canvas.
3. **Reuse `doc_pages` and the `doc_page` Hocuspocus room kind:**
   - Boards are `doc_pages` with `page_kind = 'whiteboard'`, inheriting teamspaces, ACLs, favorites, templates, locks, trash, search, versions, and publish-to-web.
   - Collab runtime branches on `page_kind` only for limits (10 MB warn / 40 MB max / 50k elements), `extractBoardText`, `renderBoardThumbnailSvg` on `doc_versions.preview_svg`, and `replaceBoardContent` restore.
4. **Revisit triggers:**
   - Revisit MSDF/bitmap-font text rendering only if 20k-sticky benchmarks show canvas text rasterization exceeds frame-time budgets.
   - Revisit a custom WebGL2/WebGPU backend only if PixiJS v8 presents unavoidable bottlenecks or regressions.

## Consequences

- **Positive:** Complete ownership of the CRDT data model, per-viewer entity-card security, server-side SVG/text extraction without a headless browser, and clean mobile reuse of the shared core via the native Skia renderer (superseding the original Expo DOM plan — see [ADR-0047](./0047-native-mobile-docs-and-whiteboard-renderers.md)).
- **Negative:** We own interaction tooling, connector routing, and importers in-house, mitigated by gated stage delivery (`W1 → W5`) and convergence fuzz tests in CI.
