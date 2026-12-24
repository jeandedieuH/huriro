# Huriro Whiteboards — Implementation Plan

> Status: **Agreed design, ready for implementation** · Date: 2026-12-07
> Settled through a structured design review (decisions Q1–Q35, §2).
> Lives alongside `docs/plan/` (the source of truth). The new plan section and ADR
> listed in §19 are W1 deliverables.

---

## 1. Summary

Huriro gets modern, professional whiteboards that collaborate in real time and are
built into the rest of the platform, comparable to FigJam or Miro.

- A whiteboard is a **kind of Docs page** (`doc_pages.page_kind = 'whiteboard'`). It
  lives in the same tree and inherits teamspaces, ACLs, favorites, templates, locks,
  trash, search, versions and publish-to-web.
- It runs on the **existing Hocuspocus `doc_page` room kind**: single-use tickets, leases
  that stop stale servers from overwriting newer state, live read-only switching. It only
  branches on `page_kind` for size limits, text extraction, thumbnails and restore.
- The engine is **in-house**:
  - `packages/whiteboard` is a pure-TS **headless core**: Yjs schema, geometry,
    hit-testing, connector routing, snapping, converters, text extraction and SVG export.
    It runs on server, web and mobile.
  - **PixiJS v8 (WebGL2, optional WebGPU)** draws the board in `apps/platform`.
  - Mobile renders natively with **React Native Skia** (`@shopify/react-native-skia`)
    driven by the same headless core (ADR-0047), replacing the former Expo DOM wrapper.
- It integrates with the rest of Huriro: docs embed block, live entity cards
  (`entity_links`), sticky → task, search, a chat-channel board tab, a meeting/huddle
  board, AI diagramming in a preview "ghost" layer, MCP tools, Excalidraw/Miro import,
  PNG/SVG/PDF export and publish to web.
- It ships in **five flagged stages (W1→W5)**, each mergeable on its own and each passing
  `bun run verify`.

### Non-goals (v1)

- FigJam import (the Figma REST API only partly supports FigJam nodes).
- Edit access for external meeting guests (they get view only).
- A second editable renderer when WebGL2 is missing (that case gets a read-only SVG view).
- MSDF/bitmap-font text rendering (only if benchmarks later show text is the bottleneck).
- A separate top-level section (the Five Primary Destinations Law stays).

---

## 2. Decision log

| #   | Decision                                                                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Boards are `doc_pages` with `page_kind = 'whiteboard'`, inside **Docs**, mixed into the page tree.                                                                                                                                                                                                         |
| Q2  | **Every tool in v1**: shapes, attached connectors (straight/elbow/curved), pen and highlighter, sticky notes, text, frames, images/files, eraser, snapping and guides, grouping, z-order, minimap, templates, laser, comments, reactions, voting, timer, PNG/SVG/PDF export, Mermaid import. |
| Q3  | **All collaboration features**: Yjs merging, live cursors, live selections, follow mode, bring-everyone-to-me, per-user undo/redo, offline editing (`y-indexeddb`).                                                                                                                       |
| Q4  | **All integrations**: docs embed, live entity cards, sticky → task, search, meetings/huddles, chat-channel tab, AI, MCP tools, publish to web.                                                                                                                                           |
| Q5  | Mobile v1 = **view plus light editing** (pan/zoom, stickies, comments, move, pen/Apple Pencil), offline-first.                                                                                                                                                                                        |
| Q6  | **Clean professional style**, built from design tokens (light and dark). No sketch mode in v1.                                                                                                                                                                                                                  |
| Q7  | About 20k elements per board (hard limit 50k); 50 editors and 200 viewers at once; images go through `files`, never the Y.Doc; board rooms warn at 10 MB and stop at 40 MB.                                                                                                                                      |
| Q8  | **In-house engine**: headless `packages/whiteboard` plus a renderer in the platform app. tldraw rejected (license-key requirement violates ADR-0015); Excalidraw rejected (its model would become our model; no native live cards).                                                                        |
| Q9  | Reuse `doc.read` / `doc.comment` / `doc.write` / `doc.share` / `doc.publish`. Board extras: frame lock and facilitator controls for anyone with `doc.write`.                                                                                                                                               |
| Q10 | Meetings: share an existing board into the call or create a "Meeting board" (saved in the host's private pages, linked to the meeting through `entity_links`).                                                                                                                                         |
| Q11 | One board per chat channel or DM (`chat_channels.whiteboard_page_id`); access follows channel membership (the Canvas pattern).                                                                                                                                                                   |
| Q12 | AI goes through the gateway (off by default, `ai.use`, metered). Agent/MCP proposals write to a shared **ghost layer** the user must accept; user-initiated scoped assistance instead renders a private local scratch preview until explicitly applied. MCP: `whiteboard.get` (R0), `whiteboard.create` and `whiteboard.add_elements` (R1, idempotent, undoable), `whiteboard.propose` (R1, ghost layer).                                         |
| Q13 | Publish to web: read-only board you can pan and zoom, built from the latest snapshot, through `doc_public_shares`. No presence, no comments; private entity cards appear as chips.                                                                                                                                      |
| Q14 | Ship in stages W1 Core → W2 Pro tooling → W3 Integrations → W4 Live sessions → W5 Intelligence and reach.                                                                                                                                                                                                 |
| Q15 | External meeting guests: **view only, for the length of the meeting**, through a meeting-scoped read-only collab ticket.                                                                                                                                                                                     |
| Q16 | Yjs model: `elements: Y.Map<id, Y.Map>` (merges per property), fractional `z` index, `parentId` / `groupIds`, connector ends `{elementId, anchor, gap}`, delta-encoded `Uint8Array` strokes written when the stroke ends, `meta` and `session` roots.                                                     |
| Q17 | **WebGL renderer** (draw step behind our own interface).                                                                                                                                                                                                                                         |
| Q18 | Text = a `Y.XmlFragment` per element, edited with a small TipTap schema from `@huriro/editor`. One editor mounted at a time; all other text is drawn on the canvas.                                                                                                                                      |
| Q19 | Reuse the `doc_page` room kind and the docs persistence, versions and restore; branch on `page_kind`. Server-side SVG thumbnail stored with each version.                                                                                                                                                        |
| Q20 | `doc_comments` gains `anchor_kind = 'text' \| 'board'`, `board_element_id`, `board_x`, `board_y`; deleting the element orphans the comment, which falls back to its last absolute position.                                                                                                                             |
| Q21 | Export: PNG (client), SVG (core, client or server), PDF = print HTML with one frame per page. Paste handling for images, URLs, text and Mermaid. **Importers in v1** through the `imports` module.                                                                                                              |
| Q22 | Mobile via a native Skia renderer (`@shopify/react-native-skia`, ADR-0047) driven by `packages/whiteboard`, with native gestures, Apple Pencil pressure and haptics. A11y outline panel and keyboard navigation; reduced motion respected; shortcuts registered with `features/keyboard` and the command palette.                                                                                      |
| Q23 | **PixiJS v8** (MIT) in a lazy-loaded chunk; the core never imports Pixi.                                                                                                                                                                                                                                       |
| Q24 | Pixi `Text` rasterized through the canvas at fixed zoom-level resolutions, with a texture cache.                                                                                                                                                                                                                   |
| Q25 | WebGL context loss → restore automatically and rebuild textures. No WebGL2 → read-only SVG view plus a banner.                                                                                                                                                                                                      |
| Q26 | Importers: Excalidraw (`.excalidraw`, `.excalidrawlib`) and Miro (REST API v2, token pasted for one job, encrypted, deleted when the job ends). No FigJam.                                                                                                                                                        |
| Q27 | `import_jobs.source += excalidraw, miro`; dry run plus unsupported-features report; images go through egress into quarantined `files`; idempotent via `import_mappings`.                                                                                                                                                  |
| Q28 | Votes live **server-side** (`whiteboard_vote_sessions`, `whiteboard_votes`), hidden until revealed, optionally anonymous. Timer and bring-everyone-to-me live in the Y `session` map.                                                                                                                                             |
| Q29 | Entity cards store **only `{entityType, entityId}`** in the Y.Doc. Each viewer resolves metadata with their own visibility checks; items they can't see appear as "Private item".                                                                                                                                                     |
| Q30 | Sticky → task: the sticky becomes a live task card in place, with an `originated_from` link, in one transaction. Bulk conversion uses the bulk task path with undo.                                                                                                                                                       |
| Q31 | Built-in templates are code in `packages/whiteboard`; workspace templates use `doc_pages.is_template`.                                                                                                                                                                                              |
| Q32 | Performance and quality targets are stage gates (§16).                                                                                                                                                                                                                                       |
| Q33 | Typed flags `whiteboards`, `whiteboards_ai`, `whiteboards_meetings`, `whiteboards_import`; rollout goes off → internal → percentage → 100%; env kill switch.                                                                                                                                                 |
| Q34 | Mentions and comments/replies notify through the existing pipeline, with deep links to the element. Reactions, timer and bring-everyone-to-me never notify.                                                                                                                                                               |
| Q35 | New ADR, new plan section, AGENTS.md entries, user guides in `apps/docs`, MCP reference generated from the registry.                                                                                                                                                                                 |

---

## 3. Architecture

```
┌──────────────────────── packages/whiteboard (pure TS, AGPL) ─────────────────────────┐
│ schema/      Y.Doc layout, element type defs (TypeBox-validated), migrations of     │
│              the board schema version (meta.schemaVersion)                          │
│ geometry/    bounds, transforms, hit-testing, rbush spatial index, snapping         │
│ connectors/  binding, elbow/curve routing, re-route on move                         │
│ strokes/     delta-encode/decode points, perfect-freehand outline generation        │
│ text/        mini TipTap schema (from @huriro/editor), plain-text extraction        │
│ ops/         typed mutation API (createElement, move, reorder, group, …) — the     │
│              ONLY way anything (UI, server, AI, MCP, import) writes a board         │
│ convert/     mermaid → board, excalidraw → board, miro → board, board → svg,       │
│              board → markdown outline (search/AI/MCP read)                          │
│ templates/   built-in templates                                                      │
└───────────────▲───────────────────────▲─────────────────────────▲───────────────────┘
                │                       │                         │
  apps/platform │ features/whiteboard   │ apps/server             │ apps/mobile
  PixiJS v8 renderer (lazy chunk)       │ realtime/collab.ts      │ Native Skia renderer
  DOM overlay: TipTap text editor,      │ (page_kind branch)      │ (board-skia-view) from
  live entity cards, comment pins       │ modules/docs (+board    │ @huriro/whiteboard +
  HocuspocusProvider + y-indexeddb      │ services), imports,     │ gestures/haptics +
                                        │ agents, ai, meetings,   │ expo-sqlite cache
                                        │ chat, search, graph     │
```

### Boundary rules (added to `packages/config/dependency-cruiser.cjs`)

- `packages/whiteboard` may import `yjs`, `@huriro/editor` (schema/sanitizer only),
  `@huriro/domain` (fractional index), `@huriro/contracts`, `perfect-freehand` and
  `rbush`. It **must not** import React, PixiJS, DOM globals, `@huriro/db` or `apps/*`.
- Pixi is only imported under `apps/platform/src/features/whiteboard/renderer/`, behind
  dynamic `import()`, so `check:bundles` keeps the initial shell at or under 200 KB gzip.
- The core counts toward `check:shared-code` (shared client LOC in `packages/*`).

### Dependencies (pin exact versions published ≥ 7 days before install; licenses pass `check-licenses.ts`)

| Package              | License        | Use                                                     |
| -------------------- | -------------- | ------------------------------------------------------- |
| `pixi.js` v8         | MIT            | WebGL2/WebGPU renderer (8.23.0 came out 2026-11-30, so pin a version at least 7 days old) |
| `perfect-freehand`   | MIT            | Pressure-sensitive stroke outlines                      |
| `rbush`              | MIT            | Spatial index for hit-testing and drawing only what's on screen          |
| `yjs`, `y-indexeddb` | MIT            | Already in the repo                                     |
| Fractional index     | —              | Reuse `packages/domain/src/fractional-index.ts` (no new dependency) |

---

## 4. Data model

### 4.1 Y.Doc layout (`meta.schemaVersion = 1`)

```
Y.Doc
├── meta: Y.Map
│   schemaVersion, background ('dots'|'grid'|'none'), gridSize, defaultStyle,
│   createdFromTemplate?
├── elements: Y.Map<elementId, Y.Map>          // one Y.Map per element
│   common keys: id, type, x, y, w, h, rotation, z (fractional index),
│                parentId (frame), groupIds: string[], locked, style{...},
│                createdBy, createdAt
│   per-type keys (see 4.2)
│   text-bearing elements: text: Y.XmlFragment (mini TipTap schema)
├── session: Y.Map                              // facilitator state (not votes)
│   timer {startedAt, durationMs, pausedAt, by}, summon {userId, viewport, at}
└── ghost: Y.Map<proposalId, Y.Map>             // AI/MCP proposals, not rendered
                                                // as board content until accepted
```

- **Property-level merging:** two people changing different properties of one element
  both keep their change. For the same property, the last writer wins (Yjs semantics).
- **Strokes:** `points` is a `Uint8Array` of delta-encoded (x, y, pressure), written
  **once** when the stroke ends. While drawing, your stroke streams through **awareness**
  so peers see it live without bloating the document.
- **Images:** `fileId` only. Bytes stay in `files` (quarantine/scan path), never in the Y.Doc.
- **Entity cards:** `{ entityType, entityId }` only. **No cached titles or statuses**
  (prevents leaks, Q29).
- **Deletes** remove the element's map (Yjs garbage collection is on). Version history
  covers recovery.
- **Schema version:** `meta.schemaVersion` plus a core `upgradeBoard(doc)` that runs
  idempotent forward upgrades when a client or server opens an older board.

### 4.2 Element types (v1)

| Type                                  | Notes                                                                                                                                                          |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shape`                               | `shape: rectangle \| rounded \| ellipse \| diamond \| triangle \| hexagon \| parallelogram \| cylinder \| star \| cloud \| arrow-left/right \| speech`, text |
| `sticky`                              | token-palette color, size preset, text, optional `author` badge                                                                                                |
| `text`                                | free text, auto-width/fixed-width                                                                                                                              |
| `frame`                               | title, clip children, export/PDF page unit, `locked` = frame lock (Q9)                                                                                         |
| `connector`                           | `start/end: {elementId?, anchor:{x,y} (0–1), gap} \| {x,y}`, `route: straight \| elbow \| curve`, arrowheads, label text                                  |
| `stroke`                              | `tool: pen \| highlighter`, points (Uint8Array), color, width                                                                                                |
| `image`                               | `fileId`, crop, natural size                                                                                                                                   |
| `entity_card`                         | `entityType` (from ADR-0033 `ENTITY_TYPES`), `entityId`                                                                                                        |
| `bookmark`                            | external URL card; unfurl metadata stored server-side, not in the Y.Doc                                                                                        |
| `embed`                               | Huriro doc page preview (rendered as a live card)                                                                                                              |

Groups are not elements; they're `groupIds` on members (nested groups = ordered array).

### 4.3 SQL migrations (expand phase; each with a rollback note)

**`0035_whiteboards_expand.sql`** (W1)

- `doc_pages.page_kind text NOT NULL DEFAULT 'doc' CHECK (page_kind IN ('doc','whiteboard'))`
  plus an index `(workspace_id, page_kind)` for "All boards" lists. Existing rows backfill
  to `'doc'` through the default.
- `doc_versions.preview_svg text NULL` (simplified thumbnail, capped at 256 KB by a
  CHECK on `octet_length`).
- RLS: no new policies needed (new columns on tables that already have RLS). Update the
  `test-utils/src/rls.ts` classification notes.
- Rollback: drop the columns (no other code depends on them until the W1 code ships).

**`0036_whiteboard_comments_channels.sql`** (W2/W3)

- `doc_comments.anchor_kind text NOT NULL DEFAULT 'text' CHECK (IN ('text','board'))`,
  `board_element_id text NULL`, `board_x double precision NULL`, `board_y double precision NULL`,
  plus a CHECK that board fields are set exactly when `anchor_kind = 'board'`.
- `chat_channels.whiteboard_page_id uuid NULL` with a composite FK
  `(workspace_id, whiteboard_page_id) → doc_pages(workspace_id, id) ON DELETE SET NULL`,
  plus `doc_pages.whiteboard_channel_id` mirroring how `canvas_channel_id` is done.
- `entity_links`: add `'meeting'` to the `ENTITY_TYPES` CHECK list (ADR-0033: a
  CHECK-list update, not a new table).

**`0037_whiteboard_votes.sql`** (W4)

- `whiteboard_vote_sessions(workspace_id, id, page_id, created_by, title, votes_per_user,
anonymous boolean, status ('open'|'revealed'|'closed'), revealed_at, …)`, a composite
  FK to `doc_pages`, ENABLE+FORCE RLS, and visibility through `can_read('doc_page', page_id, …)`.
- `whiteboard_votes(workspace_id, id, session_id, element_id text, voter_id, created_at)`,
  composite FK to the session, `UNIQUE (workspace_id, session_id, voter_id, element_id, ordinal)`.
  RLS: a voter sees **their own** votes; other people's votes are only visible as
  aggregates through a `SECURITY DEFINER` function once the session is `revealed`. In
  anonymous mode the function never returns `voter_id`.
- Add both tables to `rls.ts`, with deny-path tests (non-member, guest, other workspace,
  peeking before reveal).

**`0038_whiteboard_guest_tickets_imports.sql`** (W4/W5)

- `collab_tickets`: make `user_id` nullable and add `meeting_guest_request_id uuid NULL`
  (composite FK to `meeting_guest_requests`). CHECK: exactly one of the two is set, and
  `permission = 'read'` whenever it's a guest ticket. Tickets expire at
  `min(now()+60s, meeting end)`. Also bring the drizzle `room_kind` enum in line with the
  migration (it currently lacks `mail_draft`; verify against the SQL).
- `import_jobs.source` CHECK adds `'excalidraw'`, `'miro'`.

All writes follow non-negotiable #3: domain rows + outbox + audit in one transaction,
with the cursor allocated last.

---

## 5. Server (`apps/server`)

### 5.1 Collab runtime (`realtime/collab.ts`, docs module)

- `acquireCollabRoomAndState` returns `pageKind`. Behavior branches on `page_kind = 'whiteboard'`:
  - **Size limits:** 10 MB warn / 40 MB hard (constants exported from `packages/whiteboard`
    next to the editor's `DOCUMENT_SIZE_MAX_BYTES`). Element-count limit: 50k, checked in
    `onChange` using the core.
  - **Persistence:** the same fenced `persistCollabDocumentState`. Text extraction calls
    `extractBoardText(ydoc)` (element text, frame titles, connector labels) instead of the
    ProseMirror extractor, and writes to the same `doc_state` plain-text/heading columns,
    so search works unchanged.
  - **Auto versions:** the same debounce and thinning. Each version also stores
    `preview_svg` from `renderBoardThumbnailSvg(ydoc)` (frames, shapes and sticky colors,
    no text, simplified).
  - **Restore:** `replaceBoardContent(ydoc, snapshot)` in the core, applied as a forward
    transaction through `openDirectConnection`.
  - **Anchor orphan sync:** board comments are orphaned when `board_element_id` no longer
    exists in `elements`.
- **Guest tickets (W4):** `consumeAndAuthorizeCollabTicket` accepts guest tickets. It
  re-checks that the meeting is live and the guest is `admitted` on every reauth interval,
  and closes with 4003 when the meeting ends.

### 5.2 Docs module additions

- `service-whiteboards.ts`: create board (blank or template), convert template,
  `writeBoardOps(pageId, ops, actor)` (the server-side write path through
  `openDirectConnection` plus core `ops`; used by AI, MCP, import, sticky → task),
  export, and the thumbnail endpoint.
- Routes (problem+json errors, `workspaceDerive`, schemas in `@huriro/contracts`):
  - `POST /api/v1/docs/whiteboards` (create; `doc.write` on the parent/teamspace)
  - `GET /api/v1/docs/pages/:id/board.svg` (`doc.read`; visibility-filtered cards)
  - `GET /api/v1/docs/pages/:id/board.pdf-html` (`doc.read`; one frame per page)
  - `POST /api/v1/docs/pages/:id/board/ops` (`doc.write`; idempotency key; server writes)
  - `GET /api/v1/docs/pages/:id/board/cards?ids=` (batch entity-card metadata through the
    graph peek seam, per-viewer visibility; private items return `{visible:false}` only)
- Policy: pages of kind whiteboard go through the existing `can()` doc rules. Add
  `policy.test.ts` matrix rows for board-specific paths: frame lock (`doc.write` required
  to lock or unlock), facilitator actions (`doc.write`), voting (`doc.comment`), guest
  read-only.

### 5.3 Other modules

| Module          | Work                                                                                                                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tasks`         | `convertStickiesToTasks` uses the existing bulk task path. In one transaction it creates tasks, writes `entity_links` `originated_from`, and adds outbox and audit rows. Then board ops (sticky → `entity_card`) go through `writeBoardOps` with an undo token.       |
| `graph`         | Peek metadata for `doc_page` of kind whiteboard (thumbnail plus element count). Board ↔ meeting links (`meeting` entity type).                                                                                                                   |
| `chat`          | `ensureChannelWhiteboard(channelId)`, the same as canvas creation (advisory lock, idempotent). Access delegates to channel membership. Changes to `whiteboard_page_id` emit `chat_channel` invalidation hints (ADR-0037).                       |
| `meetings`      | `attachBoardToMeeting`, `createMeetingBoard` (a page under the host's private pages), guest ticket issuance, and a meeting-ended hook that revokes guest tickets.                                                                                                  |
| `search`        | No new indexer. `doc_state` text plus a `page_kind` filter (`type:board` added to `packages/domain/src/search-query.ts`).                                                                                                          |
| `notifications` | Mentions found in element `Y.XmlFragment` text (the same diff logic as doc mentions) plus board comment and reply events. Deep link `/docs/:slug?el=<elementId>&comment=<id>`.                                                                     |
| `ai`            | `board.generate_diagram`, `board.cluster_stickies`, `board.summarize`. Board text is wrapped as untrusted input. Output is validated against core op schemas and written to the `ghost` root only.                                                                           |
| `agents`        | Handlers in `tool-handlers.ts` for `whiteboard.get` (R0, returns the Markdown outline plus element JSON with untrusted text fields), `whiteboard.create` / `whiteboard.add_elements` (R1, idempotent, undoable), `whiteboard.propose` (R1, ghost). |
| `imports`       | `excalidraw.ts`, `miro.ts` normalizers (§11).                                                                                                                                                                                 |
| `worker`        | `whiteboard-thumbnail` job (re-render `preview_svg` after a schema upgrade), `whiteboard-import` steps, the existing `doc-versions-thin` (unchanged).                                                                                    |

### 5.4 Contracts (`packages/contracts`)

`whiteboard.ts` holds the TypeBox schemas for: element types and op payloads (shared with
the core), the board export query, the cards batch response, vote session and vote DTOs,
import payloads (`ExcalidrawImportPayload`, `MiroImportPayload`), the MCP tool
input/output, flag keys (`whiteboards`, `whiteboards_ai`, `whiteboards_meetings`,
`whiteboards_import`), and new error codes (`board_too_large`, `board_element_limit`,
`board_frame_locked`, `vote_session_closed`, `webgl_unavailable` (client-only)), each
with a doc URL.

---

## 6. Web client (`apps/platform/src/features/whiteboard/`)

Feature folders, one responsibility each:

```
features/whiteboard/
  index.ts                     // lazy entry: WhiteboardRoute = lazy(() => import('./board-screen'))
  board-screen.tsx             // provider wiring, layout, flags
  collab/                      // use-board-provider (HocuspocusProvider + y-indexeddb),
                               // awareness schema, follow/summon, undo manager
  renderer/                    // ONLY place Pixi is imported
    renderer.ts                // BoardRenderer interface (mount, setCamera, invalidate…)
    pixi/                      // PixiBoardRenderer: layers, element views, text cache,
                               // context-loss handling
    svg-fallback.tsx           // read-only SVG when WebGL2 is unavailable (Q25)
  tools/                       // select, hand, shape, sticky, text, connector, pen,
                               // highlighter, eraser, frame, laser, image, card
  interaction/                 // pointer/gesture state machine, snapping, guides,
                               // marquee, transform handles, keyboard nudging
  overlay/                     // DOM overlay: TipTap mini editor, live entity cards,
                               // comment pins, cursor labels
  panels/                      // toolbar, style inspector, layers/outline (a11y),
                               // minimap, templates picker, comments, voting, timer
  ai/                          // ghost layer preview + accept/discard
  export/                      // png, svg, pdf-html triggers
  stores/                      // zustand: tool state, camera, panel visibility
```

### 6.1 Renderer (PixiJS v8)

- **Layers:** `static` (committed elements, batched, re-rendered only for changed elements),
  `interaction` (selection, handles, guides, marquee, in-progress stroke), `presence`
  (remote cursors, selections, live strokes, laser trails), `ghost` (shared agent/MCP proposals, dimmed). Scoped-assistance previews are local scratch overlays and are not committed to the shared ghost root.
- **Viewport culling:** ask the core's `rbush` index for elements in the visible area
  (plus a margin); zoomed-out level of detail draws stickies as color blocks and hides
  text below ~4 px on-screen size.
- **Text (Q24):** Pixi `Text` rasterized at fixed zoom resolutions (0.5×, 1×, 2×, 4×)
  with a texture cache keyed by content hash. The text being edited is the DOM TipTap
  overlay.
- **Live entity cards:** drawn as a placeholder texture at all zoom levels. When on-screen
  size ≥ a threshold and the card is in view, a DOM overlay card shows live data from the
  sync replica or the batch cards endpoint (max ~100 DOM cards, virtualized).
- **Context loss:** `webglcontextlost` → pause; `restored` → rebuild textures from the
  model. Repeated losses → offer the SVG read-only view.
- **Theming:** colors come only from design-token values (resolved CSS custom properties
  read at mount; re-read when `.dark` toggles). The sticky palette is a token set, so
  boards look right in both themes.

### 6.2 Interaction and tools

- One state machine for pointer, touch and pen (pointer events with pressure), with pinch
  zoom, two-finger pan, space-drag pan and wheel/trackpad zoom.
- Snapping: grid, element edges and centers, equal spacing; Alt disables it. Guides go on
  the interaction layer.
- Connectors: hover shows anchor points; the binding stores a normalized anchor; moving a
  shape re-routes the connector in the core (elbow routing avoids obstacles in v1).
- Shortcuts (Q22) through `features/keyboard`: `V` select, `H` hand, `R` rectangle,
  `O` ellipse, `T` text, `S` sticky, `P` pen, `C` connector, `F` frame, `L` laser,
  `E` eraser, `Mod+G` group, `Mod+]/[` z-order, `Shift+1` zoom to fit, `Shift+2` zoom
  to selection. All appear in the command palette.
- Clipboard (Q21): copy/paste uses a Huriro MIME payload between boards. Pasting an image
  uploads it to `files`; a Huriro URL becomes an entity card; an external URL becomes a
  bookmark card (server unfurl through `egress.ts`); multi-line text becomes one sticky
  per line; Mermaid text is converted in the core.

### 6.3 UI shell

- The route stays in **Docs** (`/docs/:slug` renders the board screen when
  `page_kind = 'whiteboard'`). The sidebar "New" menu gets **Whiteboard**, and the Docs
  index gets an "All boards" filter.
- Components come from `components/ui` (shadcn contract) and `@huriro/ui`. All strings go
  through `t()` with ids in `packages/i18n/locales/en.ts`, plus translator comments for
  short labels.
- Every interactive panel has a Storybook story, a play test and an `expectNoViolations`
  axe test.

---

## 7. Collaboration

- **Awareness schema** (versioned, typed in contracts): `{ user {id, name, color},
cursor {x,y} | null, selection: id[], viewport {x,y,zoom}, tool, liveStroke?,
laser?: point[], editingElementId? }`. Throttled to 30 Hz for cursors and 10 Hz for the
  viewport.
- **Follow:** click a collaborator's avatar → the camera follows their viewport smoothly
  (instant when `prefers-reduced-motion` is set); any manual pan/zoom stops following.
- **Bring everyone to me** (`doc.write`): writes `session.summon`. Clients jump once and
  show a "Following Ana — stop" bar.
- **Undo/redo:** a per-client `Y.UndoManager` scoped to `elements` and `meta`, only
  tracking local changes. Server and AI writes use distinct origins, so they never land
  in a user's undo stack.
- **Offline:** `y-indexeddb` as for docs. Ops queue locally and merge on reconnect.
  Images added offline are kept in IndexedDB and uploaded on reconnect (shown as
  placeholder images until then).
- **Read-only switching:** the existing live `readOnly` change (lose write → read-only)
  disables tools and shows the read-only banner. Losing read access → 4003 → route-level
  "no access" screen.

---

## 8. Integrations

| Integration          | Plan                                                                                                                                                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Docs embed block     | New `whiteboardEmbed` TipTap node in `packages/editor/src/extensions/` holding `{pageId, frameId?}`. Renders the `preview_svg` thumbnail (or a live read-only render when focused); click opens the board or zooms to the frame. Writes a `references` entity link. |
| Live entity cards    | Drop from search or the peek card, paste a URL, or `/` insert. Metadata comes from the sync replica (tasks, docs) or the batch cards endpoint (mail, chat, PRs). Each one creates a board → entity `references` link (removed when the last card for that entity is removed). |
| Sticky → task       | §5.3. A context menu on one or more stickies opens a project picker (last used is the default). One undo restores the stickies and archives the created tasks within the undo window.                                                                                     |
| Search               | `type:board` filter; results deep-link to the element containing the matched text.                                                                                                                                                                  |
| Chat channel board   | A "Board" tab next to Canvas; created on first open; access follows membership.                                                                                                                                                                        |
| Meetings and huddles | §9.                                                                                                                                                                                                                                         |
| Notifications        | Q34.                                                                                                                                                                                                                                         |
| Peek cards           | Hovering a board link shows the thumbnail, element count and last editor.                                                                                                                                                                                   |

---

## 9. Live sessions (W4)

- **Meeting board:** in the meeting stage, "Board" opens a side-by-side or full-stage
  board. Options are "Share existing board" (needs `doc.write` on it to share as
  editable; otherwise others get view only according to their own access) and "New
  meeting board". A `meeting ↔ doc_page` `references` link is written either way.
- **Guests:** view only for the length of the meeting (Q15), cursors visible, no tools.
- **Voting:** a facilitator starts a session (title, votes per person, anonymous on/off,
  optional frame scope). Participants click elements to vote through the API. Their own
  dots show right away; everyone else's are hidden until **reveal**, after which the
  results overlay shows counts and a "sort stickies by votes" action.
- **Timer:** `session.timer` in the Y.Doc. All clients render it from `startedAt` plus the
  server clock offset (taken from the Hocuspocus handshake). There's a gentle sound and
  haptic at the end, and silence under reduced-motion or audio preferences.
- **Huddles:** the same board side panel in the huddle mini-UI on web.

---

## 10. AI and agents (W5)

- **Gateway:** all calls go through `modules/ai/gateway.ts` (workspace opt-in, `ai.use`,
  redaction, metering, caching). The `whiteboards_ai` flag gates the UI.
- **Generate diagram:** prompt → model returns core op JSON (schema-constrained) →
  validated by `@huriro/whiteboard` op schemas (reject unknown types and clamp counts to
  ≤ 500 elements per proposal) → written to `ghost`. The user previews it, then
  **Accept** (ops replayed into `elements` as one undoable transaction) or **Discard**.
- **Cluster stickies:** groups selected stickies into labelled frames (private scratch preview for scoped assistance; shared ghost first for agent/MCP proposals).
- **Summarize:** turns a selection or frame into Markdown → "Insert as text" or "Create doc".
- **Prompt-injection hygiene:** board text is always untrusted. Tool output is sanitized
  (`api/markdown.ts`). Extend `prompt-injection-m3` tests with board payloads.
- **MCP tools** (`packages/agent-tools/src/registry.ts`, `additionalProperties: false`,
  descriptions written for models):
  - `whiteboard.get`: R0 read. Returns the outline plus elements, with text fields listed
    in `untrustedFields`.
  - `whiteboard.create`: R1 write, idempotent, undoable for 7 days while untouched.
  - `whiteboard.add_elements`: R1 write, idempotent by `clientOpId`, undoable.
  - `whiteboard.propose`: R1, writes to the ghost layer only; a human accepts.
  - Handlers bind 1:1 in `modules/agents/tool-handlers.ts`. The CLI, OpenAPI and docs
    reference are generated.

---

## 11. Import and export

### Export (W2 PNG/SVG, W5 PDF)

- **PNG:** client-side from the Pixi render target (selection, frame or whole board;
  1×/2×/4×; transparent or themed background).
- **SVG:** `boardToSvg(doc, {scope, cardResolver})` in the core. Works the same on client
  and server. Entity cards are resolved by the **caller's** visibility (Q29).
- **PDF:** print HTML from `board.pdf-html`, one frame per page (sorted by frame order),
  matching the docs `pdf-html` approach.

### Import (W5, `whiteboards_import` flag)

- **Excalidraw:** upload `.excalidraw` / `.excalidrawlib`. The normalizer maps rectangle,
  ellipse, diamond, arrow (with bindings), line, freedraw, text, image (embedded data URL
  → `files` upload) and frame. Hand-drawn roughness is dropped (clean style, Q6).
  Anything unmapped goes into the report.
- **Miro:** a REST API v2 job. The token is pasted per job, encrypted with
  `api/crypto.ts` (AAD `import:miro:<jobId>`), never logged or returned, and deleted when
  the job ends. Items map as sticky_note → sticky, shape → shape, text → text,
  connector → connector, frame → frame, image → `files` (fetched through `egress.ts`),
  card/app_card → sticky with a label, and anything else → a labelled placeholder plus a
  report entry. Respect Miro rate limits with backoff (verify the current limits in the
  Miro docs at implementation time).
- Dry run (`status = 'dry_run'`) fills `preview` with counts and unsupported features;
  confirming runs the job. Re-imports are idempotent through `import_mappings`
  (`remoteType = 'board' | 'item'`).

---

## 12. Publish to web (W5)

- Reuses `doc_public_shares` and the `p.$workspaceSlug.$publicSlug` route. When
  `page_kind = 'whiteboard'` it lazy-loads a **viewer-only** bundle (renderer without
  tools) fed by the latest persisted snapshot, with no Hocuspocus connection.
- No presence, no comments. Entity cards appear as "Private item" chips unless the
  target is itself publicly shared. Images are served through the existing public file path.
- `doc.publish` is required; unpublishing stops serving immediately (existing behavior).

---

## 13. Mobile (W5; view-only can move up to W3)

- `apps/mobile/src/components/whiteboard/board-skia-view.tsx` renders natively with
  `@shopify/react-native-skia` (ADR-0047), driven by the shared `@huriro/whiteboard`
  geometry/op core. The Skia import stays in `apps/mobile` to keep the core pure.
- Light editing toolset: pan/pinch-zoom, select/move, sticky, pen and highlighter
  (Apple Pencil pressure through Gesture Handler `stylusData`), comment, react, and inline
  text editing via a native `TextInput` overlay. Full editing parity comes in v2.
- Native chrome: haptics on select/stroke/snap via `expo-haptics`; the native header shows
  presence avatars and a follow toggle; native sheets hold the style picker and comments.
- Offline-first: the board Y.Doc is cached in `expo-sqlite` (`board_state_cache`) alongside
  the app replica, replacing the former WebView IndexedDB store.
- Routes: `app/doc/[id]` switches to the board view by `page_kind`, and chat channels show
  the board tab.

---

## 14. Security and privacy

- All board reads and writes go through existing doc ACLs and RLS. There's no new access
  path except guest read tickets (meeting-scoped, read-only by CHECK constraint,
  re-verified on every reauth tick).
- Y.Docs never contain entity metadata, file bytes or secrets. Entity cards and exports
  resolve metadata according to the viewer.
- Text goes through the `@huriro/editor` sanitizer. URLs are allowlisted (`sanitize.ts`).
  Bookmark unfurls only go through `egress.ts` (SSRF-safe).
- Size, element-count and op-rate limits (server-side checks in `onChange`; `rate-limit.ts`
  on `board/ops`) prevent abuse.
- The Miro token is encrypted, scoped to its job, deleted when the job ends, and kept out
  of logs (add it to the pino redact list).
- Vote secrecy is enforced in SQL (RLS plus a `SECURITY DEFINER` reveal function), not
  just hidden in the client.
- Audit events: board create, archive and restore; publish and unpublish; guest board
  access; vote session open, reveal and close; import run; AI accept.

---

## 15. Accessibility, i18n and keyboard

- **Outline panel:** a tree of frames → elements (type, text excerpt) that screen readers
  can read. Selecting in the outline selects on the canvas and moves the camera there.
- **Keyboard:** Tab and Shift+Tab move through elements in reading order (frame, then
  top-left to bottom-right); arrow keys nudge (Shift = 10×); Enter edits text; Escape
  leaves editing; full tool access from the keyboard.
- Live region announcements for selection changes, collaborator joins and vote reveals.
- `prefers-reduced-motion`: instant camera moves, no animated follow, a static laser.
- Contrast: sticky palette tokens are checked for WCAG AA text contrast in both themes.
- i18n: all strings via `t()`; template names and contents localized; pseudo-locale
  passes in visual tests.

---

## 16. Performance budgets and quality gates

| Area           | Target / gate                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Rendering      | 60 fps pan/zoom at 20k elements on a mid-range laptop; 30 fps on a mid-range phone (native Skia)                                                     |
| Load           | 20k-element board interactive in under 1.5 s from local cache; first network load measured and reported                                                            |
| Latency        | p95 under 100 ms for a remote change to appear (same region)                                                                                             |
| Bundle         | Initial shell stays at or under 200 KB gzip; whiteboard and Pixi are lazy chunks (`check:bundles` asserts the chunk is lazy)                                                  |
| Convergence    | Core fuzz test: N simulated clients × random concurrent ops (move, restyle, reorder, delete, group, connect, text edit) → identical state and passing invariants |
| Invariants     | No connector bound to a missing element after a merge (it falls back to free coordinates); no cyclic `parentId`; z-index unique per parent           |
| Visual         | Playwright visual regression for renderer scenes (light, dark, pseudo-locale), plus the SVG export diff                                                      |
| Soak           | `soak:collab` extended to 50 board editors + 200 viewers for 30 minutes; no divergence, memory within budget                                             |
| Data           | RLS coverage entries and deny-path tests for new tables and columns; `policy.test.ts` rows for each board rule                                              |
| Integration    | `whiteboards.integration.test.ts`: create, collab persist, version, restore, comments, sticky → task, cards visibility, votes, guest tickets, import   |
| Coverage       | ≥ 80% of changed lines in `packages/whiteboard` and `packages/domain` changes (§21.4)                                                                 |
| Gate           | `bun run verify` green at every stage                                                                                                      |

A benchmark harness (`apps/platform/e2e/whiteboard-bench.ts`) seeds 5k, 20k and 50k
element boards and records fps and frame-time percentiles. Results go in the stage PR.

---

## 17. Rollout

- Flags (ADR-0013, typed in contracts): `whiteboards` (master), `whiteboards_meetings`,
  `whiteboards_ai`, `whiteboards_import`. Each stage ships turned off → internal
  workspace → percentage → 100%. The env kill switch forces them off instance-wide.
- With the flag off, existing whiteboard pages still open **read-only** (so data is never
  stranded) and creation is hidden.
- Self-host: no new services or env vars beyond what `ai` and `imports` already need.
  `huriro doctor` gains a check for the whiteboard room size settings.

---

## 18. Stages

Each stage = one or more PRs, flagged, with `bun run verify` green and its exit gate met.

### W1 — Core

- `packages/whiteboard`: schema, ops, geometry, rbush index, strokes, text extraction,
  thumbnail SVG, `upgradeBoard`, convergence fuzz tests.
- Migration `0035` (`page_kind`, `preview_svg`); `page_kind` branches in the collab
  runtime (size and count limits, extraction, thumbnails, restore).
- Board create API and the Docs "New → Whiteboard" entry; board screen route switching.
- Pixi renderer (static, interaction and presence layers), select, hand, shape, sticky,
  text (TipTap overlay), pen, eraser, transform handles, per-user undo/redo, cursors,
  selections, offline, read-only switching, SVG fallback.
- ADR plus plan section, AGENTS.md entries, dependency-cruiser rules.
- **Exit gate:** convergence fuzz green; 60 fps at 5k elements; crash-safety test (kill -9
  of realtime keeps edits) passes for boards.

### W2 — Pro tooling

- Connectors (bindings, straight/elbow/curve, labels), frames (with frame lock), images,
  snapping and guides, grouping, z-order, minimap, highlighter, laser, follow mode, ~10
  built-in templates plus workspace templates, board comments (migration `0036` part),
  reactions, PNG/SVG export, outline panel and full keyboard map.
- **Exit gate:** 60 fps at 20k; visual regression suite; a11y axe plus a keyboard-only
  walkthrough.

### W3 — Integrations

- Docs `whiteboardEmbed` block, live entity cards plus the cards endpoint, sticky → task
  (single and bulk), search `type:board` plus element deep links, chat channel board tab
  (migration `0036` rest), peek cards, notifications. Optional: mobile view-only.
- **Exit gate:** card visibility deny tests (a private task never shows its title to a
  non-member, including in SVG export); integration tests.

### W4 — Live sessions

- Meeting and huddle board panel, meeting boards, `meeting` entity type, guest read
  tickets (migration `0038` part), voting (migration `0037`), timer, bring everyone to me.
- **Exit gate:** vote-secrecy RLS tests; guest ticket expires at meeting end; soak at 50
  editors + 200 viewers.

### W5 — Intelligence and reach

- AI (generate, cluster, summarize) with private scoped scratch previews and the shared ghost layer for agent/MCP proposals; MCP tools; Mermaid import;
  PDF-HTML export; publish to web viewer; Excalidraw and Miro importers (migration `0038`
  rest); mobile light editing; user guides and generated MCP reference in `apps/docs`.
- **Exit gate:** prompt-injection tests with board payloads; importer golden-file tests;
  30 fps on a mid-range phone.

---

## 19. Documentation deliverables

- `docs/adr/0040-in-house-whiteboard-engine.md`: covers the in-house core, the PixiJS
  renderer, reuse of the `doc_page` room kind, the tldraw license rejection, the
  Excalidraw data-model rejection, and when to revisit MSDF text or a custom WebGL
  backend.
- `docs/plan/28-whiteboards.md`: the canonical plan section (this document condensed,
  with § references); add a revision-log entry in `27-appendix-c-revision-log.md` and a
  roadmap row in `23-roadmap-milestones.md`.
- `packages/whiteboard/AGENTS.md`: owns, never-do and test rules (pure core, no
  Pixi/DOM/React/db). Update the root `AGENTS.md` layout and the `apps/server`,
  `apps/platform`, `packages/db` AGENTS.md files where boards add rules.
- `apps/docs/content/guides/whiteboards/*`: getting started, tools and shortcuts,
  collaboration, meetings and voting, importing, AI. MCP tool pages generated from the
  registry.

---

## 20. Risks

| Risk                                                    | Mitigation                                                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Scope: an in-house engine plus everything in v1 (R31 scope creep) | Strict stage gates and flags; every stage is useful on its own; cut order if a stage slips > 2 weeks: Miro import → AI cluster → PDF export → mobile light edit (keep view-only) |
| Large Y.Docs (freehand-heavy boards)                    | Strokes written once at stroke end and delta-encoded; 40 MB hard limit; element limit; size histogram metrics                           |
| WebGL quirks in WebViews or older GPUs                   | Context-loss recovery, SVG read-only fallback, device matrix in Maestro or manual QA                                          |
| Single `realtime` node limits with 250-person rooms        | Measure in the soak; ADR-0008's existing trigger (sticky routing or sharding) applies                                       |
| Text rasterization cost at 20k stickies                 | Culling, zoomed-out level of detail, texture cache, zoom resolution steps; MSDF stays a later option                                      |
| Entity metadata leaks                                   | Y.Doc stores ids only; per-viewer resolution; deny tests across UI, SVG, PDF and publish                                        |
| Third-party importers change (Miro API)                 | Map everything in normalizers, use golden-file fixtures, and report unsupported items instead of failing          |

---

## 21. To verify during implementation (facts not yet confirmed)

- The newest `pixi.js` v8 release that is at least 7 days old when installing; check
  Pixi's bundle size against the lazy-chunk budget.
- ~~Whether y-indexeddb works inside Expo DOM on iOS and Android, and WebGL2 availability
  in the WebViews we target.~~ Resolved by ADR-0047: mobile uses the native Skia renderer
  and `expo-sqlite` cache; verify the frame budget on target devices.
- That the drizzle `collab_tickets.room_kind` enum matches the SQL CHECK (drizzle lacks
  `mail_draft` today).
- Miro REST API v2 item coverage and rate limits at build time.
- Whether Hocuspocus v4 needs a raised max message size for large initial board syncs.
