---
version: '1.0'
name: WinterVault — Alpine Field Manual
description: A high-contrast, tactile, editorial winter supply planning workspace.
colors:
  canvas: '#F8F6EF'
  surface: '#FFFFFF'
  surface-soft: '#F0ECE2'
  ink: '#111111'
  body: '#3D3D3D'
  muted: '#62625D'
  rail: '#111111'
  on-rail: '#FFFFFF'
  border: '#D5D0C5'
  border-strong: '#77776F'
  action: '#63C8C1'
  action-hover: '#ABE4DE'
  action-strong: '#267B7A'
  action-soft: '#D5F2EF'
  on-action: '#111111'
  deep-teal: '#1A3A3A'
  lavender: '#B8A4ED'
  peach: '#FFB084'
  ochre: '#E8B94A'
  success: '#21633F'
  success-soft: '#E4F1E7'
  warning: '#805000'
  warning-soft: '#FFF0CE'
  error: '#A12626'
  error-soft: '#FCE8E5'
  info: '#245B82'
  info-soft: '#E6EFF7'
  focus: '#176B70'
  disabled: '#E6E3DC'
  on-disabled: '#62625D'
typography:
  display: {fontFamily: 'Bebas Neue, Impact, sans-serif', fontSize: 56px, fontWeight: 400, lineHeight: 1.05, letterSpacing: 0.01em}
  page-title: {fontFamily: 'Bebas Neue, Impact, sans-serif', fontSize: 44px, fontWeight: 400, lineHeight: 1.08}
  section: {fontFamily: 'Inter, system-ui, sans-serif', fontSize: 24px, fontWeight: 600, lineHeight: 1.3}
  title: {fontFamily: 'Inter, system-ui, sans-serif', fontSize: 18px, fontWeight: 600, lineHeight: 1.4}
  body: {fontFamily: 'Inter, system-ui, sans-serif', fontSize: 16px, fontWeight: 400, lineHeight: 1.55}
  ui: {fontFamily: 'Inter, system-ui, sans-serif', fontSize: 14px, fontWeight: 500, lineHeight: 1.45}
  caption: {fontFamily: 'Inter, system-ui, sans-serif', fontSize: 13px, fontWeight: 400, lineHeight: 1.5}
  technical: {fontFamily: 'IBM Plex Mono, monospace', fontSize: 13px, fontWeight: 400, lineHeight: 1.5}
  metric: {fontFamily: 'IBM Plex Mono, monospace', fontSize: 32px, fontWeight: 500, lineHeight: 1.2}
  editorial: {fontFamily: 'Source Serif 4, Georgia, serif', fontSize: 17px, fontWeight: 400, lineHeight: 1.6}
spacing: {xxs: 4px, xs: 8px, sm: 12px, md: 16px, lg: 24px, xl: 32px, xxl: 48px, section: 64px}
rounded: {xs: 4px, sm: 6px, md: 8px, lg: 12px, feature: 16px, pill: 9999px}
components:
  button-primary: {backgroundColor: '{colors.action}', textColor: '{colors.on-action}', rounded: '{rounded.md}', height: 44px, padding: '10px 16px', typography: '{typography.ui}'}
  button-secondary: {backgroundColor: '{colors.surface}', textColor: '{colors.ink}', rounded: '{rounded.md}', height: 44px, padding: '10px 16px'}
  panel: {backgroundColor: '{colors.surface}', textColor: '{colors.ink}', rounded: '{rounded.md}', padding: 24px}
  feature-panel: {backgroundColor: '{colors.deep-teal}', textColor: '{colors.on-rail}', rounded: '{rounded.lg}', padding: 24px}
  input: {backgroundColor: '{colors.surface}', textColor: '{colors.ink}', rounded: '{rounded.sm}', height: 44px, padding: '10px 12px'}
---

# WinterVault — DESIGN.md

**Status:** Proposed visual specification for the frontend recreation; user-selected influence ratio, implementation details subject to review. **Scope:** presentation and interaction design, not changes to frozen product behavior. **Design language:** Alpine Field Manual.

## 1. Product purpose and precedence
WinterVault helps a regional supply officer explore advance food-grain distribution in winter-isolated Zanskar communities under limited stock, road capacity, storage and equity constraints. It is an advisory simulation, not a dispatch service, live government inventory or road-closure forecasting system. Optimize for decision quality, legibility, trust and completion of the five-screen workflow. A judge should understand the case study without a tutorial. Do not introduce a marketing landing page, login, fake live feeds or physical dispatch controls.

Read current repository AGENTS.md, GEMINI.md, CLAUDE.md, architecture/PRD.md, FRONTEND_SPEC.md, API_CONTRACT.md, DATA_CONTRACTS.md, OPTIMIZATION_ENGINE.md, TESTING_PROTOCOL.md, management/WORK_PACKAGES.md, INTEGRATION_PLAN.md and current handoffs before implementation. Frozen contracts and verified behavior override this visual document. The supplied ZIP is a historical snapshot; inspect current main for differences and record conflicts rather than changing contracts. Preserve existing route URLs, API adapter, workspace ownership, tests, fixtures, solver, deployment and provenance. No parallel state store or client solver.

## 2. Research synthesis and influence budget
| Reference | Weight | Owns | Do not import |
|---|---:|---|---|
| Capy | 50% | Carbon rail, precise alignment, condensed display, mono metadata, rectangular frames, teal action, black/white contrast | Mascot, logo, newsletter, promotional strips, tiny text, low-contrast white-on-teal |
| Clay | 30% | Warm paper, tactile miniature terrain, selective lavender/peach/ochre, friendly forms, modest rounding | Marketing card rainbow, proprietary font, characters, giant sales hero, pricing |
| Anthropic | 20% | Editorial hierarchy, explanatory serif passages, rules, readable measures, honest evidence and quiet pacing | Article-only navigation, giant empty margins, serif in dense forms, invented brand tokens |

Weights express decision ownership, not pixel coverage or measurable visual similarity. When references conflict, operational usability wins, then Capy for structure, Clay for warmth, Anthropic for explanatory content. One coherent light theme. Dark rail is structural, not dark mode. Do not create three themes. The reference guides describe public marketing pages, not their authenticated applications. This document supplies original application states and responsive rules missing from the captures.

## 3. Visual principles
- Technical, grounded, warm, deliberate; never cute at the expense of seriousness. One primary action per task area. Let real maps and evidence be the visual centerpiece.
- Use a warm canvas, white working surfaces and thin rules. Dark contrast panel only for a key verified result or case-study context, not every metric. No gradients, glass, neon, excessive shadows, floating decoration, ubiquitous pills or generic AI dashboard bento.
- Use accent colors in small analytical marks, scenario identifiers and original illustrations, not as a substitute for severity. Prefer whitespace and rules over nested cards. Use borders for actual grouping.
- Preserve dense useful content; do not require scrolling past an illustration to reach primary controls.

## 4. Token usage and typography
YAML above is the canonical proposed visual token set. Map to CSS custom properties and Tailwind theme; use semantic aliases instead of repeating hex. Teal action uses carbon text; dark teal links on light surfaces. Validate actual foreground/background pairs, including map overlays and focus rings. Border-strong for essential control boundaries; hairline border only for decorative separation. Disabled controls remain legible and explain prerequisites. Status colors are not brand colors. Never use white text on pale teal, peach, lavender or ochre without measured contrast.

Use Bebas Neue for short page titles only; Inter for all navigation, controls, body and tables; IBM Plex Mono for numeric data, units where useful, IDs and technical labels; Source Serif 4 for a short explanatory paragraph or methodology, never form labels. Four roles, at most three families visible in a typical view. Prefer local licensed WOFF2 with font-display swap, subset where appropriate, retain license files. No proprietary ABC Social Mono, Plain Black or copied brand font files. If fonts unavailable, use declared fallbacks. Numbers use tabular figures; keep units adjacent and align decimal values. No body text below 13px; 16px form text on mobile to avoid zoom. Page titles 44px desktop, 36px tablet, 32px mobile; hero 56px only where justified. Long headings wrap naturally; avoid all-caps paragraphs. Editorial reading measure 55–75 characters.

## 5. Layout and navigation
Desktop >=1200px: 224px persistent carbon rail, main min-width:0, 32px outer gutter, 12-column content grid with 24px gaps, content max-width 1600px. Rail wordmark, small case-study label, numbered routes 01–05, current step indicator, bottom provenance/environment information and optional original low-contrast contour texture. Active item teal with carbon text and aria-current=page; inactive white on carbon. No decorative email form. Main top utility row 44–56px for case study, data freshness and real service state, never a fabricated connected badge. Main page heading + concise purpose + relevant action. Avoid duplicate global and page CTAs. Scroll main naturally; sticky elements must not obscure focus or map attribution.

768–1199px: rail may collapse to 64–72px with accessible icon labels/tooltips or become drawer when content needs width; 20–24px gutters; two-column content where practical. Below 768px: compact header and accessible drawer, single column, 16px gutter, 12–16px gaps; map 300–360px tall; controls stack; tables scroll inside named containers. At 320px no document horizontal overflow. At 200% zoom reflow, not clip. Drawer Escape closes, focus trapped/restored, background inert. Do not hide any P0 functionality. Use 44px target size where practical; 24px WCAG AA minimum with applicable exceptions. Use native semantics and visible focus. Page changes update title and move focus to main heading appropriately.

## 6. Component contract
Buttons: primary teal with carbon text, secondary white with strong outline, tertiary underlined text; destructive only for genuine destructive operations. 44px minimum preferred, 8px radius. Hover lighten or darken with verified contrast; active inset border; focus 2px outline with 2px offset and contrasting backing; pending spinner + action text, disable duplicate submit; disabled explanation nearby. No decorative click targets.

Panels: flat white, 1px hairline, 8px radius, 16–24px padding. Feature/illustration 12–16px radius. Use plain sections for text. Only overlays get modest shadow (e.g. 0 4px 16px #00000012). Inputs: 44px height, visible labels, units, helper and error IDs, aria-invalid, keyboard operation. Preserve zero and decimal input; never silently clamp or coerce invalid fields. Sliders if used must have exact numeric entry. No placeholder-only labels. Selects native or accessible existing components. Tables: 14px, 40–48px rows, left labels/right numbers, header scope, optional sticky header, visible overflow affordance, sort only when implemented, no fake rows. Badges: 13px text + icon where status matters, muted neutral provenance, no badges as headings. Tooltip supplements rather than replaces essential text. Disclosure panels use buttons with aria-expanded. Dialogs only for meaningful confirmation, no routine editing modals. Toasts supplement persistent errors; never sole error channel.

## 7. Screen 01 — Overview
Purpose: understand network and inputs before planning. API: GET /v1/network, /v1/weather, /v1/scenario/templates. Heading 'Winter readiness' or equivalent. Visible case-study region and advisory/synthetic disclaimer. Compact stock, max dispatch budget, planning horizon and network counts from actual draft/seed; do not hardcode examples. Main 8/4 grid map and inspector; map at least 420px desktop when space permits. Inspector shows selected warehouse/community/junction/road, real fields, source and units; edits preserve provenance. Show weather freshness, timestamp and source with explicit forecast-context-only note. If unavailable, continue with valid operator scenarios and show reason; no invented weather. Optional original miniature terrain vignette in a compact introductory band, never replaces map. Primary action 'Configure scenarios'. Distinguish max dispatch budget from actual delivery and stock above dispatch cap from total remaining after solve.

## 8. Screen 02 — Scenario Builder
Purpose: configure explicit assumptions. WorkspaceState is authoritative. Group global warehouse stock, dispatch capacity/window, horizon, fairness floor; community stock/demand/storage; pre-dispatch road availability/capacity; scenario weights and isolation days; post-dispatch closure context; optional operator allocation. Show units and current constraints beside inputs. Use a compact summary strip and a scenario matrix with row/column headings; selected scenario map/inspector remains synchronized. Lavender/peach/ochre can identify three scenarios, with names and line styles; additional scenarios use labeled neutral variants, not inferred risk severity. Weight sum must satisfy frozen tolerance 1e-8; do not silently normalize. Post-dispatch closures never calculate isolation days. Keep road closure phases distinct in labels and map. Show inline errors and summary linked to fields. Optional simulate via POST /v1/simulate, label preview as operator strategy, distinguish unverified/modified/stale preview; attach only through existing valid workflow. 422 physically infeasible and 503 SOLVER_TIMEOUT have distinct messages, no auto retry. Primary action to review/optimize enabled only under existing validation rules. Preserve edits across navigation and existing persistence semantics.

## 9. Screen 03 — Optimize
Before result: show current draft review, stock and physical constraints, fairness floor, scenario summary, operator baseline status and one Run optimization action. No fabricated result cards. Explain objective in plain language: minimize scenario-weighted unmet demand; among equivalent solutions minimize total allocation; then minimize distance-weighted corridor flow, preserving earlier stages within solver tolerance. Do not claim fastest route or maximal allocation. Pending: skeleton with real status, no fake percent progress or countdown; prevent duplicate requests. Respect immutable submitted snapshot and monotonic request sequence.

Optimal: one dark deep-teal result panel with weighted unmet demand and status, adjacent allocation, worst unmet, minimum coverage and target; distinguish zero from missing. Map of positive directed flows and community outcomes; resource balance with mutually exclusive delivered, unused effective budget and stock above dispatch cap. Total remaining shown separately. If zero stock, no divide by zero. Show selected scenario and aggregate outcomes accurately. Use backend plan metrics, not invented savings. Infeasible: no plan, show maximum feasible minimum coverage when returned and warnings, offer edit assumptions; never auto-relax floor. Timeout/error: no valid plan, explain distinct state and next action; never auto-retry deterministic timeout. 422 field errors map to paths; transport failure offers retry according to API contract. Stale result clearly labeled and comparison/export locked; use solved snapshot for historical context. Show run ID, hash, solver version and actual runtime only when present.

## 10. Screen 04 — Compare
Before optimal current result: distinct comparison introduction, explanation of available strategies and Go to Optimize action; not a duplicate Scenario Builder. Valid result: compare optimized, population, equal, gap and operator only if returned. Same inputs and physical constraints. Table of weighted unmet kg, worst unmet kg, minimum coverage ratio, unused stock and fairness violations. Optimized teal, baselines neutral or distinct muted marks; do not imply baseline fairness constraint is enforced. Show grouped horizontal bars for unmet demand and coverage, labeled target line and scenario selector; zero-based bars, clear units, consistent axes. Community breakdown with scenario selection; missing outcomes N/A, zero-demand coverage N/A per established display behavior. No reduction percentage if denominator zero. Ties stated neutrally; no invented causal explanation. Use raw values and established tolerance for classification, round only display. Stale/mismatch/no-result/nonoptimal states lock comparison; preserve relevant prior context only as permitted by current spec.

## 11. Screen 05 — Supply Plan
Before result: explain advisory plan prerequisite, Go to Optimize, export disabled. Valid result: compact report-style header, run status, assumptions and metadata; delivery table (community, quantity kg, source), directed corridor flow table (road, from/to, kg), map, scenario outcomes and unmet demand, unused stock and provenance. Technical audit disclosure for full run ID, hash, schema and solver version, source references; copy actions only if implemented. Use editorial text for interpretation and limitations. Export CSV primary action only for optimal nonstale matching snapshot; no physical dispatch. Preserve existing deterministic filename, exact backend numeric values, metadata, allocations, flows, outcomes, RFC4180 quoting and formula-prefix escaping for user-controlled text. No PDF or server persistence unless already authorized. Print styles optional, not a substitute for CSV. Show clear advisory simulation disclaimer in exported and on-screen plan.

## 12. Cartography and data visualization
MapLibre remains the functional map. Use existing licensed attributed basemap, muted terrain and readable labels; retain self-contained vector fallback if tiles fail. Do not scrape OSM tiles. Use real network coordinates and preserve parallel-edge offsets, selected road inspector, direction arrows and collision-aware labels. Warehouse square, junction diamond, community circle with accessible names; do not imply exact settlement boundaries. Open road neutral gray solid; pre-dispatch closed red dashed with X; zero capacity blocked distinctly; post-dispatch closure amber dotted and explicitly contextual; positive directed flow deep teal with arrow, width bounded by actual quantity. Selected road gets outline/halo without obscuring status. Legend explains every visible encoding and units. Use text/table alternative for map data; keyboard-accessible selection outside map; attribution always visible; avoid map scroll trapping. Never substitute illustration for geography. Charts use real series, accessible summaries/table, meaningful zero axes, no 3D, no decorative donut where bars are clearer. Aggregate selector must use noncolliding sentinel; reset appropriately across solves. Missing values not zero. Preserve established rounding/tolerance and exact CSV values.

## 13. Illustration and brand assets
Original miniature Himalayan terrain: matte clay-like snow ridges, layered contour relief, small neutral village buildings, supply sacks or depot; cream studio backdrop, restrained teal and ochre, soft diffuse light. Use at most one prominent illustrative asset on Overview and optional tiny explanatory motif elsewhere. No smiling disaster mascot, borrowed capybara, Clay characters, Anthropic logos, stock rescue imagery or fake documentary photo. Label illustrative geography as conceptual if it could be mistaken for map. Decorative images alt=""; meaningful images descriptive alt. No text baked into imagery. Prefer optimized WebP/AVIF, explicit dimensions, responsive srcset; optional art budget <=200KB above fold. Original simple contour motif can be CSS/SVG; avoid expensive 3D/WebGL beyond existing map. Use consistent existing icon library, 18–20px stroke icons; no emoji navigation. Wordmark WinterVault in text, optional original geometric mountain/warehouse mark; no brand impersonation.

## 14. Trust, provenance and copy
Source kinds historical, forecast, operator, synthetic, derived remain distinct. Show warehouse_operational_source and mixed field provenance accurately; edits must not relabel unchanged synthetic/historical data. Weather fresh/stale/unavailable with timestamp; forecast does not predict closures. Operator weights are assumptions, not calibrated probabilities. Use 'scenario-weighted unmet demand', 'minimum coverage', 'max dispatch budget', 'recommended allocation' and 'advisory supply plan'. Explain minimum coverage as worst modeled coverage across relevant community/scenario outcomes per solver contract. Avoid 'lives saved', 'shortages prevented', 'guaranteed supply', 'real-time road risk', 'AI prediction', 'government verified' or unsupported AWS claims. Dev fixture mode explicit and absent in production. Show connection status only when measured; do not invent dates, stocks, percentages or performance. No external trackers or secret exposure.

## 15. Interaction, accessibility and performance
WCAG 2.2 AA target: normal text 4.5:1, large 3:1, essential nontext boundaries 3:1; verify rendered states. Focus visible on dark/light, skip link, semantic landmarks, heading order, label associations, live polite pending/status and assertive critical errors as appropriate. Never use color alone. Respect reduced motion; transitions 120–180ms for simple opacity/color, no parallax, animated counters or mandatory entrance effects. Preserve lazy analytics/routes and route error recovery; no duplicate map instances or heavyweight animation libraries. Measure bundle and warm E2E against current baseline, not invented targets. Existing solver target <2s and warm E2E <5s are goals, not guarantees. Loading, empty, offline, invalid, timeout, infeasible, stale, mismatch, successful, zero-stock, missing data and long names must all be designed. No mock fallback masquerading as production. Keep API retry policy intact.

## 16. Implementation sequence and release gates
1. Fetch latest main without destroying local work; inspect actual routes, current tests, package versions and deployed behavior. Record baseline commit, screenshots and test results. Use separate branch; do not deploy or merge without authorization.
2. Build tokens, fonts, shared primitives and shell. Validate keyboard, mobile and contrast before screen work. Retain route/state/service interfaces.
3. Recreate Overview and Scenario Builder, then Optimize, Compare and Supply Plan. Keep real map and API behavior. Use original art only if it does not delay functionality. Generate design previews if desired, not screenshot-as-UI. No dead controls or static mock results.
4. Test every route independently before/after solve; ensure distinct pre-result/mismatch states. Test real seeded case and known-answer fixtures, perturb stock, road capacity, isolation and fairness. Assert numeric equivalence with baseline code, not just screenshots. Test races, stale export lock, CSV injection, 422/503, zero values, ties, missing operator, parallel roads and fallback tiles. Preserve all existing WP12 tests; update selectors only with equivalent assertions.
5. Run repository-defined typecheck, unit tests, production build, browser tests and live smoke when authorized. Test 320/390/768/1024/1440/1920 widths, 200% zoom, keyboard, reduced motion and axe; zero critical/serious axe findings target plus manual checks. Check production bundle mock disabled, console/network errors, actual AWS API connectivity. Record mock/local/live separately. No claims of passing without execution.
6. Review all five screens and states against this document. Record changes, files, exact commands/results, before/after screenshots, unresolved blockers, performance delta and rollback commit. Keep backend and frozen contracts unchanged. Request merge/deploy approval.

## 17. Acceptance rubric (100 points)
Product correctness and preserved behavior 30; workflow clarity 20; coherent visual identity 20 (Capy structural 10, Clay warmth 6, Anthropic editorial 4); accessibility and responsive usability 15; data visualization/provenance 10; performance and maintainability 5. Any incorrect metric, stale export, broken route, fake live data, inaccessible primary action or production mock is a release blocker regardless of score. Rubric is a proposed review tool, not measured results.

## 18. Sources, attribution and limitations
Reference guides supplied by user: Capy https://opendesignmd.com/designs/capy-ai/ ; Clay https://opendesignmd.com/designs/clay/ ; Anthropic https://opendesignmd.com/designs/anthropic/ . Original guide license notice: MIT, https://opendesignmd.com/licenses/ . Public websites reviewed for current content structure: https://capy.ai/ , https://www.clay.com/ , https://www.anthropic.com/ (2026-12-19). Guide captures are historical and not official brand systems; live text retrieval is not a pixel-level visual audit. No proprietary assets reused. Accessibility reference: https://www.w3.org/TR/WCAG22/ . Product source: supplied WinterVault.zip, architecture/FRONTEND_SPEC.md, PRD.md and API_CONTRACT.md; current remote repository not verified in this design task. All new palette adaptations, typography substitutions, layout sizes, motion, semantic states, illustration direction and rubric are proposed WinterVault decisions, not measurements of reference brands. No frontend implementation or tests performed by author of this document. Validate against latest main before coding.
