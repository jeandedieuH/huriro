# 28. Whiteboards

> Canonical condensed specification from [whiteboard-plan.md](./whiteboard-plan.md) and [ADR-0040](../adr/0040-in-house-whiteboard-engine.md).

## 28.1 Core Architecture

- **Product placement:** Whiteboards are `doc_pages` with `page_kind = 'whiteboard'`, living inside Docs alongside pages and inheriting teamspaces, ACLs, favorites, templates, locks, trash, search, versions, and publish-to-web.
- **Headless core (`packages/whiteboard`):** Pure TypeScript package owning the Y.Doc schema (`meta`, `elements`, `session`, `ghost`), typed mutation API (`applyBoardOps`), `rbush` spatial index, delta-encoded `Uint8Array` stroke codec + `perfect-freehand` outlines, fractional `z` index ordering (`@huriro/domain`), `extractBoardText`, `renderBoardThumbnailSvg`, and `boardToSvg`.
- **Renderer (`apps/platform/src/features/whiteboard/renderer/`):** Lazy-loaded PixiJS v8 WebGL2 renderer behind a `BoardRenderer` interface, with `webglcontextlost` recovery and a read-only `SvgFallback` when WebGL2 is unavailable.
- **Text editing:** Each text-bearing element owns a `Y.XmlFragment`; at most one TipTap mini editor (`createBoardMiniExtensions` in `@huriro/editor`) is mounted as a DOM overlay at a time.

## 28.2 Collaboration, Limits & Persistence

- **Room reuse:** Runs on the existing `doc_page` Hocuspocus room kind with single-use HKDF tickets, fenced room leases, and live `readOnly` switching.
- **Limits:** 10 MB warn, 40 MB hard Y.Doc size limit (`BOARD_SIZE_MAX_BYTES`), 50,000 element limit (`BOARD_MAX_ELEMENTS`), 256 KB cap on `doc_versions.preview_svg`.
- **Security:** Entity cards store only `{ entityType, entityId }` in the Y.Doc and resolve metadata per viewer.
- **Rollout flags:** Typed feature flags `whiteboards`, `whiteboards_meetings`, `whiteboards_ai`, `whiteboards_import` (off by default); when `whiteboards` is off, existing boards open read-only.

## 28.3 Stages (W1–W5)

- **W1 — Core:** `@huriro/whiteboard` schema/ops/geometry/rbush/strokes/text/SVG/fuzz tests, migration `0035`, `doc_page` collab branches, `POST /api/v1/docs/whiteboards`, lazy PixiJS renderer + W1 tools + SVG fallback + offline + undo/redo, ADR-0040 & docs.
- **W2 — Pro tooling:** Connectors, frames + frame lock, images, snapping/guides, grouping, z-order, minimap, highlighter, laser, follow mode, templates, board comments (`0036`), reactions, PNG/SVG export, a11y outline & keyboard map.
- **W3 — Integrations:** Docs `whiteboardEmbed`, live entity cards, sticky → task, `type:board` search + deep links, chat channel board tab (`0036`), peek cards, notifications.
- **W4 — Live sessions:** Meeting/huddle board panel, `meeting` entity links, guest read tickets (`0038`), server-side voting (`0037`), timer, bring-everyone-to-me.
- **W5 — Intelligence & reach:** shared AI ghost layer for agent/MCP proposals plus private scoped-assistance scratch previews, MCP tools, Mermaid/Excalidraw/Miro importers (`0038`), PDF-HTML export, publish-to-web viewer, native Skia mobile light editing (ADR-0047), user guides.
