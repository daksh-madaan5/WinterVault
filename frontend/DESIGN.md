# WinterVault Frontend Design Reference

Status: Active implementation guide (`WP10` foundation for `WP08` and `WP09`)

Visual direction: **Alpine Ledger & Spatial Workbench**

---

## 1. Chosen Design Direction

WinterVault is a deterministic mathematical decision-support workspace for district supply officers planning winter grain prepositioning across remote mountain settlements in Zanskar, Ladakh.

The interface uses an **Alpine Ledger & Spatial Workbench** aesthetic:

- **Direct operational opening:** Opens immediately into the live planning workspace with zero marketing hero banners or decorative chrome.
- **Tactile alpine contrast:** Grounds navigation in a deep evergreen command rail (`#0F291E`), pairs it with an electric lime primary action accent (`#9FE870`) anchored by deep pine ink (`#0B1F16`), and places planning data on a cool sage-white canvas (`#F5F8F4`) with crisp white ledger surfaces (`#FFFFFF`) separated by `1px` hairlines (`#D6E0D5`).
- **Spatial clarity over card clutter:** Avoids nested card-in-card cages, generic KPI walls, and decorative badges. Uses whitespace, `1px` structural dividers, tabular numerals, and clear semantic hierarchy so judges and supply officers immediately grasp network bottlenecks, fairness constraints, and solver outcomes.
- **Honest scientific communication:** Data provenance (`historical`, `synthetic`, `derived`, `forecast`, `operator`), contextual weather caveats, staleness warnings, and infeasibility diagnostics are first-class architectural elements rather than footnotes.

---

## 2. Design Research & Key Lessons

Research drew from OpenDesignMD (`designs.json`), design system standards, spatial tools, and operational platforms:

| Reference | Key takeaway applied to WinterVault |
|---|---|
| **Wise** (`wise.com`, OpenDesignMD) | High-contrast forest-green and `#9FE870` lime palette where bright lime is strictly paired with dark pine ink (`#0B1F16`), never white text, and operational tools sit on pure white over sage neutrals. Rejected Wise's marketing poster layout in favor of an operational ledger. |
| **Felt** (`felt.com`) | Spatial-first workbench where the map canvas commands visual priority, paired with compact contextual inspection panels and clear layer legends rather than cluttered GIS toolbars. |
| **Linear & Vercel** (`linear.app`, `vercel.com`) | Crisp `1px` structural hairlines, restrained surface elevation, tight typographic hierarchy, and single-purpose action controls without nested bordered boxes. |
| **IBM Carbon & USWDS** (`carbondesignsystem.com`, `designsystem.digital.gov`) | Operational data-table rigor, non-color-only status indicators (icon + shape + label), explicit WCAG AA contrast (`4.5:1` text, `3:1` UI boundaries), and clear warning/error banners for high-consequence decisions. |
| **Mercury & TradingView** (`mercury.com`, `tradingview.com`) | Light-mode financial/operational density using `tabular-nums`, generous whitespace around dense tables, and clear separation between editable inputs and verified output summaries. |

---

## 3. Color System

All tokens are defined in `frontend/src/index.css` under `:root` with explicit `color-scheme: light` so host browser dark-mode preferences never override light-mode headings or inputs.

### Brand & Surface Tokens

| Token | Hex | Usage | Contrast note |
|---|---|---|---|
| `--color-rail-bg` | `#0F291E` | Left workflow rail & dark structural header | Primary anchor surface |
| `--color-rail-surface` | `#173B2C` | Active rail item / secondary rail block | Clear separation inside rail |
| `--color-rail-border` | `#244F3D` | Subtle `1px` dividers inside rail | >= 3:1 structural boundary |
| `--color-rail-ink` | `#F2F7F3` | Primary text on rail | `13.9:1` on `#0F291E` |
| `--color-rail-muted` | `#B5C9BD` | Secondary labels on rail | `8.5:1` on `#0F291E` |
| `--color-accent-lime` | `#9FE870` | Primary CTA fill, active rail indicator bar | **Never** used with white text |
| `--color-accent-lime-hover` | `#8CD95C` | Primary CTA hover fill | Paired with `#0B1F16` ink |
| `--color-accent-ink` | `#0B1F16` | Text & icons on `#9FE870` lime | `12.1:1` (WCAG AAA) |
| `--color-canvas` | `#F5F8F4` | Main application background | Soft sage-tinted off-white |
| `--color-surface` | `#FFFFFF` | Ledger panels, tables, map frame, inputs | Primary content layer |
| `--color-surface-subtle` | `#EDF3EC` | Table headers, inspector inset bands | Subtle grouping tint |
| `--color-border` | `#D3DED2` | `1px` hairlines & panel dividers | Clean non-heavy separation |
| `--color-border-strong` | `#8FA696` | Form input borders & interactive bounds | >= 3:1 non-text contrast |
| `--color-ink` | `#102018` | Primary headings & data values | `16.2:1` on `#FFFFFF` |
| `--color-ink-secondary` | `#3B5246` | Supporting body text & descriptions | `8.1:1` on `#FFFFFF` |
| `--color-ink-muted` | `#526A5D` | Units, captions, timestamps | `5.6:1` on `#FFFFFF` |

### Semantic Status Tokens (Never green for all states)

| Semantic state | Ink | Background | Border | Paired icon/shape |
|---|---|---|---|---|
| **Optimal / Verified / Fresh** | `#14532D` | `#ECFDF3` | `#86EFAC` | Check circle |
| **Caution / Stale / Warning** | `#7C2D12` | `#FFF7ED` | `#FDBA74` | Warning triangle |
| **Infeasible / Closed / Error** | `#991B1B` | `#FEF2F2` | `#FCA5A5` | Octagon / slash |
| **Contextual / Forecast / Derived** | `#0C4A6E` | `#F0F9FF` | `#7DD3FC` | Info / cloud icon |
| **Synthetic / Neutral Provenance** | `#334155` | `#F1F5F9` | `#CBD5E1` | Tag / document icon |

---

## 4. Typography

- **Families (strictly 2):**
  1. `Plus Jakarta Sans` (weights 600, 700): Brand wordmark, page `<h1>`, section `<h2>`, key metric readouts.
  2. `IBM Plex Sans` (weights 400, 500, 600): All body copy, navigation, form controls, tables, and numeric columns (`font-variant-numeric: tabular-nums`).
- **Scale discipline (exempt `<h1>` and brand wordmark; 3 body steps + 1 compact dense-table step):**
  - Brand wordmark: `1.125rem` (18px), weight 700, `-0.02em`.
  - Page `<h1>`: `1.625rem` (26px), weight 700, `-0.025em`, line-height `1.2`.
  - `--text-heading` (`<h2>`): `1.0625rem` (17px), weight 600, `-0.015em`, line-height `1.35`.
  - `--text-body`: `0.9375rem` (15px), line-height `1.5` (all prose, buttons, inputs, nav items).
  - `--text-sm`: `0.8125rem` (13px), line-height `1.4` (table cells, provenance labels, units, metadata). Zero text below `13px` above the fold.
- **Rules:** Sentence case for all UI labels and column headers. No `ALL CAPS` eyebrow kickers perched above headings. Units explicitly labeled everywhere (`kg`, `kg/day`, `days`, `km`, `°C`, `cm`).

---

## 5. Information Hierarchy & Navigation Architecture

- **Persistent Left Command Rail (256px desktop, collapsible popover on mobile):**
  1. Brand lockup (`WinterVault` + `Zanskar Valley, Ladakh`).
  2. Sequential workflow navigation (`Overview`, `Scenario Builder`, `Optimize`, `Compare`, `Supply Plan`) using `aria-current="page"`, text + icon + left lime indicator bar.
  3. Compact Solve Action Dock displaying live active dispatch budget, coverage target, primary `Run optimization` button, and solver/staleness indicator.
  4. Persistent weather freshness summary and `Advisory planning only` footer notice.
- **Top Context Strip (sticky 56px):** Active network metadata (`WH_PADUM`, community/road/scenario counts), active request staleness state, and (in development mock mode only) a fixture scenario selector for deterministic testing of all contract outcomes.
- **Main Stage (`<main>`):**
  - Global caution/error banners appear directly above the active view when triggered.
  - Asymmetric split layouts (e.g., 60/40 map-to-inspector on `Overview`) replace uniform card grids.
  - Sections begin directly with `<h1>` or `<h2>` and clear `1px` rules.

---

## 6. Interaction Principles

1. **In-flight race safety:** Clicking `Run optimization` or `Preview operator plan` captures an immutable `structuredClone(requestDraft)` snapshot, increments a monotonic sequence ID (`activeOptimizeSeq` / `activeSimulateSeq`), and disables duplicate manual submission while pending. Superseded responses are discarded silently.
2. **Immediate stale detection:** Any edit to `requestDraft` after a solve immediately marks `isResultStale = true` by comparing `requestDraft` against `lastSolvedRequest`. Even if the user edits mid-solve, the arriving result is bound to its submitted snapshot and flagged stale immediately.
3. **Zero silent relaxation or fake math:** The frontend never normalizes scenario weights silently, never clips infeasible operator allocations, never infers isolation days from weather or post-dispatch road closures, and never computes fake optimization plans in JavaScript.
4. **Honest provenance preservation (ADR 011):** Editing operational fields updates `warehouse_operational_source`, `Community.operational_source`, or `Road.operational_source` transparently, describing mixed provenance in `reference` rather than relabeling unchanged synthetic/historical defaults as verified field data.
5. **Brisk, restrained motion:** Interactive state transitions use `150ms cubic-bezier(0.22, 1, 0.36, 1)` on explicit properties (`background-color`, `border-color`, `color`, `opacity`, `transform`), never `transition: all`, and disable under `@media (prefers-reduced-motion: reduce)`.

---

## 7. Reusable Component Conventions (`WP10` -> `WP08` / `WP09`)

Shared primitives live under `frontend/src/app/components/` and are exported for `WP08` (`features/scenarios/`, `features/maps/`) and `WP09` (`features/results/`):

- `StatusIndicator`: Icon + semantic tint + text label for solver status, weather freshness, and road state (never color alone).
- `SourceBadge`: Structured provenance tag displaying `Source.kind` (`historical`, `synthetic`, `derived`, `forecast`, `operator`) with inspectable `reference` and UTC/IST `as_of`.
- `AlertBanner`: Accessible `role="alert"` / `role="status"` banner for stale results, API errors (`error.code`, `details[].path`, `request_id`), and dev mock mode notices.
- `DataTableContainer`: Keyboard-focusable (`tabindex="0"`) `role="region"` scrollable table wrapper with sticky `<thead>` and semantic `<caption>`.
- `MetricPair`: Clean borderless or hairline-separated metric row with `tabular-nums` and explicit unit suffix.

---

## 8. Accessibility Requirements

- **Landmarks & Skip Link:** Single `<main>`, `<header>`, `<nav aria-label="Primary">`, `<aside>`, and a visually hidden skip link targeting `<h1 id="main-content" tabindex="-1">`.
- **Keyboard & Focus:** Full keyboard operability with high-contrast `:focus-visible` `outline: 2px solid #14532D` (or `#9FE870` on dark rail) and `outline-offset: 2px`. Minimum interactive target size `36px` (well above WCAG `24x24px`).
- **Live Announcements:** Dedicated `aria-live="polite"` status region for solve progress, stale transitions, and mock mode switches; `role="alert"` for validation and API errors.
- **Document Titles:** `document.title` updates on view switch (e.g., `Overview | WinterVault`).
- **Forced Colors Mode:** `@media (forced-colors: active)` preserves borders, active navigation outlines, and focus rings using system color keywords (`CanvasText`, `Highlight`).

---

## 9. Responsive Behavior

- **Desktop (`>= 1024px`):** Fixed 256px left command rail + fluid main workspace (`max-width: 1440px`), 2-column spatial splits on `Overview` and `Scenario Builder`.
- **Tablet (`768px–1023px`):** Collapsible top navigation bar with native popover menu; 2-column splits collapse cleanly to single-column stacked panels.
- **Mobile (`390px–767px`):** Compact top header with menu button (`popovertarget`) and quick solve trigger, full-width workspace panels, horizontally scrollable data tables with sticky first column, zero horizontal page overflow.

---

## 10. Required Application States

| State | Visual & functional treatment |
|---|---|
| `loading_seed` | Skeleton placeholders preserving layout geometry; solve CTA disabled. |
| `idle` (no solve yet) | Seeded Zanskar network loaded; clear prompt on `Compare`/`Plan` directing officer to run `Optimize`. |
| `optimizing` / `simulating` | Duplicate submit button disabled (`aria-busy="true"`), progress skeleton, live status announcement. |
| `200 optimal` (fresh) | Verified green status indicator, full `Compare` and `Plan` views enabled, CSV export unlocked. |
| `200 optimal` (stale) | Amber stale-result banner on `Compare` and `Plan`; metrics read exclusively from `lastSolvedRequest`; CSV export disabled. |
| `200 infeasible` | Crimson infeasibility panel displaying `maximum_feasible_minimum_coverage` and solver `warnings`; zero false plan; CSV export disabled. |
| `200 timeout` / `200 error` | Clear failure panel naming stage/reason from `warnings`, `run_id`, and `runtime_ms`; never auto-retried; CSV export disabled. |
| `422 INVALID_INPUT` | Inline field-level error list mapped from `error.details[].path` + `reason`; no auto-retry. |
| `400 / 413 / 429 / 500 / 503 / 504` | Typed error banner with `code`, `message`, `request_id`, and bounded manual retry only for transient errors (`429`, `503 SERVICE_UNAVAILABLE`, `504`, network drops), never for `503 SOLVER_TIMEOUT` or `4xx`. |
| Weather `stale` / `unavailable` | Explicit amber/slate weather indicator; never blocks manual scenario editing or optimization. |
| Dev Mock Mode (`VITE_USE_MOCK_API=true` in dev) | Explicit banner and fixture selector; **strictly disabled in production builds** (`import.meta.env.PROD` forces mock mode off). |
