# ADR-0047: Native Mobile Docs and Whiteboard Renderers (Skia + Enriched Markdown)

- **Status:** Accepted
- **Date:** 2026-12-24
- **Plan refs:** [whiteboard-plan.md](../plan/whiteboard-plan.md), [mobile-ui-design-plan.md](../plan/mobile-ui-design-plan.md), [18-client-platform-strategy.md](../plan/18-client-platform-strategy.md)
- **Supersedes:** the Expo DOM component decisions for mobile Docs editing (§18) and the mobile whiteboard renderer (whiteboard-plan Q22/§13).

## Context

The mobile app rendered two core surfaces inside Expo DOM (`'use dom'`) WebViews:

1. **Docs editor (`doc-dom-editor.tsx`)** — a bare TipTap instance with browser-default typography, WebView height syncing inside a native `ScrollView`, and no native text selection/accessibility.
2. **Whiteboard (`board-dom-view.tsx`)** — a hand-written Canvas2D subset of the platform renderer. It duplicated geometry/rendering instead of using the shared Pixi renderer, lacked parity (connector routing, snapping, multi-select, live collaboration UI), and persisted board state into the WebView's IndexedDB rather than the native `expo-sqlite` replica tier. Per-pointer updates crossed the WebView bridge.

Both surface a generic mobile WebView feel (latency, gestures, text interaction) instead of native platform behaviour.

## Decision

1. **Docs use native Markdown components (`react-native-enriched-markdown` 1.2.0, MIT):**
   - Reader mode renders with `EnrichedMarkdownText` (`flavor="github"`, LaTeX math, admonitions, tables, task lists, code blocks) styled from Huriro design tokens.
   - Light editing uses `EnrichedMarkdownTextInput` (UITextView / Android EditText), which is uncontrolled and emits Markdown — matching the existing Docs load/save pipeline (`exportDocMarkdown` → `updateDocContent`). In 1.2.0 the input supports headings, bold/italic/underline/strikethrough, lists, links, mentions and images; the native keyboard toolbar reads `onChangeState` for active styles and calls imperative `toggle*` methods.
   - Advanced block editing (suggestion mode, callouts, embeds, tables/task lists/code-block editing) remains a web parity surface; the mobile reader renders what Markdown represents with GFM support.
2. **Whiteboard uses a native Skia renderer (`@shopify/react-native-skia` 2.14.0, MIT):**
   - `apps/mobile/src/components/whiteboard/board-skia-view.tsx` draws from the pure `@huriro/whiteboard` headless core (schema, bounds, shapes, stroke outlines, connector routing, hit testing). The Skia dependency stays in `apps/mobile`, preserving the package boundary (`packages/whiteboard` never imports React/Pixi/DOM).
   - Input uses existing `react-native-gesture-handler` (Pan/Pinch/Tap, stylus `stylusData` pressure) with camera/selection/stroke state in React; inline text editing uses a native `TextInput` modal overlay. Native header, tool dock, style sheet and comments sheet stay unchanged.
   - Offline board state is cached in `expo-sqlite` (`huriro_boards_v1.db`, `board_state_cache`) instead of WebView IndexedDB. Local edits still flow through the existing `applyBoardOps` bridge.
   - No custom Expo native module is added for either surface. Revisit only if a narrow native capability (for example PencilKit ink capture) proves necessary after device profiling.
3. **Web is unchanged:** TipTap v3 + PixiJS v8 remain the platform renderers; the shared headless packages stay the contract.

## Consequences

- **Positive:** native text selection/accessibility/Dynamic Type in Docs; GPU-rendered board with one TS codebase and shared geometry; native gesture/haptic feel; offline state in the app's SQLite tier; removes the WebView runtime and DOM bridge from the two heaviest mobile surfaces.
- **Negative:** two new native dependencies require dev-client/prebuild/EAS rebuilds (no Expo Go); mobile docs light editing does not cover suggestion mode/custom blocks; mobile whiteboard starts with the existing light-editing toolset (pan/zoom, select/move, sticky, pen/highlighter, comment, react, inline text) and adds collaboration parity incrementally; `react-native-enriched-markdown` code highlighting and LaTeX math native assets (~200 MB) are enabled in `apps/mobile/package.json` and restored fail-fast by `apps/mobile/scripts/fetch-enriched-markdown-assets.ts` (invoked via root `postinstall --if-eas` before `pod install`/Gradle on EAS and via `prebuild-*` locally) rather than trusting the third-party `postinstall.mjs` globally under `trustedDependencies` (§19.6).
- **Revisit triggers:** if native Markdown cannot represent an important Docs surface block, keep a targeted web fallback for that block; if Skia frame time misses the mobile budget at target board sizes, profile and consider recording static layers as Skia pictures or a focused native module.
