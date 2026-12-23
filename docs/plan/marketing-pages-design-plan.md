# Marketing Pages — Design & Implementation Plan

> **Scope:** `apps/marketing` → **huriro.xyz** (landing, features, pricing).
> `apps/platform` → **app.huriro.xyz** (Huriro Cloud).
> **Status:** Draft v0.1 · 29 Nov 2026 · Owner: founder-engineer
> **Plan refs:** §1 (positioning), §2 (personas, scope, editions), §6.3 (TanStack Start: SSR/prerender for marketing), §17 (UI/UX system), §22 (public tier, no tenant linkage), ADR-0015 (license), ADR-0016 (Lingui), ADR-0024 / ADR-0046 (cloud billing: Free $0 / Pro $15 / Business $50 / Enterprise Custom, Polar + Flutterwave).

---

## 1. Goals and non-goals

### 1.1 What the site must do

| # | Goal | How we'll measure it |
| :- | :--- | :--- |
| G1 | **Explain Huriro in 5 seconds**: one workspace for tasks, docs, chat, and a shared inbox, with agents built in. Open source, self-host or cloud. | 5-second test with 5+ people per milestone (§17.14 research cadence) |
| G2 | **Turn visitors into Cloud sign-ups** (`app.huriro.xyz/sign-up`) **and self-host installs** (`get.huriro.xyz`). | CTA click-through, sign-up conversion (cookieless analytics) |
| G3 | **Feel premium, modern, and sleek.** The site should show the same craft as the product. | Design review checklist (§9), visual regression approved |
| G4 | **Be as fast as the product says it is.** A slow marketing site for an app that sells "instant" would undercut the message. | LCP ≤ 1.8 s, CLS ≤ 0.05, INP ≤ 200 ms, Lighthouse ≥ 95 in all four categories |
| G5 | **Respect visitors the same way the product does**: no trackers, no cookie banner, accessible, localized. | No third-party requests, zero axe violations, en/fr/rw catalogs |

### 1.2 Non-goals for this plan

- The docs site (`docs.huriro.xyz`, `apps/docs`). This site links to it.
- Blog, changelog, customer stories, comparison pages (`/vs/linear`), careers. Listed in §13 as later work; the information architecture leaves room for them.
- Legal pages (privacy, terms, trademark policy). They **block launch** but are written separately; the footer reserves their slots.
- Any authenticated feature. The marketing site never reads session cookies and never calls tenant APIs (§22: *Public* tier, no tenant linkage).

---

## 2. Domain topology

```mermaid
flowchart LR
  visitor(("Visitor"))
  subgraph public["Public, static, CDN"]
    mkt["huriro.xyz<br/>apps/marketing"]
    docs["docs.huriro.xyz<br/>apps/docs"]
    get["get.huriro.xyz<br/>compose.yml + install"]
  end
  subgraph cloud["Huriro Cloud (HURIRO_MODE=cloud)"]
    plat["app.huriro.xyz<br/>apps/platform"]
    api["API / worker / realtime<br/>apps/server"]
  end
  visitor --> mkt
  mkt -- "Start on Huriro Cloud" --> plat
  mkt -- "Sign in" --> plat
  mkt -- "Self-host guide" --> docs
  mkt -- "Copy install command" --> get
  plat --> api
```

| Host | Serves | Notes |
| :--- | :--- | :--- |
| `huriro.xyz` | Marketing (this plan) | Canonical host. `www.huriro.xyz` → 301 to apex. |
| `app.huriro.xyz` | Huriro Cloud web app | All sign-up, sign-in, and billing CTAs point here. Billing stays web-only (ADR-0024). |
| `docs.huriro.xyz` | Docs | Already used in problem+json `type` URLs (§16). |
| `get.huriro.xyz` | Self-host compose file | Already used by the install command (§19). |

**Convenience redirects on huriro.xyz** (CDN rules, not app code): `/login` and `/signin` → `app.huriro.xyz/sign-in`; `/signup` → `app.huriro.xyz/sign-up`; `/docs` → `docs.huriro.xyz`; `/github` → the repository.

---

## 3. Technical decisions

| Concern | Decision | Why |
| :--- | :--- | :--- |
| Framework | **TanStack Start 1.x, fully prerendered** (`tanstackStart({ prerender: { enabled: true, crawlLinks: true } })`), same Vite+ toolchain as `apps/platform` | §6.3 already says public and marketing pages use SSR or prerender. One framework in the repo means one router, one build tool, and one set of agent rules. Output is plain static HTML on a CDN. |
| Styling | **Tailwind CSS 4.3** + `@huriro/design-tokens` (`dist/css/tokens.css`, `dist/tailwind/theme.css`) + a marketing-only `@theme` layer (§4.3) | Uses the same brand ramp as the product, so the site and the app look like one brand. |
| Components | **shadcn/ui (Base UI variant, §6.3)** in `apps/marketing/src/components/ui` | Apps may not import other apps, so we can't use the platform's `components/ui`. The site needs about 10 primitives. Promoting them to a shared `packages/ui` is open question Q6. |
| Motion | **Motion for React** (`motion/react`) via `LazyMotion` + `domAnimation`, plus CSS scroll-driven animations (`animation-timeline: view()`) where supported | §6.3 already names Motion. With `LazyMotion` the runtime is about 15 KB gzipped, and CSS handles most reveals with zero JS. |
| Icons | `lucide-react` (already used in the platform) + a custom `TileMark` set for brand glyphs | One icon language across site and app. |
| i18n | **Lingui** (`@huriro/i18n`), with a separate `marketing` catalog | §17.13a: every user-facing string goes through Lingui, and CI fails on hardcoded strings in `apps/*`. A separate catalog keeps marketing copy out of the app bundle. |
| Env | `packages/env` gets a `marketing` module (`VITE_PLATFORM_URL`, `VITE_DOCS_URL`, `VITE_GET_URL`, `VITE_REPO_URL`, optional `VITE_ANALYTICS_URL`), and `genenv` emits `.env.example` | One rule for env across apps. Preview deploys can point CTAs at a staging platform. |
| State | Shareable state (pricing currency, features tab) goes in **TanStack Router search params**. Ephemeral UI state (command palette open, mobile nav open) goes in **one small Zustand store** | Follows the §6.3 rule. |
| Analytics | **Cookieless, self-hosted** (Umami or Plausible CE on Huriro infra), loaded `defer` from the first-party domain. Can be turned off with an env flag | No cookie banner and no third-party scripts. Matches the product's "no phone-home" stance. |
| OG images | Generated **at build time** with `satori` + `@resvg/resvg-js` (both MPL-2.0, on the license allowlist) | One OG card per route and locale, always matching current copy. |
| Hosting | Static output (`.output/public`) on a CDN (Cloudflare Pages, Netlify, or a Caddy container in `infra/`), with a preview deploy per PR | No server to run; the apex domain can be cached for the long term. See Q8. |

**Alternative considered: Astro.** It ships less JS by default, but it adds a second framework and component model to a TanStack-only repo. We would also need React islands for the interactive hero and palette anyway. **Rejected** for consistency. We can revisit it if the JS budget (§8.4) can't be met.

---

## 4. Design direction

### 4.1 Concept: "Four tiles, one workspace"

The logo is **four rounded, skewed tiles** forming one mark. That maps directly onto the product: **four pillars (Tasks · Docs · Chat · Inbox) assembled into one workspace**. The whole art direction grows from this:

- **The tile is the primary graphic motif.** It shows up as a hero background lattice, section dividers, bullet glyphs, pricing card corners, focus and hover accents, and loading shimmers. Its geometry: a rounded parallelogram skewed about −12° with an `xl` (12 px) radius.
- **Pillars own a tile position, not a color.** Tasks is bottom-right (the deepest crimson), Docs top-right, Chat bottom-left, Inbox top-left. When a pillar is in focus, its tile lights up in the mark. Pillars also carry their own icon and label, so identity never relies on color alone (§17.15 bans color-only status).
- **Agents are "the fifth element".** They're shown as a cool cyan spark that moves *between* tiles: it links an email to a task, or proposes a change for approval. Cyan (`chart-2`, hue 200) is **reserved for agent and AI moments**. This mirrors the product's "agents are teammates with badges" principle.
- **Brand story (optional, confirm wording, Q10):** *Huriro* comes from Kinyarwanda *ihuriro*, "the meeting place": where your team's work comes together.

### 4.2 Design principles for the site

1. **Show, don't claim.** Every pillar section shows the product working: live code-rendered mocks or real screenshots, never stock illustration.
2. **Quiet luxury.** Mostly near-black and off-white neutrals, crimson used sparingly as light, generous negative space, hairline borders. One focal point per viewport.
3. **Keyboard-first, even here.** `⌘K` opens a real command palette for the site, and shortcut hints (`Kbd`) appear on key CTAs. Visitors feel the product's main idea before signing up.
4. **Truthful numbers.** Each performance or security claim links to its source in a *claims register* (§7.3). If a number hasn't been measured yet, we don't use it.
5. **Density earns its place.** Marketing can be airier than the app (§2.4 #6), but the feature and pricing tables stay information-dense and easy to scan.

### 4.3 Color

The site is **designed dark-first and supports a full light theme**. By default it follows `prefers-color-scheme`, and a theme toggle in the footer and palette persists the choice in `localStorage` (no cookie). Both themes are reviewed and visually regression-tested.

| Role | Dark (default art direction) | Light | Source |
| :--- | :--- | :--- | :--- |
| Canvas | `neutral.950` `oklch(0.13 0.005 265)` | `neutral.0` | tokens |
| Raised surface | `neutral.900` (`--card` in dark ≈ 0.195) | `neutral.50` | tokens |
| Hairline border | `foreground / 8%` | `foreground / 10%` | marketing layer |
| Body text | `--foreground`, secondary `--muted-foreground` | same | tokens |
| Brand fill (buttons) | `brand.600` with `primary-foreground` text | `brand.600` | tokens |
| Brand text on dark | **`brand.400`** (`brand.600` is too dark for small text on near-black; verify ≥ 4.5:1) | `brand.700` | tokens |
| Brand glow | radial `brand.500` at 12–18% alpha, blurred | `brand.300` at 20% | marketing layer |
| Agent accent | `chart-2` dark `oklch(0.70 0.16 200)` | `oklch(0.55 0.14 200)` (AA on white, verify) | marketing layer |
| Success / warning | `--success` / `--warning` (pricing checkmarks use icon + text) | same | tokens |

**Marketing `@theme` layer** (`apps/marketing/src/styles/marketing-theme.css`). It only *adds* tokens and never overrides core semantic tokens:

- `--color-hairline`, `--color-glow-brand`, `--color-agent`, `--color-agent-ink`
- `--text-display-{sm,md,lg,xl}` as fluid `clamp()` sizes (§4.4)
- `--ease-showcase: cubic-bezier(0.16, 1, 0.3, 1)` and `--duration-reveal: 600ms` (§4.7)
- `--shadow-float`: layered, crimson-tinted shadows for hero product frames

If the docs site ends up needing the same tokens, move them into `packages/design-tokens/tokens/marketing.json` (Q7).

### 4.4 Typography

| Use | Face | Settings |
| :--- | :--- | :--- |
| Display (H1/H2) | **Inter Variable**, display optical size (`opsz` 32), weight 600–650 | `letter-spacing: -0.035em` (H1) / `-0.025em` (H2), `line-height: 1.02–1.1`, `text-wrap: balance` |
| Accent word *(optional, Q11)* | **Instrument Serif Italic** (OFL), used on at most one or two words per headline | Matches display cap-height; never used for body text |
| Body / UI | **Inter Variable** (token `font.family.sans`) | 16–18 px body on marketing, `line-height 1.6`, `cv05 ss01`, `text-wrap: pretty`, max 64 ch |
| Mono / IDs / Kbd | **JetBrains Mono** or Geist Mono (OFL) | Tabular figures, used for `ENG-142`, commands, and keyboard hints |

Fluid display scale (marketing layer):

| Token | Size |
| :--- | :--- |
| `display-xl` (hero H1) | `clamp(2.75rem, 1.6rem + 5vw, 5.5rem)` |
| `display-lg` (section H2) | `clamp(2.125rem, 1.4rem + 3vw, 3.75rem)` |
| `display-md` (H3 / card title) | `clamp(1.5rem, 1.2rem + 1.2vw, 2.25rem)` |
| `display-sm` (eyebrow) | `0.8125rem`, uppercase, `tracking 0.12em`, `brand.400` |

Fonts are **self-hosted woff2** (no Google Fonts requests), subset to Latin plus the characters needed for fr/rw. The two critical files are preloaded, and size-adjusted fallback `@font-face` metrics keep font swapping from causing layout shift.

### 4.5 Layout and grid

- **Container:** 1200 px content max, 1360 px for wide showcases, 24 px gutters on mobile and 32 px from `md` up. Mobile-first, functional at 320 px (§17.10, 1.4.10).
- **12-column grid** from `lg`, 4 columns below. Only logical properties (`ms-*`, `ps-*`, `start-*`) for RTL safety (§17.13a).
- **Section rhythm:** 128 px vertical padding on desktop, 80 px on mobile. Every section starts with *eyebrow → H2 → one-sentence lede*.
- **Bento grids** for capability overviews: 2×3 on desktop, a single column on mobile, cards with 16 px radius.

### 4.6 Surfaces and effects (used sparingly, and none required to read content)

| Effect | Where | Implementation |
| :--- | :--- | :--- |
| **Aurora glow** | Behind the hero product frame, the pricing Cloud card, and the final CTA | 2–3 absolutely positioned radial gradients in brand hues, `filter: blur()`, rendered once and never animated on low-power devices |
| **Tile lattice** | Hero background | Inline SVG pattern of skewed tiles, masked with a radial fade, 4% opacity |
| **Grain** | Full-page overlay | A tiny tiled noise PNG at 3% opacity, `pointer-events: none`, which removes gradient banding |
| **Spotlight cards** | Bento and pricing cards | A CSS variable radial highlight follows the pointer (`pointermove` → `--x/--y`). Static on touch and with reduced motion |
| **Border beam** | Recommended plan card, primary CTA on hover | Conic-gradient border masked to 1 px, rotated with a CSS `@property` angle animation |
| **Glass header** | Sticky nav after 8 px of scroll | `backdrop-blur-md`, 70% canvas fill, hairline bottom border |

### 4.7 Motion

This follows §17.9 (transform and opacity only, interruptible, `prefers-reduced-motion` respected), adapted for showcase moments:

- **Reveals:** fade plus a 12 px upward translate over 600 ms with `--ease-showcase`, staggered 60 ms per child. Driven by CSS `animation-timeline: view()`, with an IntersectionObserver fallback. Each element animates **once**.
- **Product demos:** scripted timelines (§5.2 hero) run only while visible, pause when the tab is hidden, and start from a state that is already correct at t=0, so there's nothing to "wait for".
- **Micro-interactions:** 120–180 ms (tokens `motion.duration.fast/base`) for buttons, tabs, and accordions.
- **Reduced motion:** every timeline jumps to its final state, reveals become 100 ms opacity fades, and spotlight, beam, and parallax are disabled.
- **No decorative loops**, except the logo marquee in the import strip, which pauses on hover or focus and has a visible pause control (WCAG 2.2.2).

### 4.8 Imagery

1. **Code-rendered product mocks** (hero and pillar showcases). These are lightweight React/HTML recreations of the app shell built in `components/product-mock`. They're crisp at any DPR, theme-aware, translatable, animatable, and weigh only a few KB. They are **stylized**, not pixel copies, so they don't break when the app UI changes.
2. **Real screenshots** in feature deep-dives, captured **automatically**. A Playwright script runs against a seeded demo workspace in `apps/platform` (reusing the `test:visual` infrastructure) and exports AVIF/WebP in light, dark, and each locale into `apps/marketing/public/screens`. Screenshots are regenerated on release, so they never go stale.
3. **No stock photos, no 3D blobs, no emoji as structural icons** (§17.15).

---

## 5. Global chrome

### 5.1 Header (sticky)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [◆ Huriro]   Product ▾   Features   Pricing   Docs ↗   GitHub ★ 1.2k   ⌘K │ Sign in  [Start free →] │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Product ▾** is a mega menu (shadcn `NavigationMenu`) with four pillar tiles plus Agents, each linking to an anchor on `/features`. The right-hand column shows "Self-host in 10 minutes" with the copy command.
- **GitHub star count** is fetched at build time and baked in. There's no runtime request; it updates on each deploy.
- **CTAs:** "Sign in" (ghost) goes to `app.huriro.xyz/sign-in`. "Start free" or "Get started" (primary, crimson) goes to `app.huriro.xyz/sign-up`. The label depends on Q2 (trial).
- **Mobile:** logo, ⌘K icon, hamburger. The hamburger opens a full-height `Sheet` with large tap targets (≥ 44 px) and both CTAs pinned to the bottom.

### 5.2 Site command palette (signature interaction)

`⌘K` / `Ctrl K` (or clicking the header chip) opens a shadcn `Command` dialog. Its code is **lazy-loaded** on first hover, focus, or keypress.

- **Sections**, in the product's order (§17.7): **Actions** (Start on Huriro Cloud, Sign in, Copy self-host command, Toggle theme, Change language), **Navigation** (Landing, Features → each pillar, Pricing → FAQ), **Docs** (top docs links).
- Shows shortcut hints next to actions, uses the ARIA combobox pattern, and returns focus on `Esc`.
- A small toast says "This is how Huriro feels. Every action, one shortcut away." the first time it's used (stored in `localStorage`, shown once).

### 5.3 Footer

There are four link columns: **Product** (Features, Pricing, Changelog *soon*, Roadmap), **Developers** (Docs, API, CLI, MCP, Self-host guide, GitHub), **Company** (About, Contact, Brand), and **Legal** (Privacy, Terms, Trademark policy, License AGPL-3.0). The bottom row has the theme toggle, locale switcher (English · Français · Ikinyarwanda), a status link (later), and "© Huriro. Open source under AGPL-3.0."

A large faded tile-mark sits behind the footer as a watermark.

---

## 6. Page plans

### 6.1 Landing page: `/`

**Narrative arc:** *hook → proof it's real → why one workspace → the four pillars → why it's fast → agents → trust (security, open source) → price → act.*

```mermaid
flowchart TD
  A["Hero + live product mock"] --> B["Import strip: leave Linear, Jira, Notion, Slack"]
  B --> C["Consolidation: four tools, one workspace"]
  C --> D["Pillars showcase: Tasks · Docs · Chat · Inbox"]
  D --> E["Connected: everything links to everything"]
  E --> F["Speed: local-first, zero waiting"]
  F --> G["Agents: teammates with badges"]
  G --> H["Security and control"]
  H --> I["Open source + deploy anywhere"]
  I --> J["Pricing teaser"]
  J --> K["Final CTA"]
```

#### S1. Hero

```text
            ✦ Open source · Self-host or cloud            ← pill badge, links to GitHub
     The workspace where your team's work meets.          ← display-xl, balanced
  Tasks, docs, chat, and a shared inbox in one local-first
  workspace, with AI agents that follow your team's rules.  ← lede, muted, max 56ch

     [ Start on Huriro Cloud → ]   [ $ curl -fsSL get.huriro.xyz … ⧉ ]
            Free up to 5 seats · Pro $15/mo (25 seats) · Business $50/mo (unlimited) · Free to self-host   ← micro-trust row

   ┌──────────────────────── perspective-tilted app frame ─────────────────────┐
   │  sidebar │ Board: ENG  ▸ cards move, live cursor in doc peek, chat ping,   │
   │          │ inbox email → "Convert to task" → agent approval card (cyan)   │
   └───────────────────────────────────────────────────────────────────────────┘
                  (aurora glow under the frame, tile lattice behind)
```

- **Headline options** (A/B test after launch, pick one for v1):
  1. **"The workspace where your team's work meets."** *(recommended: ties into the meaning of *ihuriro* and the four-tile mark)*
  2. "Tasks, docs, chat, and inbox. One workspace. Zero waiting."
  3. "Your team's entire workflow, on your terms."
- **Secondary CTA = the copy command itself.** It's a mono-styled button that copies the real install command, with a check-morph confirmation and an `aria-live` "Copied" message. This is aimed at the self-hosting developer audience.
- **Live product mock** (`HeroProductDemo`). It's a looped, 18-second scripted story in four beats, each of which lights up its pillar tile in a small mark beside the frame:
  1. *Tasks:* a task card slides from **In progress** to **Done** (with a FLIP animation), and the count updates instantly.
  2. *Docs:* a second cursor ("Amara") types a sentence in a spec. Presence avatars are shown.
  3. *Inbox:* a customer email arrives, and **Convert to task** creates `ENG-143`, linked to the email.
  4. *Agent:* a cyan agent badge proposes "Assign ENG-143 to Kalisa · set priority High". An **Approve** button gets pressed. The activity timeline shows "by Agent on behalf of Uwase".
  - Static first frame for LCP. The text H1 is the LCP element; the mock is decorative with `aria-hidden` plus a visually hidden summary. It hydrates after idle, and with reduced motion it shows the final composed frame.

#### S2. Import strip

"Bring your work with you." A row of monochrome importer marks (Linear · GitHub Issues · Jira · Notion · Slack · Markdown), each with a "↗ guide" link to the docs. **We don't show fake customer logos.** We replace this strip with real logos once we have permission (Q12). There's a slow marquee on mobile only, with a pause control.

#### S3. Consolidation: "Four tools. Four bills. Four permission models."

A scroll-linked animation where four scattered cards (task tracker, wiki, chat, help desk), each with its own little price tag and lock icon, **snap together into the four-tile Huriro mark** while the price tags merge into one "$10 / workspace". With reduced motion, it's a static before/after pair. Below it are three short proof points: **one permission model** · **one search box (`⌘K`)** · **one bill**.

#### S4. Pillars showcase (tabbed)

A segmented control with **Tasks · Docs · Chat · Inbox** (keyboard: ←/→ and `1–4`). Its state is in the URL `?pillar=docs`, so it's linkable from the mega menu. Each tab shows:
- A left column: H3, a two-sentence description, 3–4 capability bullets with tile glyphs, and "Explore Tasks →" linking to `/features#tasks`.
- A right column: a code-rendered mock of that surface (board, doc editor with comments, chat with threads, shared inbox with collision avatars).

| Pillar | Headline idea | Capabilities to show |
| :--- | :--- | :--- |
| Tasks | "Plan and ship without leaving the keyboard." | Board, list, and timeline views · sub-tasks and relations · cycles and milestones · `C` to create, `J/K` to move |
| Docs | "Specs your team actually keeps up to date." | Real-time co-editing · comments and suggestion mode · databases with formulas · versions |
| Chat | "Conversations that turn into work." | Channels, DMs, and threads · mention a task to link it · unread state that survives offline |
| Inbox | "Customer email, next to the work it creates." | Shared mailboxes (Gmail, Microsoft, IMAP) · assignment and collision detection · internal notes · one click to a task |

#### S5. Connected: "Everything links to everything"

An animated node graph (SVG, less than 10 nodes) shows an **email → task → doc section → chat thread → pull request** chain, with relation labels from ADR-0033 (`originated_from`, `references`, `tracked_by`). Hovering a node shows a peek card. Caption: "Hover any reference in Huriro to peek at it. No more tab archaeology."

#### S6. Speed: "Faster than your network"

- A dark, minimal section built around one big number with a live counter, for example **"0 ms waiting on the network for your own actions"**, plus 2–3 measured stats (sync across devices, palette open time, self-host install time). These are pulled from the claims register (§7.3), and only measured values are shown.
- An interactive mini-demo: two side-by-side "browsers". Click "Move card" in one and it appears in the other, with a visible ms counter. A toggle simulates **offline**: the change is queued with a pending badge, then reconciles when you go back online.
- Copy: "Huriro keeps a replica of your workspace on your device. Reads and writes happen locally, then sync. Even on a train."

#### S7. Agents: "Agents are teammates with badges"

A split layout:
- **Left:** a terminal mock showing an MCP client (Claude, Cursor) connecting via OAuth, then `huriro task list --assignee me` in the CLI, with typed-out output.
- **Right:** an **ApprovalCard** mock. It shows a diff-style preview of "Create task: Rate-limit retries", **Approve / Reject** buttons, and attribution.
- Three points: **scoped access** (read and write scopes) · **human approval for writes** · **every action attributed and audited**. A fourth point: "Bring your own model: OpenAI, Anthropic, or local Ollama. Your keys, encrypted." (ADR-0022)
- Cyan accent only in this section and in agent moments elsewhere.

#### S8. Security and control

A bento grid with six cards: **Row-level isolation** (every query is scoped to your workspace at the database), **Passkeys and 2FA**, **Roles and private resources**, **Audit log for every write**, **SSO and SCIM included on every plan**, **GDPR export and erasure**. Each card has a small icon and a 1–2 line explanation, with a "Read the security overview ↗" link to the docs.

#### S9. Open source + deploy anywhere

- Left: "Fully open source. No feature gates." AGPL-3.0 badge, star count, contributor avatars (build-time), and "SDK, CLI, and MCP schemas are MIT".
- Right: a **deploy card**: a tabbed code block (*Docker Compose* | *Upgrade*) with copy buttons. Checklist: "2 vCPU / 4 GB VPS · ≤ 10 minutes · setup wizard · backups to S3". This is followed by "Prefer not to run servers? **Huriro Cloud** runs the same code. →"

#### S10. Pricing teaser

Two compact cards (Self-hosted **$0** · Cloud **From $15 / workspace / month** — Pro $15 for 25 seats, Business $50 unlimited) and a line: "Same features everywhere. You only pay us to run it." Then "Compare plans →" linking to `/pricing`.

#### S11. Final CTA

A full-bleed dark band with an aurora glow and a large tile-mark that assembles on reveal. "Bring your team together." Primary and copy-command CTAs are repeated, with a `⌘K` hint: "or press ⌘K to look around".

---

### 6.2 Features page: `/features`

**Purpose:** a single place for deep evaluation, aimed at the people listed in §2.1. One long page with a sticky sub-nav. It's split into `/features/:pillar` subroutes later, if SEO needs it (Q9).

```text
Hero: "Everything your team needs. Nothing it has to wait for."
      lede + [Start on Huriro Cloud] [Self-host]
Sticky pill sub-nav (scroll-spy, horizontally scrollable on mobile):
  Tasks · Docs · Chat · Inbox · Agents & AI · Search · Automations · Mobile & offline · Security & admin · Integrations · Self-host & cloud
```

**Section template** (`FeatureSection`). Sections alternate left and right on desktop and stack on mobile:

1. Eyebrow (pillar tile glyph + name), H2, lede.
2. A large **real screenshot** in a device frame (light or dark matched to the theme via `<picture>`), with numbered hotspots. Each hotspot has a tooltip and is keyboard-focusable.
3. A **capability grid** of 4–6 items. Each item has an icon, a title, one line of text, and an optional `Kbd` hint. Items carry `status: available | beta | soon` from the content model, and "Beta" / "Coming soon" badges are rendered automatically.
4. An optional "Works with" row of cross-links (for example, Inbox → "Convert to task", "Link to doc").

| Section | Key capabilities (only claim what has shipped; the content owner verifies each one) |
| :--- | :--- |
| **Tasks** | Projects, tasks, sub-tasks, relations, labels, custom statuses · Board, List, Timeline, Backlog, My work · Cycles and milestones · Keyboard moves (`H/L`) · GitHub PR links |
| **Docs** | Page tree and templates · Real-time co-editing with presence · Comments, mentions, suggestion mode (ADR-0027) · Databases with relations and formulas (ADR-0026) · Version history · Public share pages |
| **Chat** | Public and private channels, DMs, threads · Reactions, attachments, link previews · Mention tasks and docs to link them · Presence and availability (ADR-0035) |
| **Inbox** | Connected Gmail, Microsoft 365, and IMAP inboxes · Threading, assignment, collision detection · Internal notes, drafts, snooze · Convert to task or link a doc · "For me" triage, separate from shared mail (§17.2) |
| **Agents & AI** | MCP server (OAuth 2.1) · Agents as assignable principals · Write approvals · `huriro` CLI · Summaries and semantic search · Bring your own key or local models |
| **Search** | `⌘K` palette with typed operators (`@`, `#`, `in:`, `is:`) · Full-text and semantic search across tasks, docs, chat, and mail |
| **Automations** | Cross-pillar rules triggered by events (ADR-0028), for example "when a PR merges, close the task and post to #eng" · Loop and privilege guards. Badge: Beta or Soon (verify) |
| **Mobile & offline** | iOS and Android (Expo) · Opens offline instantly · Push notifications with deep links · PWA on desktop; native desktop app later |
| **Security & admin** | RLS isolation · Roles and ACLs · Audit log · Passkeys, 2FA, SSO, SCIM · GDPR export and erasure · Rate limits |
| **Integrations & importers** | A grid of logo cards: Linear, GitHub, Jira, Notion, Slack, Markdown, Gmail, Microsoft, OpenAI, Anthropic, Ollama |
| **Self-host & cloud** | A side-by-side summary linking to `/pricing` and the self-host docs |

**Persona switcher** near the end: tabs *Engineering · Product · Design · Support · Admins*. Each tab reorders and highlights the capabilities that persona cares most about (§2.1 "what must feel great"). The selected tab is stored in `?for=support`.

The page ends with a pricing teaser and the final CTA (shared components).

---

### 6.3 Pricing page: `/pricing`

**Core message:** **"Every feature, on every plan. Pay for operations, not features."** This comes straight from §2.5: one edition, no feature gating.

```text
                    Simple pricing. Every feature included.
        Self-host Huriro for free, or let us run it for $10 a workspace.
                                            [ USD | RWF ]    ← currency toggle (?currency=rwf)

┌──────────── Self-hosted ────────────┐ ┌════════ Huriro Cloud ═════════┐ ┌──── Support & services ────┐
│ $0  forever                          │ ║ $10 / workspace / month        ║ │ Let's talk                  │
│ Run it on your own infra             │ ║ Not per seat. ⓘ                ║ │ For larger teams and orgs   │
│ ✓ All features                       │ ║ ✓ All features                 ║ │ ✓ Priority support and SLA  │
│ ✓ AGPL-3.0, full source              │ ║ ✓ Managed updates and backups  ║ │ ✓ Assisted migration        │
│ ✓ Community support                  │ ║ ✓ Email support                ║ │ ✓ Onboarding sessions       │
│ [ Read self-host guide ]             │ ║ [ Start on Huriro Cloud → ]    ║ │ [ Contact us ]              │
│ $ curl … get.huriro.xyz ⧉            │ ║ Card · MTN MoMo · Airtel Money ║ │                             │
└──────────────────────────────────────┘ └════════════════════════════════┘ └─────────────────────────────┘
                              (Cloud card: border beam + aurora glow, "Recommended" badge)
```

**Plans** (from ADR-0024. Anything not in an ADR is an open question in §12):

| | Self-hosted | Huriro Cloud | Support & services *(Q3)* |
| :--- | :--- | :--- | :--- |
| Price | **$0**, forever | **Pro $15 / mo (25 seats)** · **Business $50 / mo (unlimited)** | Custom |
| Features | All | All | All |
| Who runs it | You | Us | Either |
| Updates and backups | `docker compose pull`; you configure backups (S3 and pgBackRest supported) | Managed, automated | Assisted |
| Support | Community (GitHub Discussions) | Email *(response target: Q4)* | Priority + SLA |
| Payment | n/a | Card or wallet via **Polar** (USD); **MTN MoMo / Airtel Money** via **IremboPay** (RWF) | Invoice |
| CTA | Read the self-host guide → `docs.huriro.xyz/self-host` | Start on Huriro Cloud → `app.huriro.xyz/sign-up` | Contact us → `mailto:` or form (Q3) |

**Components and sections:**

1. **Currency toggle (USD | RWF).** RWF shows "Pay in Rwandan francs with MTN MoMo or Airtel Money. Converted at the day's rate at checkout" **instead of a hard-coded RWF number**, because FX is resolved live by `UsdToRwfConverter` (ADR-0024). The toggle never auto-detects location (a static site has no geo data, and we don't track visitors). It defaults to USD and is remembered in the URL.
2. **"Not per seat" explainer.** A tooltip or popover: "One price for the whole workspace: invite your entire team." Seat or storage limits depend on Q1.
3. **Cost comparison calculator** *(scope depends on Q5)*. A slider for team size (1–200) compares "a typical stack: task tracker + wiki + team chat + shared inbox at list prices" with Huriro Cloud's flat $10. It shows monthly and yearly savings with a count-up animation (tabular figures). Competitor prices live in `content/stack-pricing.ts` with an `asOf` date and a source URL per row, plus a footnote. **Legal review is needed before naming competitors**; the fallback is to show category names only.
4. **Comparison table: "What's the difference?"** It has sticky column headers, and every row uses icon + text (no color-only cues). Groups:
   - *Product:* Tasks, Docs, Chat, Inbox, Agents/MCP, CLI and API, Mobile apps, SSO/SCIM, Audit log, AI (BYOK). Every row is **✓ Included** in every column. This is the visual proof that features aren't gated.
   - *Operations:* Hosting, Updates, Backups, Monitoring, Data location *(Q4)*, Uptime target *(Q4)*.
   - *Support:* Channel, Response time, Migration help.
   - On mobile, it collapses into a per-plan accordion (no horizontal scroll for non-essential content, §17.10).
5. **"Move freely" band.** "Start in the cloud and move to your own server later, or the other way around. Your data exports in open formats." This only ships if the export and import path exists (verify). Otherwise, the copy says "Export your data anytime" (GDPR export).
6. **FAQ** (shadcn `Accordion`, with the FAQPage schema in JSON-LD):
   - Is it really per workspace, not per seat?
   - What's the difference between self-hosted and Cloud?
   - Is there a free trial? *(Q2)*
   - How do I pay from Rwanda? (MoMo or Airtel push prompt, invoiced in RWF)
   - Can I pay in the mobile app? *(No. Billing is web-only, per ADR-0024. Upgrade at app.huriro.xyz.)*
   - Do AI features cost extra? (Bring your own key or a local model; we don't resell tokens. Confirm.)
   - Do you train models on my data? (No.)
   - What does AGPL-3.0 mean for my company?
   - Can I cancel anytime? What happens to my data?
   - Do nonprofits or education get a discount? *(Q13)*
7. Final CTA (shared).

**Optional, hidden behind a content flag until decided:** a monthly/annual billing toggle (Q2). The component gets built, but it doesn't render unless `plans.annual` is defined.

---

## 7. Content model and copy

### 7.1 Content lives in typed modules, not in JSX

The pattern is `apps/marketing/src/content/*.ts`. Strings are Lingui message descriptors (`msg\`…\``), and shapes are TypeScript `interface`s. Using maps instead of enums follows repo conventions.

```ts
// content/plans.ts (illustrative)
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'

export interface Plan {
	id: 'selfhost' | 'cloud' | 'services'
	name: MessageDescriptor
	priceUsdMonthly: number | null // null = custom / contact
	billingUnit: MessageDescriptor
	highlights: readonly MessageDescriptor[]
	cta: { label: MessageDescriptor; href: SiteHref }
	isRecommended: boolean
}

// FEATURE_STATUS is a map (no enums), drives "Beta" / "Coming soon" badges
export const FEATURE_STATUS = { available: 'available', beta: 'beta', soon: 'soon' } as const
```

Files: `plans.ts`, `comparison.ts`, `faq.ts`, `features.ts` (pillars → capabilities with `status`), `personas.ts`, `importers.ts`, `stack-pricing.ts` (with `asOf` and `sourceUrl`), `claims.ts`, `nav.ts`, `site.ts` (URLs built from the env module).

A Vitest **content invariants** test checks that:
- every plan has a CTA whose href starts with a known origin
- every `soon` feature has a badge
- every claim has a source
- FAQ IDs are unique
- every `stack-pricing` row has an `asOf` date less than 180 days old (otherwise it's flagged)

### 7.2 Voice and microcopy

This follows §17.13 (sentence case, outcome verbs, no blame), plus:
- **Confident, concrete, calm.** Avoid "revolutionary", "supercharge", and "AI-powered" as filler. Say what the product actually does: "Converts an email to a task in one click."
- **Second person, present tense.** Short sentences, and one idea per sentence.
- **Numbers as proof**, always with units and context, using tabular figures.
- **CTAs:** "Start on Huriro Cloud", "Read the self-host guide", "Copy install command", "Compare plans", "Contact us". Never "Learn more" on its own, and never "Submit".

### 7.3 Claims register (`content/claims.ts`)

Each performance, security, or compliance claim on the site has an `id`, its display text, a `source` (benchmark script such as `bench:g7`, a test file, an ADR, or a doc URL), and a `verifiedAt` date. Components render claims **only by ID**, so a claim that hasn't been verified can't appear. Examples: local write ≤ 1 frame (§2.4), cross-device sync < 1 s (§1.3), self-host ≤ 10 min (§1.3). Each of these has to be measured on a release build before it goes on the site.

---

## 8. Architecture

### 8.1 Folder structure

```text
apps/marketing/
├── AGENTS.md                      # package rules (copy of §8–§10 essentials)
├── package.json                   # @huriro/marketing, scripts: dev/build/lint/typecheck/test/test:e2e/gen/gen:check
├── vite.config.ts                 # tailwind + tanstackStart({ prerender }) + react
├── tsconfig.json · biome.json     # extend packages/config
├── lingui.config.ts               # marketing catalog → packages/i18n
├── public/
│   ├── fonts/                     # self-hosted woff2 (Inter, JetBrains Mono, optional Instrument Serif)
│   ├── screens/                   # generated product screenshots (AVIF/WebP, light/dark/locale)
│   ├── og/                        # build-generated OG images
│   ├── brand/                     # logo SVGs (light/dark), favicon set, apple-touch
│   └── robots.txt                 # sitemap.xml generated at build
├── scripts/
│   ├── generate-og.ts             # satori + resvg per route/locale
│   └── fetch-repo-stats.ts        # stars/contributors baked into content at build
└── src/
    ├── router.tsx · start.ts
    ├── routes/
    │   ├── __root.tsx             # html shell, theme script (hashed), fonts, header/footer, palette mount
    │   ├── index.tsx              # landing
    │   ├── features.tsx
    │   ├── pricing.tsx
    │   └── $locale/…              # fr / rw mirrors (see §9.2)
    ├── components/
    │   ├── ui/                    # shadcn primitives: button, badge, accordion, tabs, toggle-group, tooltip,
    │   │                          #   navigation-menu, sheet, dialog, command, slider, separator, kbd
    │   ├── layout/                # site-header, mega-menu, mobile-nav, site-footer, theme-toggle, locale-switcher
    │   ├── brand/                 # logo, tile-mark (animated, pillar-aware), tile-glyph, tile-lattice
    │   ├── effects/               # aurora-glow, grain-overlay, spotlight-card, border-beam, reveal, marquee
    │   ├── command-palette/       # site-command-palette (lazy), palette-items, use-palette-shortcut
    │   ├── product-mock/          # app-frame, board-mock, doc-mock, chat-mock, inbox-mock,
    │   │                          #   approval-card-mock, terminal-mock, presence-cursor, demo-timeline
    │   ├── shared/                # section, section-heading, eyebrow, cta-group, copy-command, claim, screenshot-frame
    │   └── sections/
    │       ├── landing/           # hero, hero-product-demo, import-strip, consolidation, pillars-showcase,
    │       │                      #   connected-graph, speed, agents, security-bento, open-source, pricing-teaser, final-cta
    │       ├── features/          # features-hero, feature-subnav, feature-section, capability-grid,
    │       │                      #   hotspot-screenshot, persona-switcher, integrations-grid
    │       └── pricing/           # pricing-hero, currency-toggle, plan-card, plan-grid, cost-calculator,
    │                              #   comparison-table, comparison-accordion, move-freely, pricing-faq
    ├── content/                   # typed content modules (§7.1)
    ├── lib/                       # cn, site-urls, seo (meta/og/json-ld builders), analytics, motion presets
    ├── stores/                    # ui-store.ts (zustand: paletteOpen, mobileNavOpen)
    └── styles/
        ├── globals.css            # imports tailwind + token css + marketing-theme.css
        └── marketing-theme.css    # additive @theme layer (§4.3)
```

Each section component is a **named-export function component** with a props `interface`, and it reads from `content/*`. This keeps components focused on presentation and lets copy change without touching layout.

### 8.2 Rendering model

- Every route is **prerendered to static HTML** at build time. React hydrates only so the interactive islands work (palette, tabs, calculator, demos).
- Heavy islands (`HeroProductDemo`, `SiteCommandPalette`, `CostCalculator`, `ConnectedGraph`) are **code-split** and hydrated on idle or when visible. Each one ships with a server-rendered static fallback, so nothing shifts when it hydrates (CLS stays 0).
- A theme bootstrap inline script sets `.dark` before first paint, so there's no flash of the wrong theme. It's allowed by its **CSP hash**.

### 8.3 Repository integration

- **Turborepo:** the `lint`, `typecheck`, `test`, `build`, and `gen:check` scripts mean `bun run verify` covers the marketing app automatically.
- **dependency-cruiser:** `apps/marketing` may import `@huriro/design-tokens`, `@huriro/i18n`, and `@huriro/env`. It may **not** import `apps/*`, `@huriro/db`, `@huriro/sync-client`, `@huriro/editor`, or server code. A rule is added for this.
- **License gate:** new deps (`motion`, `satori`, `@resvg/resvg-js`, fonts) are checked against the allowlist.
- **Bundle gate:** extend `scripts/check-bundles.ts` with a **marketing budget** (§8.4). Side note: the script currently points at `apps/web/.output`, but the app was renamed `apps/platform`. Fix this in the same PR.
- **Shared-code gate:** not affected (it measures mobile against packages).

### 8.4 Performance budgets (CI-enforced)

| Metric | Budget |
| :--- | :--- |
| Initial JS (gzipped, landing) | **≤ 90 KB**, with islands lazy-loaded |
| Total CSS (gzipped) | ≤ 30 KB |
| Fonts preloaded | ≤ 2 files, ≤ 90 KB total |
| Landing page weight (first load, excluding lazy screenshots) | ≤ 450 KB |
| LCP (mobile, simulated 4G) | ≤ 1.8 s |
| CLS | ≤ 0.05 |
| INP | ≤ 200 ms |
| Lighthouse (perf / a11y / best practices / SEO) | ≥ 95 / 100 / 100 / 100 |

---

## 9. Cross-cutting requirements

### 9.1 SEO

- Each route has a `head()` with title, description, canonical URL, OG/Twitter tags, a generated OG image, and `hreflang` alternates.
- JSON-LD: `Organization` and `WebSite` (root), `SoftwareApplication` with an `Offer` ($0 self-host, $10 Cloud) on `/pricing`, and `FAQPage` on `/pricing`.
- `sitemap.xml` (with all locales) and `robots.txt` are generated at build. Structure is semantic: one `h1` per page and real landmarks.
- Titles: "Huriro: the open-source workspace for tasks, docs, chat, and inbox", "Features · Huriro", "Pricing · Huriro".

### 9.2 Internationalization

- Launch with English. French and Kinyarwanda follow once copy settles (§17.13a). Routes are `/` (en), `/fr/…`, `/rw/…`. The locale switcher keeps the current path. Locales are **never** auto-redirected by `Accept-Language`, but a dismissible suggestion banner is shown.
- Pseudo-locale (accented, 30% longer, RTL) runs in visual regression to catch truncation and mirroring bugs. Display headlines get `hyphens: auto` with a `lang` attribute.

### 9.3 Accessibility (WCAG 2.2 AA, §17.10)

- Skip link, landmarks, visible focus ring (2 px, offset 2 px, using the tile shape for primary CTAs), and route-change focus moves to the H1.
- Every demo is `aria-hidden` and paired with a text equivalent. Motion is pausable and respects `prefers-reduced-motion`. No content appears only on hover (hotspots also respond to focus and tap).
- Contrast checked in both themes, especially `brand` text on dark and the agent cyan on light. Targets are ≥ 24 px (≥ 44 px on mobile nav and CTAs).
- Pricing table: real `<table>` with `<th scope>`, and ✓ / — icons with visually hidden text.

### 9.4 Privacy and security

- **No cookies.** Theme and locale live in `localStorage` or the URL. Analytics are cookieless and first-party, so no consent banner is needed. Verify the analytics tool's configuration (Q14).
- Strict **CSP** (no inline scripts except hashed ones, `connect-src` limited to the analytics origin), plus HSTS (preload), `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`. All set as CDN headers.
- No third-party embeds (no YouTube, no font CDNs). Product videos, if added, are self-hosted with posters and `preload="none"`.
- No secrets in the bundle. Env values are public URLs only, validated by `packages/env`.

---

## 10. Integration with Huriro Cloud (`app.huriro.xyz`)

| Concern | Decision |
| :--- | :--- |
| CTA targets | `${PLATFORM_URL}/sign-up` and `/sign-in`, built only through `lib/site-urls.ts`. Pricing CTAs append `?plan=cloud` so onboarding can show the billing step (needs a small platform change: read the param and skip nothing else). |
| Attribution | Append `utm_source=huriro.xyz&utm_medium=<section>` to CTAs for funnel analysis. No visitor IDs. |
| Signed-in awareness | **None in v1.** The session cookie is scoped to `app.huriro.xyz`, and the marketing site stays cookie-free. The header always says "Sign in", and the platform redirects signed-in users straight to their workspace. |
| Mobile app links | App Store and Play Store badges (when published) on `/features#mobile` and in the footer. No billing links in the apps (ADR-0024). |
| Shared visual identity | The same token package and logo assets. The platform's auth pages (`sign-in`, `sign-up`) should adopt the marketing aurora and tile lattice for continuity. This is a follow-up task in `apps/platform`. |

---

## 11. Delivery phases

Each phase ends with something shippable to a preview URL, and `bun run verify` stays green the whole time.

| Phase | Scope | Acceptance criteria |
| :--- | :--- | :--- |
| **P0: Foundations** (≈ 4–5 days) | Scaffold `@huriro/marketing` (TanStack Start prerender, Tailwind, tokens, marketing theme layer); fonts and fallback metrics; shadcn primitives; header, mega menu, mobile nav, footer, theme toggle; `packages/env` marketing module; Lingui catalog; SEO helpers, sitemap, robots; CI (bundle budget, Playwright + axe, Lighthouse CI); dependency-cruiser rule; fix the `check-bundles` path | Empty pages deploy to a preview URL; Lighthouse ≥ 95; zero axe violations; the boundary rule blocks importing `apps/platform` |
| **P1: Design spike** (≈ 2 days) | High-fidelity hero and one pillar section in both themes; test the typography pairing (with or without the serif accent, Q11); tune aurora, grain, and lattice | Founder sign-off on visual direction **before** building the rest |
| **P2: Landing** (≈ 7–9 days) | S1–S11, product-mock library, hero demo timeline, site command palette, copy-command, claims register | All sections responsive from 320 px to 1920 px; reduced-motion path verified; LCP ≤ 1.8 s; initial JS ≤ 90 KB |
| **P3: Pricing** (≈ 3–4 days) | Plan cards, currency toggle, comparison table and accordion, FAQ with JSON-LD, calculator (if Q5 = yes) | CTAs resolve to the correct platform URLs (e2e); table passes the screen-reader check; content invariants pass |
| **P4: Features** (≈ 5–6 days) | Sticky sub-nav with scroll-spy, feature sections, hotspot screenshots, persona switcher, integrations grid; Playwright screenshot-capture script against a seeded demo workspace | Every capability has a `status`; screenshots regenerate with one command; deep links (`/features#inbox`) land correctly below the sticky header (2.4.11) |
| **P5: Polish & launch** (≈ 3–4 days) | OG image generation, motion polish, visual regression baselines (both themes and the pseudo-locale), CDN headers and redirects, analytics, legal pages linked, DNS cutover for `huriro.xyz` | Launch checklist (below) fully ticked |
| **P6: Localize** (after launch) | French and Kinyarwanda catalogs, `hreflang`, locale switcher enabled | Pseudo-locale and real locales pass visual regression |

**Launch checklist:** legal pages live · every claim verified · competitor pricing reviewed (if shown) · CSP and HSTS headers verified · `www` → apex redirect · convenience redirects · 404 page (with the tile mark and palette hint) · favicon and manifest · OG cards checked in Slack, X, and LinkedIn previews · sign-up funnel tested end-to-end against production `app.huriro.xyz`.

---

## 12. Open questions (decisions needed)

| # | Question | Default if undecided |
| :- | :--- | :--- |
| **Q1** | Does Cloud at $10 / workspace / month have **seat, storage, or attachment limits**? | Show "Unlimited members" only if confirmed; otherwise say "Fair-use storage" and link to the FAQ |
| **Q2** | **Free trial** (length?) and **annual billing** (discount?)? | No trial copy, primary CTA "Get started"; annual toggle hidden |
| **Q3** | Do we offer a **Support & services** tier (priority support, SLA, migration help), and how do people contact us (email or form)? | Show the third card with "Contact us" → `mailto:` |
| **Q4** | Cloud **data region(s)**, **uptime target**, and **support response time**? | Omit these rows until defined |
| **Q5** | Show a **cost calculator that names competitors** (needs legal review), category names only, or skip it? | Categories only, with an `asOf` footnote |
| **Q6** | Create a shared **`packages/ui`** (shadcn primitives used by platform, marketing, and later docs)? That's a cross-cutting change and needs an ADR. | Local `components/ui` in marketing for v1, revisit when the docs site starts |
| **Q7** | Promote marketing tokens (display scale, glow, agent accent) into `packages/design-tokens`? | Keep them local until a second consumer exists |
| **Q8** | **Hosting:** Cloudflare Pages vs Netlify vs a self-hosted Caddy container on Huriro infra? | Cloudflare Pages (free static hosting, preview deploys, header and redirect rules) |
| **Q9** | Single `/features` page vs per-pillar subpages for SEO? | Single page in v1; IA leaves room for `/features/:pillar` |
| **Q10** | Use the *ihuriro*, "the meeting place" brand story, and with what exact wording? | Hero headline option 1 without the explicit etymology; etymology goes on a future About page |
| **Q11** | Include the **serif accent** typeface, or keep a pure-Inter look? | Decided in the P1 design spike |
| **Q12** | Do we have any customers or design partners whose logos or quotes we can use? | No social proof section until we have real, permitted quotes |
| **Q13** | Nonprofit, education, or open-source project discounts? | No public discount; FAQ answer says "contact us" |
| **Q14** | Analytics tool and hosting (Umami vs Plausible CE), or none at launch? | Self-hosted Umami, cookieless |
| **Q15** | Does the **cloud ↔ self-host migration** (export from one, import to the other) exist today? | Copy says "Export your data anytime" only |

---

## 13. Later (out of scope, IA ready)

`/changelog` (generated from releases) · `/blog` · `/customers` · `/vs/{linear,notion,slack,front}` comparison pages · `/about` and `/brand` (logo downloads, trademark policy) · `/security` (trust center: subprocessors, pentest summary, responsible disclosure) · `/open-source` (contributor wall, roadmap) · status page · interactive "try without signing up" demo workspace (a read-only seeded tenant on the platform).
