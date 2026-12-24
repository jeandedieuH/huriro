# Huriro Mobile — Complete UI/UX Redesign & Engineering Blueprint

> **Scope:** `apps/mobile` (iOS & Android phones + adaptive Tablet/Foldable split-view, Expo SDK 58 · React Native 0.88 · Expo Router · Uniwind · `heroui-native`)
> **Status:** Approved Design Blueprint v1.0 · 1 December 2026
> **Plan Refs:** `§2` (Product & Personas), `§9` (Sync & Offline), `§13` (AI Agents & MCP), `§14` (Mail & Shared Inbox), `§15` (Chat & Presence), `§17` (UI/UX System), `§18` (Client Platform Strategy), `advaced-features-plan.md` (`§8.4` Mobile v2), `user-availability-plan.md`, `marketing-pages-design-plan.md` (`§4` 4-tile brand direction), `apps/mobile/AGENTS.md`

---

## Executive Summary

Huriro's mobile client is redesigned from a clean slate ("forget what exists today") around **speed of thought**, **quiet luxury native craft**, and **true V1 + V2 feature parity** for mobile-capable workflows. Starting from the moment a user taps the Huriro icon, every interaction is engineered to feel instantaneous (`<= 1 frame` local optimistic updates backed by `expo-sqlite`), thumb-ergonomic on phones, and effortlessly adaptive on tablets and foldables.

Core pillars of the redesign:

1. **Four Tiles, Four Tabs:** Huriro's four-tile logo maps 1:1 to the four primary bottom tabs — **`Inbox`** · **`Tasks`** · **`Chat`** · **`Docs`** — keeping the bottom dock uncrowded while surfacing workspace switching, universal search, the cyan AI Assistant, user availability, and settings in a sleek top chrome.
2. **Refined Native Craft:** Monochrome-first surfaces (`obsidian` dark / `porcelain` light) from `@huriro/design-tokens`, hairline dividers, `expo-blur` translucent bars/sheets, Huriro crimson reserved strictly for primary actions and active focus, and cool cyan (`--chart-2`, hue `200°`) reserved exclusively for AI and agent moments.
3. **Zero-Friction Entry & Cache-First Boot:** Cold launches for returning users render immediately from `expo-sqlite` in `<= 1 frame` without a blocking spinner. First-time users hit a single Cloud-first Welcome/Auth screen (Apple, Google, Passkey, Email) with a discreet **"Self-hosted server?"** URL + QR scanner switcher — no marketing carousel.
4. **Tiered V1 + V2 Mobile Parity:** Full mobile workflows for Personal Triage & Agent Approvals, Front/Superhuman-grade Shared & Personal Mail, Linear-grade Tasks (My Work, Triage Deck, List, Snap-Board, Week Calendar), Slack-fast Chat (Threads, Later, Drafts, Canvas, Voice Notes, Scheduled Send, optional Audio Huddles), Notion-grade Reader-First Docs (TipTap/Yjs + native keyboard toolbar + Suggestion Mode), and **100% Native Structured Databases** — while heavy desktop-only admin/builders and billing checkout stay cleanly summarized with a **"Continue on web"** handoff.

---

## 1. Goals, Non-Goals & Mobile Craft Principles

### 1.1 Design & Product Goals

| #      | Goal                                   | Target / Measurement                                                                                                                                                          |
| :----- | :------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **G1** | **Instantaneous cache-first boot**     | Returning users see cached workspace content in `<= 1 frame` after splash (`<= 400 ms` total cold start to readable UI; zero centered spinner over blank screen).             |
| **G2** | **One-handed thumb velocity**          | All primary navigation, quick capture (`+`), triage actions, and bottom-sheet pickers sit within the lower 45% thumb zone on phones.                                          |
| **G3** | **Full mobile-capable V1 + V2 parity** | Every daily workflow across Inbox/Mail, Tasks, Chat, Docs/Databases, Availability, Search, and AI Approvals works offline-capable on mobile.                                  |
| **G4** | **Monorepo code-sharing discipline**   | Preserve `>= 60%` shared TypeScript client logic in `packages/*` (`check:shared-code`) while keeping the navigation shell, gestures, and native pickers 100% platform-native. |
| **G5** | **Accessible, localized, calm**        | Strict WCAG 2.2 AA (`>= 44x44 pt` touch targets, button alternatives for every swipe/drag), full EN/FR/RW Lingui i18n with RTL-safe logical styles, and three contrast tiers. |

### 1.2 Explicit Non-Goals & Hard Boundaries

- **No mobile billing checkout or IAP:** Per `apps/mobile/AGENTS.md` and `ADR-0024`, billing and checkout (Polar + IremboPay) are strictly **web-only**. Mobile displays a read-only plan/usage summary in Workspace Settings with a **"Manage on web"** link.
- **No desktop-only visual builders on phones:** Visual node-based Automation Graph builders, SAML/SCIM enterprise directory configuration wizards, bulk CSV/Linear/Jira/Slack import mappers, and full multi-week Gantt dependency editors remain web/desktop workflows; mobile surfaces clean read-only status/summaries + deep-link handoff to web.
- **No `expo-sqlite` / `expo-secure-store` invariant violations:** Tokens stay exclusively in `expo-secure-store`; local replica & mutation outbox stay in `expo-sqlite` via `@huriro/sync-client`; push notifications carry hint payloads only (`notificationId`, `entityType`, `entityId`, `deepLink`).
- **No banned UX antipatterns (`§17.15`):** Zero spinner-over-blank-page, zero modal for primary navigation, zero drag/swipe-only interactions without button fallbacks, zero color-only status indicators, and zero emoji used as structural UI icons.

### 1.3 Mobile Craft Principles

1. **Reader-first, intent-to-edit:** Never pop the soft keyboard unexpectedly when opening a Doc, Mail thread, or Task. Tap into content or tap `Edit` when ready to type.
2. **Sheets over nested routes for quick mutations:** Changing a task status, snoozing a thread, picking an assignee, or adjusting availability uses a crisp spring bottom sheet rather than pushing a full screen.
3. **Invisible sync when healthy:** Show zero persistent "Connected" badges. Surface sync status only when offline, syncing a backlog, or resolving a field-level conflict.
4. **Every gesture has a tactile and accessible twin:** Swipe gestures fire calibrated haptics and always mirror an explicit button/menu action for accessibility (`WCAG 2.5.7`).

---

## 2. Visual Design System, Tokens & OS Adaptation

### 2.1 Aesthetic Direction: "Refined Native Craft"

Huriro Mobile mirrors the "quiet luxury" identity defined in `marketing-pages-design-plan.md` (`§4.2`) and `§17.4`:

- **Monochrome-first surfaces:** High-craft neutral canvases — crisp porcelain (`oklch(0.98 0.002 265)`) in light mode, deep obsidian (`oklch(0.165 0.004 265)`) in dark mode — with layered cards (`--surface`, `--surface-secondary`, `--surface-tertiary`) separated by crisp `1px` (hairline `StyleSheet.hairlineWidth` on high-DPI displays) borders (`--border`).
- **Crimson as intentional light:** Huriro Brand Crimson (`oklch(0.575 0.215 12.21)` light / `oklch(0.72 0.17 12.21)` dark) is reserved strictly for primary CTAs, active navigation focus, unread mention emphasis, and selected states — never large decorative backgrounds.
- **Cyan exclusively for AI & Agents:** Cool cyan (`--chart-2`, `oklch(0.65 0.18 200)` light / `oklch(0.70 0.16 200)` dark) is **strictly reserved** for AI Assistant triggers (`✨`), streamed AI answers, AI-drafted reply chips, and Agent Approval (`R1/R2`) cards.
- **Four-tile geometric DNA:** Subtle 4-tile mark (`-12°` skew, `12px` radius) appears on the animated launch splash, empty-workspace setup headers, and the active-pillar indicator.

### 2.2 Semantic Token Mapping (`@huriro/design-tokens`)

All mobile styles consume compiled tokens from `packages/design-tokens/dist/uniwind/theme.css` and `packages/design-tokens/dist/rn/theme.ts` — never raw hex/OKLCH literals in screen components.

| Semantic Role             | Token Name                                     | Light Value                  | Dark Value                   | Usage                                       |
| :------------------------ | :--------------------------------------------- | :--------------------------- | :--------------------------- | :------------------------------------------ |
| **App Canvas**            | `--background`                                 | `oklch(0.98 0.002 265)`      | `oklch(0.165 0.004 265)`     | Screen background                           |
| **Elevated Card / Sheet** | `--surface` / `--card`                         | `oklch(1 0 0)`               | `oklch(0.195 0.005 265)`     | Cards, rows, bottom sheets                  |
| **Grouped Well / Pill**   | `--surface-secondary`                          | `oklch(0.96 0.003 265)`      | `oklch(0.235 0.006 265)`     | Property pills, segmented well, input wells |
| **Primary Ink**           | `--foreground`                                 | `oklch(0.24 0.01 265)`       | `oklch(0.96 0.003 265)`      | Headings, primary labels, body text         |
| **Secondary Ink**         | `--muted-foreground`                           | `oklch(0.45 0.01 265)`       | `oklch(0.72 0.006 265)`      | Subtitles, metadata, timestamps             |
| **Tertiary Ink**          | `--ink-tertiary`                               | `oklch(0.58 0.01 265)`       | `oklch(0.65 0.006 265)`      | Placeholders, subtle hints                  |
| **Primary Brand Accent**  | `--primary`                                    | `oklch(0.575 0.215 12.21)`   | `oklch(0.6656 / 0.72 12.21)` | Primary buttons, active focus, FAB          |
| **AI / Agent Spark**      | `--chart-2`                                    | `oklch(0.65 0.18 200)`       | `oklch(0.70 0.16 200)`       | AI Assistant, Agent Approval border/badge   |
| **Hairline Border**       | `--border` / `--separator`                     | `oklch(0.92 0.005 265)`      | `oklch(0.265 0.006 265)`     | 1px / hairline list & card dividers         |
| **Semantic Statuses**     | `--success`, `--warning`, `--danger`, `--info` | `150°`, `80°`, `27°`, `240°` | High-legibility dark remap   | Always paired with icon + text              |

**Three Contrast Tiers (`§17.4`):** Settings exposes `Standard` (default), `High`, and `Maximum` contrast token overrides so mobile achieves WCAG 2.2 AAA readability in bright outdoor conditions without sacrificing layout geometry.

### 2.3 Typography, Tabular Numerals & Spacing

- **Font Pairing:** Variable sans (`Inter` / system UI fallback on native) for UI & prose; system monospace (`SFMono-Regular` / `Menlo` / `Roboto Mono`) for task keys (`ENG-142`), code blocks, slash commands, and server URLs.
- **Scale (`core.json`):** `xs` 12 px · `sm` 13 px · `base` 14 px · `md` 16 px · `lg` 20 px · `xl` 24 px · `2xl` 32 px. Line height `1.25` for dense UI labels, `1.5` for prose reading.
- **Tabular Figures (`tabular-nums`):** Mandatory on every unread badge, task ID (`ENG-142`), SLA countdown (`14m left`), cycle progress (`18/24`), and relative timestamp so numbers never jitter during live updates.
- **4 pt Spatial Grid & Density:** Base unit `4 pt`; padding scale `4 / 8 / 12 / 16 / 24 / 32`. User-selectable density (`Comfortable` 48–56 pt rows vs. `Compact` 44 pt minimum touch rows — never smaller than 44 pt height on mobile).

### 2.4 Motion & Haptic Grammar

- **Performance Guard:** Animate strictly `transform` and `opacity` on the UI thread via Reanimated 4 worklets (`120 ms` micro press, `180 ms` standard popover/tab, `240 ms` large sheet/drawer; exit duration `~65%` of enter).
- **Interruptible Spring Physics:** Bottom sheets, triage cards, and board drags cancel mid-flight if touched again.
- **Reduced Motion:** When OS `AccessibilityInfo.isReduceMotionEnabled` is true, disable card morphs, swipe spring overshoot, and hero tile animations — replace with `100 ms` opacity cross-fades.
- **Haptic Vocabulary (`expo-haptics`):**
  - `Selection`: Tab switch, property pill tap, filter toggle, board column snap.
  - `ImpactLight`: Message send, emoji reaction toggle, triage swipe threshold crossed.
  - `ImpactMedium`: Long-press multi-select entry, hold-to-record voice note lock, drag-and-drop pickup.
  - `NotificationSuccess / Warning`: Agent R2 approval confirmed, outbox conflict alert, destructive undo prompt.
  - **Rule:** Never fire haptics during passive scroll.

### 2.5 OS-Idiomatic Adaptation Matrix

| Surface / Pattern  | iOS (iOS 18+ / Liquid Glass Ready)                                                                             | Android (Material 3 / API 34+)                                                                           | Tablet / Foldable (`>= 768 pt`)                                                                    |
| :----------------- | :------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- |
| **Bottom Tab Bar** | Native translucent capsule/blur bar (`expo-blur`), floating subtle pill highlight, crisp SF-style stroke icons | Edge-to-edge M3 Navigation Bar (`80 dp` incl. gesture inset), active tonal pill indicator                | Replaced by a **`72 pt` left Navigation Rail** (`4 tiles + Workspace + Search/AI + Avatar`)        |
| **Headers & Back** | Translucent blur header (`largeTitle` collapse on top-level lists), native swipe-from-left-edge pop            | Edge-to-edge flat tinted header with hairline scroll shadow, **Predictive Back gesture** honored         | Split-pane header per column; zero full-screen push for list items                                 |
| **Sheets & Menus** | `@gorhom/bottom-sheet` spring detents + native `UIMenu` long-press context menus with preview                  | Material rounded bottom sheets (`28 dp` top radius) + native M3 context/popup menus + system share sheet | Anchored Popovers / Side Inspector Sheets (`380 pt` max width) instead of full-width bottom sheets |
| **Biometrics**     | Face ID / Touch ID (`expo-local-authentication`)                                                               | BiometricPrompt (Fingerprint / Face Unlock)                                                              | OS-native Biometric Prompt                                                                         |

---

## 3. End-to-End Entry Journey (App Icon → Workspace)

### 3.1 Launch & Authentication Flow

```mermaid
flowchart TD
    Tap["User Taps Huriro Icon"] --> Splash["4-Tile Animated Splash (250ms max)"]
    Splash --> CheckSession{"SecureStore Session?"}
    CheckSession -- "Yes (Valid)" --> BioCheck{"Biometric Lock Enabled?"}
    BioCheck -- "Yes" --> PromptBio["FaceID / Biometric Gate"]
    PromptBio -- "Pass" --> BootCache
    BioCheck -- "No" --> BootCache["Read expo-sqlite Cache (<= 1 frame)"]
    BootCache --> RouteTarget{"Deep Link / Push Hint?"}
    RouteTarget -- "Yes" --> SwitchWS["Verify & Switch Workspace -> Target Entity"]
    RouteTarget -- "No" --> RestoreCtx["Restore Last Tab, Scope & Scroll"]
    CheckSession -- "No" --> Welcome["Single Welcome & Auth Screen (Cloud Default)"]
    Welcome --> AuthMethod{"Auth Method"}
    AuthMethod -- "Cloud" --> OAuthPasskey["Apple / Google / Passkey / Email + 2FA"]
    AuthMethod -- "Self-Hosted Pill" --> ServerSheet["Server URL Input or QR Scan + /health Check"]
    ServerSheet --> OAuthPasskey
    OAuthPasskey --> WSCheck{"Workspaces Found?"}
    WSCheck -- "0 Workspaces" --> CreateWS["2-Step Workspace Creator (Name -> Starter)"]
    WSCheck -- "1 Workspace" --> SyncBoot["Bootstrap SQLite Replica -> Inbox For Me"]
    WSCheck -- "2+ Workspaces" --> PickWS["Workspace Picker Sheet -> Inbox For Me"]
```

### 3.2 First-Launch & Auth Screen Details

1. **Splash (`app/index.tsx`):** Displays Huriro's four skewed tiles centered on `--background`. Never holds for network requests; immediately resolves `MobileAuthStore` from `expo-secure-store` and opens either the cache-backed app shell or the Welcome screen.
2. **Welcome / Auth Screen (`app/(auth)/sign-in.tsx`) — No Carousel:**
   - **Top:** Huriro 4-tile mark, crisp wordmark, and single-line value proposition (_"Tasks, docs, chat, and mail — local-first."_).
   - **Primary Stack (Thumb Zone):**
     - `Continue with Apple` (iOS primary, high-contrast button)
     - `Continue with Google`
     - `Sign in with Passkey` (WebAuthn / native passkey sheet, WCAG 3.3.8 compliant)
     - `Continue with email` (expands inline email + magic link / password + TOTP 2FA step without leaving the screen)
   - **Discreet Server Target Pill (Bottom):** `"Connected to Huriro Cloud · Use self-hosted server"` → opens a bottom sheet with:
     - **Server URL field** (`https://huriro.company.com`) with live `/api/v1/health` probe (green check: server version + TLS verified + auth methods supported, or clear actionable error).
     - **Scan QR Code (`expo-camera`)**: Users can scan a pairing QR generated in Web `Settings → Mobile` to prefill server URL + invite/device token in one step.
   - **Invite Link Auto-Capture:** If opened via `huriro://invite/<token>` or `https://.../invite/<token>`, the Welcome screen displays a warm invite banner (`"Join Acme Engineering — invited by @sam"`) above the auth stack and joins automatically post-auth.

```text
┌─────────────────────────────────────┐
│                                     │
│           [ 4-Tile Mark ]           │
│               Huriro                │
│   One local-first workspace for     │
│   tasks, docs, chat, and mail.      │
│                                     │
│                                     │
│  ┌───────────────────────────────┐  │
│  │    Continue with Apple       │  │
│  └───────────────────────────────┘  │
│  ┌───────────────────────────────┐  │
│  │  G  Continue with Google      │  │
│  └───────────────────────────────┘  │
│  ┌───────────────────────────────┐  │
│  │  🔑 Sign in with Passkey      │  │
│  └───────────────────────────────┘  │
│     Continue with email & password  │
│                                     │
│  ─────────────────────────────────  │
│  ☁ Huriro Cloud · Self-hosted? ▾    │
└─────────────────────────────────────┘
```

3. **Workspace Selection & Creation (`pick-workspace.tsx` / `create-workspace.tsx`):**
   - **0 Workspaces:** Sleek 2-step creator: `Workspace name + slug` → `Choose starter template (Engineering · Product · Support · Blank)` → creates workspace via API and lands on `Inbox → For Me` with a dismissible 4-item onboarding strip.
   - **1 Workspace:** Skips picker automatically and starts `HuriroSyncEngine` hydration while rendering cached/skeleton shell.
   - **2+ Workspaces:** Clean sheet/screen listing workspaces across all connected servers (Cloud + Self-Hosted), showing workspace icon, server badge, and unread badge.

---

## 4. Root App Shell, Chrome & Adaptive Tablet Layout

### 4.1 Information Architecture & Navigation Graph

```mermaid
flowchart LR
    Top["Top Chrome: Workspace Pill | Search + Cyan AI | Avatar & Availability"]
    FAB["Contextual + FAB (Tap: Pillar Create | Long-Press: Quick Capture)"]
    subgraph Tabs["4 Bottom Tabs (Phone) / Left Rail (Tablet)"]
        T1["Inbox: For Me (Triage Deck + Approvals) | Mail"]
        T2["Tasks: My Work | Triage | Projects | Cycle | Initiatives"]
        T3["Chat: Unreads | Threads/Later/Drafts | Channels & DMs"]
        T4["Docs: Recents/Favs | Teamspaces/Tree | Native Databases"]
    end
    Sheets["Global Sheets: Search | AI Assistant | Availability & Settings | Outbox/Conflicts"]
    Top --> Sheets
    Tabs --> Top
    FAB --> Sheets
```

### 4.2 Phone App Shell Layout

```text
┌─────────────────────────────────────────┐
│ [A] Acme Eng ▾        🔍  ✨  [Avatar🟢]│  <- Translucent Top Bar (52pt + safe area)
├─────────────────────────────────────────┤
│ (Optional slim pill: Offline · 3 pend.) │  <- Only visible when offline/syncing/conflict
├─────────────────────────────────────────┤
│                                         │
│                                         │
│       Active Pillar Content View        │
│    (Virtualized FlashList / Board /     │
│        Reader / Chat Timeline)          │
│                                         │
│                                         │
│                                   ┌───┐ │
│                                   │ + │ │  <- Scroll-aware Contextual FAB (56x56pt)
│                                   └───┘ │     (Auto-hides on scroll down)
├─────────────────────────────────────────┤
│  📥Inbox     ☑Tasks    💬Chat    📄Docs │  <- Translucent 4-Tab Dock + Tabular Badges
│    (4)        (2)       (12)            │
└─────────────────────────────────────────┘
```

**Global Chrome Mechanics:**

- **Workspace Switcher Pill (Top-Left):** Shows workspace monogram/avatar + workspace name + chevron. Tapping opens the **Workspace & Server Switcher Sheet** showing all workspaces grouped by server (`Huriro Cloud`, `git.internal.acme`), unread counts per workspace, `Create workspace`, `Join via invite/QR`, and `Add self-hosted server`.
- **Search (`🔍`) & Cyan AI Spark (`✨`):** Always 1 tap away in the top bar. Search opens the local-first Command & Search Sheet; AI Spark opens the context-aware Workspace Assistant Sheet.
- **User Avatar + Availability Dot (Top-Right):** Displays live effective availability (`green` active, `amber` away, `crimson moon` DND, `purple plane` OOO). Tapping opens the **Account, Availability & Settings Sheet**.
- **Contextual `+` FAB:**
  - _Single tap:_ Creates in active pillar (`New Task` on Tasks, `New Email / Note` on Inbox, `New Message / Channel` on Chat, `New Doc / Database` on Docs).
  - _Long-press (with `ImpactMedium` haptic):_ Opens the **Universal Quick Capture Sheet** with 6 thumb-sized tiles: `Create Task` · `New Doc` · `Send Message` · `Compose Mail` · `Record Voice Note` · `Ask Huriro AI`.
  - _Scroll behavior:_ Smoothly translates down + fades out on scroll down; snaps back on scroll up or reaching bottom.
- **Persistent Mini-Bars (Above Tab Bar):**
  - **Audio Huddle Mini-Bar** (only when user joins an optional LiveKit Huddle): shows channel name, pulsing speaker wave, Mute toggle, Leave button, tap to expand Huddle room.
  - **Voice Note Mini-Player** (when listening to an async voice clip while browsing): play/pause, `1x/1.5x/2x` speed, scrub bar, close.

### 4.3 Adaptive Tablet & Foldable Split-View (`width >= 768 pt`)

On iPad, Android tablets, and unfolded foldables (e.g., Galaxy Z Fold), the shell automatically adapts without a separate codebase:

- **Left Navigation Rail (`72 pt`):** Huriro 4-tile mark at top → 4 Pillar icons with badges → Search & AI triggers → Workspace switcher & Avatar at bottom.
- **Master Column (`320–360 pt`):** Houses the active pillar's list (Inbox feed, Tasks My Work/List, Chat workspace list, or Docs page tree).
- **Detail / Canvas Column (Flexible `1fr`):** Displays the selected Task Detail, Mail Thread + inline Contact sidebar, Chat Room + right-side Thread drawer, TipTap Doc Editor, or full **Table View** for Structured Databases.

```text
┌────┬──────────────────────┬───────────────────────────────────────────┐
│ ❖  │ Inbox  [For Me|Mail] │ ENG-142 · Fix token refresh race          │
│────│──────────────────────│───────────────────────────────────────────│
│ 📥 │ • @sam mentioned you │ [In Progress] [High] [@you] [v2.1]        │
│ ☑  │ • ✨ Agent R2: Link  │                                           │
│ 💬 │   PR #482 -> ENG-142 │ Description (Reader / Tap to Edit)...     │
│ 📄 │ • Mail: Billing Q... │                                           │
│    │                      │ Sub-tasks (2/3) ▸                        │
│────│                      │ Linked Mail (1) ▸                         │
│ 🔍 │                      │ ───────────────────────────────────────── │
│ ✨ │                      │ Activity & Comments...                    │
│ 👤 │                      │ [ Reply or @mention...              Send ]│
└────┴──────────────────────┴───────────────────────────────────────────┘
```

---

## 5. Pillar-by-Pillar Experience Design

### 5.1 Pillar 1 — `Inbox` (Personal Triage & Shared Mail)

**Core Rule (`§17.2`):** Personal triage and customer email are **never mixed into one noisy list**. Top segmented control toggles **`For Me`** and **`Mail`**. If the user has zero mail inbox memberships or personal mail accounts connected, the `Mail` segment is hidden automatically and `Inbox` renders cleanly as `For Me`.

#### A. `For Me` (Personal Triage & Agent Approvals)

- **Filter Chips:** `All` · `Unread` · `Mentions` · `Assigned` · `Approvals` (with cyan counter badge when R2 approvals await).
- **Rich Feed Rows:** Crisp left-border/icon type indicator (Task assignment, Doc comment, Chat mention, Mail assignment, or Cyan **Agent R2 Approval Card**).
- **Inline Agent Approval Cards (Cyan `--chart-2` Border Accent):**
  - Displays Agent avatar + `Agent` badge + `"on behalf of @sam"`, action summary (`"Update 3 tasks in Mobile v2 to Ready"`), and expandable **diff preview** (`Status: Triage -> Ready`).
  - Direct thumb buttons: **`Approve`** (crimson/cyan confirmation, optional biometric check for sensitive scopes) · **`Reject`** (with optional reason sheet) · **`Inspect`**.
- **Row Swipe Gestures (+ Context Menu Fallback):**
  - Swipe right → **Mark Done / Archive** (`ImpactLight` haptic).
  - Swipe left → **Snooze** (opens quick presets: `Later today · Tomorrow 9am · Next week · Pick date`).
- **Triage Deck Mode (`Deck` pill in header):**
  - Full-screen stacked card view for rapid zero-inbox clearing:
    - Drag card **Right** = Mark Done / Accept.
    - Drag card **Left** = Snooze.
    - Drag card **Down** = Skip to bottom of queue.
    - **Accessible Action Bar** anchored below card (`Snooze` · `Skip` · `Open` · `Done`) so drag is never the only path (`WCAG 2.5.7`).

#### B. `Mail` (Front / Missive / Superhuman-Grade Mobile Inbox)

- **Inbox & Split-Inbox Bar:** Horizontal selector for `All Mail` · `Support` · `Sales` · `Personal (Private)` + status filter pills (`Open · Assigned · Snoozed · Done`).
- **Conversation List Rows:** Sender/subject, snippet preview, SLA countdown pill (tabular `18m` in amber/crimson when nearing breach), assignee avatar (with live availability dot), tag chips, and **Draft Collaboration badge** (`"2 editing draft"`).
- **Mail Thread Reader (`app/mail/[conversationId].tsx`):**
  - **Header:** Subject, status pill (`Open`/`Closed`), Assignee pill (triggers Assignee Picker with OOO delegate warnings), Tag pills, SLA countdown, and overflow menu (`Move inbox · Merge · Snooze · Follow-up reminder · Print/Share`).
  - **Security & Trust Pill:** Compact `SPF/DKIM/DMARC` pass/warn badge on external messages.
  - **Message Cards:** Sandboxed HTML rendering with automatic dark-mode contrast adaptation, collapsible quoted replies, and safe image-blocking toggle for untrusted senders.
  - **Internal Notes:** Visually distinct warm-tinted cards inside the same timeline (`Internal Note · Visible to team only`) with `@mentions`.
  - **Collision Detection:** Live avatar strip at the bottom/top when another teammate is currently viewing or typing a reply (`"@lena is replying..."`).
  - **Collaborative Yjs Drafts & Approval Gate:**
    - Expanding the bottom Reply bar connects to the Hocuspocus/Yjs draft room (`mail_draft:<ws>:<id>`), displaying co-editor avatars.
    - **Draft Review Banner:** Shows `"Draft pending review by @alex"` with 1-tap `Request Review` / `Approve Draft` / `Send` actions.
  - **Power Reply Toolbar (Above Keyboard):**
    - **`;Snippets`:** Searchable canned template picker with automatic `{{contact.name}}` merge variable preview.
    - **Macros:** One-tap multi-step macros (e.g., _"Send bug ACK + tag `bug` + assign `@eng-triage` + snooze 2d"_).
    - **✨ AI Draft Reply:** Generates a grounded reply citing linked Tasks/Docs into the editable draft (never auto-sends).
    - **Long-press `Send`:** Opens **Schedule Send** (`Tomorrow 8am · Custom time`) + **"Remind if no reply in 3 days"** toggle, plus post-send **5s Undo toast**.
  - **Contextual Action Strip (Top of Thread):**
    - **`Contact & Org` Sheet:** Opens customer profile, organization metadata, recent conversations, and all **linked Huriro Tasks & Docs**.
    - **`Convert to Task` / `Link Task`:** Pre-fills task title, description quote, and customer link in 1 tap; closing the linked task later surfaces an alert back in the thread.
    - **`Route Round-Robin`:** Auto-assigns to next available teammate respecting working hours and OOO.

---

### 5.2 Pillar 2 — `Tasks` (Linear-Class Tasks, Triage & Planning)

#### A. Landing & Scope Navigation

- Opens directly into **`My Work`** (grouped `In Progress` · `Today` · `Triage` · `Assigned to me`), honoring context restoration on returning visits.
- **Scope Switcher Pill (`My Work ▾`):** Opens a crisp Scope Drawer/Sheet containing:
  - `My Work` · `Triage Queue` · `All Workspace Tasks`
  - **Projects** (with lead avatar, health dot `On track / At risk / Off track`, progress ring)
  - **Active & Upcoming Cycles** (with compact **Burnup Sparkline** & scope-creep summary card)
  - **Initiatives & Milestones** (roadmap progress bars & weekly project updates)
  - **Saved Views** (compound filter views synced from web)
- **View Switcher Segmented Pill:** **`List`** (default on phones) · **`Board`** · **`Calendar`**, plus **Filter / Sort / Group** icon buttons.

#### B. Touch-Native Views

1. **List View:**
   - Single-column dense rows (`>= 48 pt` height): Priority icon + Tabular ID (`ENG-142`) + Title + Status badge + Sub-task count (`2/4`) + Assignee avatar.
   - **Swipe Right:** Quick Cycle Status / Complete. **Swipe Left:** Assign / Snooze / Move.
   - **Multi-Select Bulk Bar:** Long-press any row to enter multi-select; bottom floating bulk bar appears (`Status · Assignee · Priority · Labels · Cycle · Delete`).
2. **Board View (Snap-Paging Columns):**
   - Horizontal scroll snapping one status column at a time (`~84%` viewport width so the next column peeks visibly at the right edge).
   - Column header shows status icon, name, WIP limit/count, and `+` quick add.
   - **Haptic Drag & Drop + Accessible Alternative:** Long-press card to drag within or across columns; every card's `•••` menu and long-press sheet also exposes **`Move to column...`** (`WCAG 2.5.7`).
3. **Calendar View:**
   - **Phones:** Interactive 7-day horizontal week strip on top + scrollable daily agenda of tasks by due date / cycle milestones below.
   - **Tablets:** Full month grid with tap-to-inspect day sheet.

#### C. Task Detail Screen (`app/task/[id].tsx`)

```text
┌─────────────────────────────────────────┐
│ ← ENG-142          🔗  ✨Ask AI   •••   │  <- Sticky Header (Share link, AI, Actions)
├─────────────────────────────────────────┤
│ [● In Progress] [▲ High] [@you] [📱v2]  │  <- Horizontal Scroll Property Pills
├─────────────────────────────────────────┤
│ Fix OAuth token refresh race on wake    │  <- Editable Title (Reader-first, no auto-focus)
│                                         │
│ When resuming from iOS background...    │  <- TipTap / Rich Description (Tap to edit)
│                                         │
│ ▸ GitHub PR #482 · ✓ CI Passing         │  <- Git / PR / CI Integration Card
│ ▸ Sub-tasks (2 / 3 done)            +  │  <- Inline Expandable Sub-task List
│ ▸ Linked Entities (2)                +  │  <- Cross-pillar Docs, Mail, Blocked-by
│ ▸ Custom Fields (Severity: Sev-2)       │  <- Typed V2 Custom Fields
│                                         │
│ ── Activity ─────────────────────────── │
│ @sam changed priority to High · 12m     │  <- Chronological Diff + Comments
│ [Agent] Linked PR #482 · 8m             │
│                                         │
├─────────────────────────────────────────┤
│ [ @ Add comment or /attach...   Send ]  │  <- Sticky Keyboard-Safe Composer
└─────────────────────────────────────────┘
```

- **Tapping any Property Pill** opens an instant search-enabled bottom sheet (`StatusPicker`, `PriorityPicker`, `AssigneePicker` with live availability + OOO delegate warning, `LabelPicker`, `CyclePicker`, `MilestonePicker`, `DatePicker`, `EstimatePicker`).
- **Triage Mode Banner:** When viewing an unaccepted Triage task, a sticky bottom bar offers **`Accept`** · **`Duplicate`** · **`Snooze`** · **`Decline`**.

---

### 5.3 Pillar 3 — `Chat` (Slack-Class Messaging, Voice Notes & Optional Huddles)

#### A. Workspace Jump List (`app/(tabs)/chat.tsx`)

1. **Collapsible `Unreads & Mentions` Strip** at top when unread items exist (1-tap jump + `"Mark all read"`).
2. **Horizontal Shortcut Chips:** `Threads` (unread badge) · `Saved for Later` (reminder count) · `Drafts` (synced across web/desktop/mobile) · `Mentions`.
3. **Collapsible Custom Sections:** Mirrors the user's web sidebar sections (`Starred` · `Channels` · `Direct Messages` · custom groups), showing `#`/`🔒` channel icons, live **Presence & Availability dots + custom status emoji** on DMs, and tabular unread counts.
4. **Channel / DM Creation:** `+` opens `New Message / DM` (pick 1–8 people) or `Create Channel` (public/private + description).

#### B. Conversation Room (`app/chat/[channelId].tsx`)

- **Header:** Channel `#name` / DM partner name + live availability status line + quick icons for **Channel Canvas** (📄 opens Yjs channel doc), **Pins & Bookmarks** (📌), and **Audio Huddle** (🎧 shown **only** when server reports `huddlesEnabled`).
- **Reverse-Virtualized `FlashList`:**
  - Grouped messages by author/timestamp; unread divider line (`"New messages"`).
  - **Rich Embedded Previews:** `ENG-142` task status cards (1-tap status check), Doc cards, Mail conversation cards, interactive **Polls** (tap to vote with live animated percentage bars), and cyan **Agent Approval Cards**.
  - **Voice Clips:** Inline waveform bubble with play/pause, duration, speed toggle (`1x / 1.5x / 2x`), and collapsible **auto-transcription** text.
- **Gestures & Message Actions:**
  - **Swipe Right on Message:** Opens **Thread Sheet / Push** immediately with keyboard ready (`"Also send to #channel"` broadcast toggle supported).
  - **Long-Press Message:** Opens native Context Menu + floating Quick Reaction Pill Bar (workspace custom emoji + standard emoji) with: `Reply in Thread` · `Create Task from Message` · `Save for Later (with reminder)` · `Quote / Forward` · `Pin` · `Copy Link` · `Edit / Delete`.
- **Keyboard-Synced Composer:**
  - `@` mentions, `#` channel links, `/` **Slash Commands** (`/task`, `/remind`, `/poll`, `/status`, `/ai`).
  - Formatting toggle (`Bold / Italic / Code / List`), photo/file attachment picker (shows upload progress + quarantine scan state), **Synced Drafts** saved locally every `2 s` and synced across devices.
  - **Voice Note Button (Mic icon when text empty):** Press-and-hold to record with live waveform, slide up to lock hands-free, slide left to cancel; release to preview or send.
  - **Long-Press Send:** Opens **Schedule Send** picker (`Tomorrow 9am · Custom time`).

#### C. Optional LiveKit Audio Huddle

- Strictly conditional on server `HURIRO_HUDDLES_ENABLED=1` capability flag (`advaced-features-plan.md §1.3`).
- Joining starts an audio-first LiveKit room sheet (speaker rings, Mute, Speaker/Bluetooth route, Screen-share viewer if a desktop teammate shares, Leave).
- Swiping down minimizes the huddle into a **persistent floating mini-bar** above the 4-tab bar so the user can view Tasks, Docs, or Chat while talking.

---

### 5.4 Pillar 4 — `Docs` (Reader-First Pages & Native Structured Databases)

#### A. Docs Home & Knowledge Tree (`app/(tabs)/docs.tsx`)

- **Horizontal `Favorites & Recents` Cards:** Quick visual jump cards showing page icon, title, Teamspace label, and verification dot.
- **Teamspaces & Collapsible Page Tree:** Accordion hierarchy with expand/collapse chevrons, sub-page counts, Database grid icons (distinguishing Databases from Docs), and **Wiki Verification Badges** (`Verified` green shield vs. `Needs review` amber clock).

#### B. Reader-First Doc Page (`app/doc/[slug].tsx`)

- **Reader-First Default:** Opens in distraction-free reading mode (keyboard closed, generous `1.5` line height, `<= 72 ch` measure on tablets) displaying:
  - Optional Cover banner, Page Icon, Breadcrumb trail (`Engineering / Mobile / Architecture`), Wiki Verification pill (tap to verify/view expiry), and **Live Collaborator Avatars** from Hocuspocus/Yjs.
  - **Inline Anchored Comments:** Highlighted passages show compact comment pill badges; tapping opens the **Comment Thread Bottom Sheet** (reply, resolve, `@mention`).
  - **Suggestion Mode Diffs:** Inline additions (green) / deletions (strikethrough) can be tapped to **Accept / Reject** or preview author attribution.
- **Seamless Editing Mode:**
  - Tapping the body text or the floating **`Edit`** pill engages the native Markdown editor (`react-native-enriched-markdown`, ADR-0047), styled from the same `--background` / `--foreground` tokens — zero WebView flash. Reader mode uses the native Markdown renderer with GFM tables, task lists, code blocks, admonitions and LaTeX.
  - **Native Keyboard-Docked Editor Toolbar:** Sits cleanly above the soft keyboard via `react-native-keyboard-controller`: **`/` Block Insert** · `H1–H3` · `Checklist` · `Callout` · `Toggle` · `Code` · `Table` · `@Mention` · `Undo/Redo` · `Suggestion Mode Toggle` · `Done`.
  - **Mermaid & KaTeX:** Rendered cleanly inside the reader/editor DOM bridge with pinch-to-zoom modal support for complex diagrams.
- **Page Overflow Sheet (`•••`):** Table of Contents (`TocRail` jump list), **Backlinks & `entity_links` Graph list**, **Version History** (named checkpoints + diff preview + restore), Page Lock toggle, Duplicate, and **Export Markdown**.

#### C. 100% Native Structured Databases (`app/databases/[id].tsx`)

Rendered natively with `FlashList` + `expo-sqlite` scoped hydration (`ScopedSyncManager`) and `@huriro/domain` formula/filter evaluation — **never inside a WebView**:

- **Phone Views:**
  - **`List` (Default):** Compact rows showing primary title + up to 3 pinned properties (Status, Owner, Date/Formula).
  - **`Board`:** Snap-paging columns grouped by Select / Status / Person property.
  - **`Gallery / Card`:** Clean 1–2 column visual cards showing cover/media property + key badges.
- **Tablet / Landscape Extra View:** Full virtualized **`Table`** grid with sticky primary column and horizontal property columns.
- **Filter & Sort Sheets:** Multi-condition `FilterExpr` builder (`Where Status is Not Done AND Owner is Me`) powered by `@huriro/domain`.
- **Native 16-Type Record Property Sheet:** Tapping a row opens the Record Sheet with native editors for Text, Number, Select, Multi-Select, Status, Date/Range, Person (with availability dot), Checkbox, URL, Email, Phone, Files, **Relations** (searchable linked records/tasks), and read-only **Formulas & Rollups** — plus **`Open Page`** to edit the row's underlying collaborative `doc_page`.

---

## 6. Cross-Cutting Superpowers

### 6.1 Universal Search & Command Sheet (`🔍`)

- **Instant Local-First Results:** Opens in `< 100 ms` with keyboard focused; queries `expo-sqlite` FTS index immediately while streaming server hybrid FTS + `pgvector` semantic matches when online.
- **Empty Query State:** Recent items (across all 4 pillars) + contextual Quick Actions (`Create task`, `New doc`, `Set DND 1h`, `Open Triage Deck`).
- **Typed Filter Pills & Operators:** `All` · `Tasks` · `Docs` · `Chat` · `Mail` · `People`, plus full query DSL support (`in:mobile`, `is:open`, `from:@sam`, `@`, `#`, `>actions`) parsed by `packages/domain/src/search-query.ts`.
- **AI Bridge Row:** Persistent bottom/top action `"✨ Ask Huriro AI about '<query>'"` hands the exact query straight into the AI Assistant Sheet.

### 6.2 Workspace AI Assistant Sheet (`✨` Cyan)

- **Visual Signature:** Subtle cyan `--chart-2` header glow and spark badge; visually distinct from deterministic search.
- **Context Awareness:** Reads the active screen context automatically (`"Currently viewing ENG-142"` or `"#mobile-dev"`) and offers 1-tap contextual prompt chips (`Summarize thread`, `Extract action items`, `Draft customer reply`, `Find related docs`).
- **Grounded Streaming Responses:**
  - Streams tokens smoothly without stealing scroll/focus while reading.
  - **Clickable Citations:** Inline `[1] ENG-142`, `[2] Auth Spec` pills jump directly to the cited entity.
  - **Collapsible Tool-Call Trace:** Shows exact read/search tool calls executed by the agent (`search_tasks`, `read_doc`).
  - **Inline R1/R2 Approval Cards:** If the assistant proposes a write (creating tasks, updating status, drafting mail), it renders an interactive diff Approval Card requiring explicit 1-tap **`Approve`** before mutating state (`§13.5`).

### 6.3 Shared User Availability, Live Presence & OOO

Directly implements `user-availability-plan.md` on mobile:

- **1-Tap Availability Card (Top of Avatar Sheet):**
  - Quick state pills: `Active` · `Busy` · `DND (30m / 1h / Until tomorrow)`.
  - **Custom Status:** Emoji picker + status text + auto-expiry (`1h`, `4h`, `Today`, `This week`, `Custom`).
  - **Working Hours & Scheduled OOO:** Configure weekly hours + timezone, and create/edit **OOO Windows** with start/end dates and an **OOO Delegate** teammate.
- **Live Accessible Status Dots:** Every avatar across Chat, Tasks, Docs, and Mail displays `resolveEffectiveAvailability()` (`online` green dot, `away` amber dot, `dnd` crimson moon, `ooo` purple plane) with localized screen-reader labels (never color-only).
- **Teammate Peek Card:** Tapping any user's avatar anywhere opens a compact sheet showing their local time, custom status, working hours, OOO return date & delegate, and quick actions (`Message DM`, `View assigned tasks`).
- **Assignment Warning Banner:** Inside Task/Mail Assignee Pickers, selecting an OOO or off-hours user shows a non-blocking amber banner (`"@sam is OOO until Mon · Delegate: @alex"`) with a 1-tap **`Assign to @alex instead`** action.

### 6.4 Offline-First Sync, Outbox & Conflict Resolver

- **Healthy State:** Zero banner, zero persistent green indicator. Sync happens silently via `HuriroSyncEngine` + WebSocket `{ t: "cursor" }` signals on foreground and push hints.
- **Offline / Backlog Pill:** When offline or flushing mutations, a slim `28 pt` non-blocking pill appears cleanly beneath the Top Chrome (`"Offline · 3 changes pending"` or `"Syncing 3 changes..."`).
- **Per-Item Pending State:** Optimistically created/edited tasks, comments, mail notes, and chat messages render immediately (`<= 1 frame`) with a subtle dashed clock/pending badge until acknowledged.
- **Outbox & Sync Inspector Sheet (Tap the pill):**
  - Lists every queued mutation with timestamp, target entity, and retry count.
  - Offers **`Sync now`**, **`Retry failed`**, and **`Discard change`** (with confirmation).
- **Field-Level Conflict Resolver Sheet:**
  - When a `409` / revision conflict occurs (`§9.5`), an amber **`1 sync conflict`** pill surfaces cleanly.
  - Tapping opens a side-by-side comparison card per conflicting field (`Your device` vs. `Server value` + author) with explicit **`Keep Mine`** · **`Keep Server`** · **`Copy Mine`** actions so offline work is never silently overwritten.

### 6.5 Actionable Push Notifications, Deep Links & OS Bridges

- **Security Contract (`apps/mobile/AGENTS.md`):** Remote push payloads contain **hints only** (`notificationId`, `workspaceId`, `entityType`, `entityId`, `deepLink`). The app verifies session + workspace context (switching workspaces seamlessly if needed) and fetches entity details over authenticated TLS.
- **Interactive Push Categories:**
  - **Chat Message:** Inline `Reply` text action + `Mark as read`.
  - **Inbox / Mail:** `Mark read` + `Snooze 1h`.
  - **Agent R2 Approval:** `Inspect` (deep-links to Approval Card) + `Approve` (explicitly triggers biometric `LocalAuthentication` prompt before firing the write API).
- **Universal & Custom Deep Links (`deep-links.ts`):** Expanded to handle `huriro://` and `https://` for `/inbox`, `/task/:id`, `/chat/:channelId`, `/doc/:slug`, `/databases/:id`, `/mail/:conversationId`, `/invite/:token`, and `/ai`.
- **Phased OS Integrations (Phase 3):**
  - **Home Icon Quick Actions:** Long-press Huriro icon → `New Task`, `Search`, `Record Voice Note`, `Toggle DND`.
  - **OS Share Sheet Extension:** Share URLs, screenshots, PDFs, or text snippets from Safari/Chrome/other apps directly into Huriro as a **New Task**, **Doc Clip**, or **Chat Message** (queued into `expo-sqlite` outbox if offline).
  - **Home Screen Widgets (iOS WidgetKit / Android Glance):** `My Work Today` (top 3 priority tasks) and `Inbox & Approvals` count widget reading sanitized local replica snapshots.

### 6.6 Settings, Multi-Server, Biometrics & Web-Only Billing

Accessed from **Avatar Sheet → Settings**, cleanly separated into **Personal** and **Workspace** sections:

| Group         | Screen / Sheet                  | Capabilities                                                                                                                                            |
| :------------ | :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Personal**  | **Profile & Availability**      | Avatar, display name, timezone, 1-tap status, DND, working hours, scheduled OOO + delegate.                                                             |
| **Personal**  | **Notifications & Quiet Hours** | Per-workspace mute, push categories (mentions, assigned, approvals, mail), quiet hours schedule, active push devices list.                              |
| **Personal**  | **Appearance & Accessibility**  | Theme (`System` / `Light` / `Dark`), Contrast (`Standard` / `High` / `Maximum`), Density (`Comfortable` / `Compact`), Reduce Motion override.           |
| **Personal**  | **Language & Region**           | `English`, `Français`, `Kinyarwanda` (Lingui catalogs + `Intl` formatting; full RTL logical CSS/Uniwind support ready).                                 |
| **Personal**  | **Security & Biometrics**       | Biometric App Lock toggle (`Face ID / Touch ID / BiometricPrompt`, lock timeout `Immediate / 1m / 5m`), Passkeys & active sessions list, sign out.      |
| **Personal**  | **Offline Storage & Sync**      | Local `expo-sqlite` replica size, media cache size, `Sync now`, `Prune old cache`, `Clear local replica`.                                               |
| **Workspace** | **Members, Roles & Invites**    | Member directory with availability, invite via email/link/QR code, role viewer/editor (for permitted roles).                                            |
| **Workspace** | **Mailboxes, Tags & Routing**   | Read/manage mail tags, snippets, macros, and view connected mailbox health (full OAuth mailbox linking hands off to web if required).                   |
| **Workspace** | **Agents & Automations**        | View active workspace agents, MCP status, recent agent runs, and **read-only Automation rules summary** (`"Edit visual graph on web"`).                 |
| **Workspace** | **Billing & Plan (Read-Only)**  | Shows current plan & usage counts only — **never initiates checkout or IAP**, with a `"Manage billing on web"` external link (`apps/mobile/AGENTS.md`). |

---

## 7. Complete Feature Matrix & System States Contract

### 7.1 Mobile Feature Matrix (V1 + V2)

| Domain                      | Full Native Mobile Experience                                                                                                                                                                                                                                                                                                                          | Clean Read-Only / Web Handoff                                                                           |
| :-------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| **Auth & Tenancy**          | Cloud Apple/Google/Passkey/Email + 2FA, Self-Hosted URL + QR scan, Multi-server workspace switcher, 2-step workspace creation, Invite accept                                                                                                                                                                                                           | Enterprise SAML/OIDC & SCIM directory provisioning config (web admin)                                   |
| **Inbox & Approvals**       | `For Me` triage feed, Triage Deck swipe + buttons, Agent R2 Approval Cards (diff + approve/reject), Push quick actions                                                                                                                                                                                                                                 | —                                                                                                       |
| **Mail**                    | Split inboxes, sandboxed HTML reader, SPF/DKIM pill, SLA countdown, Internal Notes, Yjs collaborative drafts, Draft Review, `;Snippets`, Macros, Contact/Org context, Outbound compose, Schedule/Undo send, Follow-up reminders, Round-Robin route, Convert to Task                                                                                   | Connecting new IMAP/Gmail/Graph OAuth accounts & inbox routing admin setup (web handoff)                |
| **Tasks**                   | `My Work`, Triage Queue, Projects, Cycles + burnup sparkline, Initiatives/Milestones, Saved Views, List/Board/Calendar views, Multi-select bulk bar, Task Detail, Property sheets, Sub-tasks, `entity_links`, PR/CI badges, Custom Fields, `@mention` comments                                                                                       | Multi-project interactive Gantt dependency editor & Intake Form visual builder (web)                    |
| **Chat**                    | Unreads strip, Threads/Later/Drafts/Mentions shortcuts, Custom sections, Presence/status dots, Reverse `FlashList`, Rich embeds, Polls, Reactions/Custom emoji, Create Task from message, Channel Canvas, Pins, Voice Notes + transcription, Scheduled send, Optional Audio Huddle + mini-bar                                                         | Custom emoji pack upload & workspace retention policy admin (web)                                       |
| **Docs & Databases**        | Recents/Favs, Teamspaces & Page Tree, Wiki verification, Reader-first TipTap/Yjs editor + native keyboard toolbar, Comments, Suggestion Mode accept/reject, TOC, Backlinks, Version history/restore, Page lock, Markdown export; **100% Native Databases** (List/Board/Gallery + Tablet Table, Filter/Sort, 16-type Property Editor, Formulas/Rollups) | Multi-page Notion/Markdown ZIP bulk importer & Public-to-Web custom domain config (web)                 |
| **Cross-Pillar & Settings** | Universal Search (local FTS + server semantic), Contextual Cyan AI Assistant, Availability/OOO/Delegate, Outbox & Conflict Resolver, Biometric Lock, EN/FR/RW + Contrast tiers                                                                                                                                                                         | Visual Automation Graph Builder, Audit Log export, Billing Checkout (Polar/IremboPay strictly web-only) |

### 7.2 Mandatory System States Contract (`§17.8` & `§17.15`)

| State                     | Mobile Behavior                                                                                                                                            |
| :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cached Data Available** | Render immediately from `expo-sqlite` (`<= 1 frame`), refresh silently in background.                                                                      |
| **First-Ever Load**       | Layout-matched skeleton rows/cards (same row height & structure) + subtle top hairline progress after `> 1 s`. Never a centered spinner over blank screen. |
| **Empty (No Data)**       | Illustration-free, calm copy explaining purpose + 1 primary CTA (`"Create first task"`).                                                                  |
| **Empty (Filtered)**      | `"No matches for current filters"` + 1-tap **`Clear filters`** button.                                                                                     |
| **Recoverable Error**     | Inline card with human-readable cause, **`Retry`** button, and subtle `requestId` copy icon for support.                                                   |
| **Mutation Error**        | Immediate rollback of optimistic UI, inline indicator + top toast with **`Retry`** (`aria-live` announcement).                                             |
| **Permission Denied**     | Plain explanation (`"Private channel — ask @sam to add you"`) + **`Request access`** action where supported.                                               |
| **AI Unavailable**        | Cyan AI trigger shows calm disabled/unavailable explanation; all other workspace tools stay 100% functional.                                               |

---

## 8. Technical & File Architecture

### 8.1 Expo Router Route Tree (`apps/mobile/app/`)

```text
apps/mobile/app/
├── _layout.tsx                     # Root providers (SafeArea, Keyboard, Gesture, Theme/Uniwind, Biometric Gate, SyncProvider, Toast)
├── index.tsx                       # Splash + instant auth/cache bootstrapper (routes to (auth) or last restored tab)
├── (auth)/
│   ├── _layout.tsx
│   ├── sign-in.tsx                 # Single Cloud-first Auth screen + Self-Hosted URL / QR sheet
│   ├── pick-workspace.tsx          # Multi-server workspace picker
│   └── create-workspace.tsx        # 2-step workspace creator
├── (tabs)/
│   ├── _layout.tsx                 # Adaptive Root Shell: 4-tab bar (Phone) / 72pt Rail + Split-Pane (Tablet) + Top Chrome + FAB + Mini-bars
│   ├── inbox.tsx                   # Inbox pillar (For Me | Mail segmented view + Triage Deck trigger)
│   ├── tasks.tsx                   # Tasks pillar (Scope switcher + List / Board / Calendar)
│   ├── chat.tsx                    # Chat pillar (Unreads + Shortcuts + Collapsible Sections)
│   └── docs.tsx                    # Docs pillar (Recents/Favs + Teamspaces/Tree + Database directory)
├── triage-deck.tsx                 # Full-screen modal stack for Triage Swipe Deck
├── task/
│   └── [id].tsx                    # Task Detail + property sheets + sub-tasks + comments
├── chat/
│   ├── [channelId].tsx             # Chat Room + keyboard composer + voice recorder + huddle launcher
│   ├── thread/[messageId].tsx      # Dedicated Thread view (deep-linkable)
│   ├── later.tsx                   # Saved for Later reminders queue
│   └── drafts.tsx                  # Cross-device synced drafts list
├── doc/
│   └── [slug].tsx                  # Reader-first Doc + native Markdown editor (enriched-markdown) + native keyboard toolbar
├── databases/
│   ├── index.tsx                   # Workspace Databases directory
│   └── [id].tsx                    # Native Database views (List/Board/Gallery/Tablet Table) + Record Property sheet
├── mail/
│   ├── [conversationId].tsx        # Mail thread + sandboxed HTML + Internal Notes + Yjs collaborative draft
│   └── compose.tsx                 # Proactive outbound compose sheet/route
└── settings/
    ├── index.tsx                   # Personal + Workspace Settings hub
    ├── availability.tsx            # Working hours, custom status & scheduled OOO windows
    ├── notifications.tsx           # Push preferences & quiet hours
    ├── appearance.tsx              # Theme, Contrast (Standard/High/Max), Density
    ├── language.tsx                # EN / FR / RW locale selector
    ├── security.tsx                # Biometric lock, Passkeys & active sessions
    ├── offline.tsx                 # SQLite replica storage, outbox & conflict tools
    ├── workspaces.tsx              # Multi-server & workspace management
    └── workspace-admin.tsx         # Members/invites, Mailboxes/tags, Agents summary, Read-only Billing ("Manage on web")
```

### 8.2 Component Façade & Folder Structure (`apps/mobile/src/`)

To avoid vendor lock-in and maintain strict separation of concern (`components/` organized by domain):

```text
apps/mobile/src/
├── components/
│   ├── ui/                         # Façade wrapping heroui-native + @gorhom/bottom-sheet + @huriro/design-tokens
│   │   ├── button.tsx              # Semantic tones (primary/secondary/ghost/danger), >= 44pt hitSlop, haptics
│   │   ├── sheet.tsx               # Standard bottom sheet + keyboard-aware sheet + tablet popover fallback
│   │   ├── list-row.tsx            # Density-aware accessible row with swipe & context-menu slots
│   │   ├── pill.tsx                # Filter, property & scope pills (tabular numerals support)
│   │   ├── avatar.tsx              # Avatar + accessible live AvailabilityDot overlay
│   │   ├── badge.tsx               # Status, SLA, Agent cyan, and Pending outbox badges
│   │   ├── state-views.tsx         # Skeleton, EmptyState, ErrorCard, PermissionDeniedCard
│   │   └── index.ts
│   ├── shell/                      # TopChrome, AdaptiveTabBar, TabletRail, QuickCaptureFab, OfflinePill, HuddleMiniBar
│   ├── auth/                       # SelfHostServerSheet, QrScannerModal, PasskeyPromptCard
│   ├── inbox/                      # ForMeFeed, TriageDeck, AgentApprovalCard, MailList, MailThread, YjsDraftBar, SnippetPicker, MacroPicker, ContactContextSheet
│   ├── tasks/                      # ScopeSwitcherSheet, TaskList, SnapBoard, WeekCalendar, TaskDetail, PropertyPickers, BulkActionBar
│   ├── chat/                       # WorkspaceJumpList, MessageBubble, PollCard, VoiceNoteRecorder, VoiceNotePlayer, ThreadSheet, HuddleRoomSheet
│   ├── docs/                       # DocTree, DocReaderEditor, NativeEditorToolbar, SuggestionDiffSheet, CommentThreadSheet, VersionHistorySheet
│   ├── databases/                  # NativeDbList, NativeDbBoard, NativeDbGallery, NativeDbTable, RecordPropertySheet, FilterSortSheet
│   ├── search/                     # UniversalSearchSheet, CommandRow
│   ├── ai/                         # AiAssistantSheet, StreamingCitationBlock, ToolTraceAccordion
│   ├── availability/               # QuickAvailabilityCard, TeammatePeekSheet, OooWindowForm, DelegateWarningBanner
│   └── sync/                       # OutboxInspectorSheet, ConflictResolverSheet
├── stores/
│   ├── mobile-ui-store.ts          # Restored tab/scope/scroll state, density, contrast, active huddle, sheet triggers
│   ├── auth-session-store.ts       # Multi-server accounts & active workspace pointer (backed by SecureStore)
│   └── availability-store.ts       # Combined durable userAvailability + ephemeral live presence map
└── lib/                            # api-client, sqlite-adapter, push, deep-links, haptics, biometrics, audio
```

### 8.3 Shared Monorepo Code Boundaries (`>= 60%` Shared Target)

| Remains Shared in `packages/*` (Never Duplicated in `apps/mobile`)                                                                             | Mobile-Specific in `apps/mobile`                                                       |
| :--------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| `@huriro/contracts`: All API & sync TypeBox schemas, RFC 9457 `problem+json` types                                                             | Native navigation (`expo-router`), Adaptive Tablet Split-Pane shell                    |
| `@huriro/domain`: `can()` RBAC policy, `resolveEffectiveAvailability()`, `FilterExpr` AST, Formula evaluator, Search query DSL, SLA calculator | Swipe gestures, Snap-paging Board, Touch pickers, Haptics, Biometrics                  |
| `@huriro/sync-client`: `HuriroSyncEngine`, `ScopedSyncManager`, `HuriroMutationOutbox`, `PresenceActivityController`, `WsSignalClient`         | `SqliteReplicaStorage` adapter (`expo-sqlite`) & `SecureKvStore` (`expo-secure-store`) |
| `@huriro/editor`: TipTap v3 extensions, Markdown/Yjs converters, HTML/URL sanitizer                                                            | Native Markdown host (`react-native-enriched-markdown`) + native keyboard-docked toolbar + Skia whiteboard renderer |
| `@huriro/design-tokens` & `@huriro/i18n`: OKLCH tokens + compiled Uniwind/RN themes + EN/FR/RW Lingui catalogs                                 | OS-native Sheet, Context Menu, Voice Note Recorder, Push & Share Extension bridges     |

### 8.4 Planned Native Capability Additions

All additions must pass `bun run verify` license allowlist (MIT/Apache-2.0 compatible; zero SSPL/BSL/Commons Clause):

| Package                                   | Purpose                                                                                 | License    |
| :---------------------------------------- | :-------------------------------------------------------------------------------------- | :--------- |
| `expo-haptics`                            | Tactile feedback grammar (selections, triage, voice lock, approvals)                    | MIT        |
| `expo-local-authentication`               | Biometric App Lock + biometric gate on push Agent R2 approvals                          | MIT        |
| `expo-image`                              | Memory-safe cached avatars, doc covers, and thumbnail downscaling on low-end Android    | MIT        |
| `expo-audio`                              | Voice note recording, playback speed (`1x/1.5x/2x`), and waveform metering              | MIT        |
| `expo-camera`                             | Optional permission-gated QR code scanner for Self-Host server & workspace pairing      | MIT        |
| `zeego` (or native menu module)           | Native iOS `UIMenu` / Android Material popup menus for message & row long-press actions | MIT        |
| `@livekit/react-native` _(lazy/optional)_ | Optional Audio Huddles when server sets `HURIRO_HUDDLES_ENABLED=1`                      | Apache-2.0 |

### 8.5 Internationalization (`EN / FR / RW` + RTL) & Accessibility (`WCAG 2.2 AA`)

- **i18n:** 100% of mobile UI strings wrapped in `@huriro/i18n` (`t` / `<Trans>`) for English, French, and Kinyarwanda. All Uniwind classes use logical direction utilities (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`) — zero `ml-*`/`mr-*` — so RTL locales mirror cleanly.
- **Accessibility Checklist Built Into Components:**
  - Minimum `44x44 pt` interactive targets (via `hitSlop` on compact header/inline icons).
  - Dynamic Type scaling respected everywhere; no fixed-height text containers that clip enlarged fonts.
  - Every swipe action (`Triage Deck`, `Mail swipe`, `Chat swipe-to-thread`, `Task swipe`) and drag action (`Board cards`) has a 1-tap button or Context Menu equivalent (`WCAG 2.5.7`).
  - Screen reader labels on every icon button, live availability dot (`"Sam — In a meeting until 15:00"`), and status badge; `accessibilityLiveRegion` for offline pill, toast, and streaming AI status.

---

## 9. Phased Implementation Roadmap & Verification Gates

### Phase 0 — Design System Façade & Navigation Shell (Foundation)

- **Deliverables:** Build `src/components/ui/*` façade over `heroui-native` + `@huriro/design-tokens` (including 3 contrast tiers and tabular numeral helpers); wire `expo-haptics` and `expo-local-authentication`; replace current 5-tab layout with the **4-Tile Bottom Tab Shell (`Inbox · Tasks · Chat · Docs`)**, translucent Top Chrome, Scroll-Aware Contextual `+` FAB, Universal Quick Capture sheet, and Tablet/Foldable Split-View shell; build zero-carousel Cloud-first Auth + Self-Hosted URL/QR switcher + multi-server Workspace Switcher.
- **Gate:** Cache-first cold boot renders in `<= 1 frame`; zero hardcoded hex colors; `bun run verify` and Maestro auth + shell smoke tests pass.

### Phase 1 — Core Daily Loop (`Inbox For Me`, `Tasks`, `Chat`, `Availability`)

- **Deliverables:**
  - `Inbox → For Me` feed, inline cyan **Agent R2 Approval Cards**, and **Triage Deck** swipe + button bar.
  - `Tasks` Scope Switcher (`My Work`, `Triage`, `Projects`, `Cycles` burnup, `Initiatives`), List + Snap-Board + Week Calendar views, Multi-select bulk bar, and pill-driven Task Detail.
  - `Chat` Workspace Jump List, reverse `FlashList`, Threads (with broadcast toggle), Custom Reactions, Create Task from Message, Saved for Later, Synced Drafts, and Scheduled Send.
  - Full Shared Availability UI (1-tap Avatar Card, live accessible dots, Teammate Peek Card, OOO delegate warning banners).
  - Offline/Outbox Inspector Pill + Field-Level Conflict Resolver Sheet.
- **Gate:** Full offline create/edit/conflict rehearsal passes in Maestro on iOS Simulator & Android Emulator; `check:shared-code >= 60%` green.

### Phase 2 — Rich Collaboration (`Mail`, `Docs`, `Native Databases`, `Search`, `AI Assistant`)

- **Deliverables:**
  - `Inbox → Mail` split inboxes, sandboxed HTML reader, SPF/DKIM pill, SLA countdown, Internal Notes, Yjs collaborative drafts + Draft Approval gate, `;Snippets`, Macros, Contact/Org context sheet, Convert to Task.
  - Reader-first `Docs` shell + native Markdown reader/editor (`react-native-enriched-markdown`, ADR-0047) + native keyboard-docked Formatting toolbar + Comments + Suggestion Mode accept/reject sheet + Version History.
  - **100% Native Structured Databases** (List/Board/Gallery/Tablet Table, Filter/Sort sheets, 16-type Record Property Editor with `@huriro/domain` formulas/rollups).
  - Local-first Universal Search & Command Sheet + Context-Aware Cyan AI Assistant Sheet.
  - Personal + Workspace Settings split (including read-only Billing → `"Manage on web"`).
- **Gate:** Memory profiling on mid-range Android (`<= 250 MB` active RSS on 10k-row scoped database & 5k-message chat); EN/FR/RW Lingui string check & pseudo-RTL visual audit pass.

### Phase 3 — Native Polish, Voice/Huddles & OS Bridges

- **Deliverables:**
  - Chat Voice Note recorder/player (`expo-audio`) + auto-transcription UI + persistent Audio mini-player.
  - Channel Canvas integration & conditional Stream Audio Huddle + persistent floating Huddle mini-bar.
  - Interactive Push Notification actions (Quick Reply, Snooze, Biometric-gated R2 Approve).
  - App Icon Quick Actions, OS Share Sheet Extension (web/file/text → Task/Doc/Chat), and Home Screen Widgets (`My Work Today`, `Inbox & Approvals`).
- **Gate:** Full Maestro E2E suite (auth, offline triage, mail Yjs draft, board move, doc suggestion, voice note, deep link workspace switch), zero WCAG 2.2 AA audit blockers, signed EAS iOS/Android production builds green, and `bun run verify` passes cleanly.
