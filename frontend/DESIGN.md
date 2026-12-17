# WinterVault Frontend Design System — Soft Alpine Spatial System

Status: **APPROVED FINAL VISUAL SYSTEM** (Supersedes initial WP10 Alpine Ledger left-rail presentation; preserves all WP10 state, API, consistency, accessibility, and CSV invariants).

Authoritative visual references: Google Stitch export (`01_wintervault_overview` through `05_wintervault_supply_plan`).

---

## 1. Visual Philosophy

WinterVault uses the **Soft Alpine Spatial System**: bright, organic, deeply rounded, and calm, combining consumer-product clarity with scientific cartographic precision for district supply officers in Zanskar, Ladakh.

- **Spatial-first framing:** Large `36px`-rounded Himalayan terrain canvases sit directly in the primary viewport alongside deep forest-green (`#123524`) focal resource/result panels and crisp white (`#FFFFFF`) contextual inspectors.
- **Floating capsule navigation:** A single floating rounded-full top navigation bar (`max-w-[1440px]`) replaces conventional full-height administrative sidebars, paired with a floating deep-forest mobile bottom dock (`< lg`).
- **Organic softness without clutter:** Generous corner radii (`12px` controls, `14px` inputs, `20px` secondary blocks, `28px` panels, `36px` spatial canvases, `9999px` capsules), soft surface-tint layering (`#F7F9F4` -> `#FFFFFF` -> `#EFF4EC` -> `#DCE8D9`), and minimal border outlines.
- **Scientific honesty:** All values derive from live API responses, repository datasets (`datasets/zanskar_*.json`), or verified matching WP03 contract fixtures (`contracts/fixtures/`). Hardcoded Stitch prototype numbers (`38,000 kg`, `62.4%`, `3,140 kg`), prototype-only state switches, and fake procedural terrain are never used as live data.

---

## 2. Color Tokens

Defined in `frontend/tailwind.config.ts` and `frontend/src/index.css` with explicit `color-scheme: light` to prevent host browser dark themes from degrading light-mode heading contrast.

| Role | Token | Hex | Contrast / Usage |
|---|---|---|---|
| Primary Action | `vibrant-lime` | `#9FE870` | Primary CTAs, active mobile dock pill, flow highlights — always paired with `dark-green-ink` (`#10251B`, `12.1:1`) |
| Soft Highlight | `pale-lime` | `#CDFFAD` | Soft accent backgrounds (`bg-pale-lime/35`), secondary labels on `deep-forest` |
| Focal Surface | `deep-forest` | `#123524` | Active nav capsule, depot/recommendation focal panels, mobile dock, primary corridor strokes |
| Primary Ink | `dark-green-ink` | `#10251B` | Primary headings, numbers, button labels on lime |
| Muted Ink | `light-on-surface-variant` | `#3D5245` | Supporting descriptions, table headers, provenance text |
| Page Canvas | `snow-white` | `#F7F9F4` | Application background |
| Elevated Surface | `light-surface-container-lowest` | `#FFFFFF` | Top nav capsule, contextual cards, parameter studios |
| Soft Inset | `light-surface-container-low` | `#EFF4EC` | Nested inset blocks, tab trays, footer strip |
| Sage Fill | `alpine-sage` | `#DCE8D9` | Progress bar tracks, secondary neutral chips |
| Hairline Border | `light-outline-variant` | `#C9D8C6` | Inputs and subtle dividers |
| Shortage Accent | `shortage-terra` / `shortage-bg` / `shortage-ink` | `#C2410C` / `#FFEDE6` / `#7C2D12` | Unmet demand figures and severe scenario severity |
| Warning / Stale | `warn-amber` / `warn-bg` / `warn-ink` | `#B45309` / `#FEF3C7` / `#78350F` | Stale banners, contextual post-dispatch closures, illustrative mismatch notices |
| Blocked / Error | `light-error` / `light-error-container` / `light-on-error-container` | `#B91C1C` / `#FEE2E2` / `#7F1D1D` | Pre-dispatch closed roads, infeasibility diagnostics, validation/API errors |

---

## 3. Typography & Font Attribution

Loaded from Google Fonts (SIL Open Font License 1.1) with system fallbacks in `frontend/index.html`:

- **Display & Headlines:** `Plus Jakarta Sans` (weights `600`, `700`, `800`) — expressive headings and prominent numerical figures (`display-lg` 40/46, `headline-lg` 28/34, `headline-md` 20/26, `headline-sm` 16/22).
- **Body, Controls & Labels:** `Manrope` (weights `400`, `500`, `600`, `700`) — all prose, tab labels, buttons, inputs, and badges (`body-lg` 15/23, `body-md` 14/21, `body-sm` 12/18, `label-lg` 14/18, `label-md` 12/16).
- **Audit & Spatial Telemetry:** `Geist Mono` (weight `500`) — coordinates, scale bar, run IDs, SHA-256 fingerprints, and CSV preview (`mono-sm` 12/16).
- All numeric metrics use `tabular-nums` (`font-variant-numeric: tabular-nums`).

---

## 4. Geometry & Spacing Scale

- **Radii:** `rounded-control` (`12px`), `rounded-input` (`14px`), `rounded-secondary` (`20px`), `rounded-panel` (`28px`), `rounded-canvas` (`36px`), `rounded-full` (`9999px`).
- **Spacing:** `gutter-xs` (`6px`), `gutter-sm` (`12px`), `gutter-md` (`20px`), `gutter-lg` (`28px`), `gutter-xl` (`36px`), `section` (`48px`).
- **Motion:** `180ms cubic-bezier(0.2, 0.8, 0.2, 1)` on explicit CSS properties only; `contour-pulse` for indeterminate solver execution (never fake `%`); respects `@media (prefers-reduced-motion: reduce)`.

---

## 5. Genuine Himalayan Terrain Architecture (`MapLibre GL`)

- **Shared component:** `frontend/src/features/maps/ZanskarTerrainMap.tsx` renders in three modes (`overview`, `optimize`, `plan`).
- **Elevation source:** AWS Open Data Registry / Mapzen Terrarium elevation tiles (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, `encoding: "terrarium"`, `Access-Control-Allow-Origin: *`, no API key required).
- **Styling:** Calibrated Zanskar elevation `color-relief` ramp (`3450 m` valley floor -> `5600 m+` snow peaks) beneath a `combined` directional `hillshade` layer (NW `315°` illumination) with snow-white corridor halos, perpendicular curved parallel edges, interactive node/edge selection, responsive `fitBounds` padding, and `ResizeObserver` sizing.
- **Honest fallback:** Automatically degrades to an accessible coordinate-projected schematic (`ZanskarSchematicPreview`) with explicit status disclosure if WebGL is unavailable or terrain tiles fail.

---

## 6. Five Screens & Functional Safeguards

Exactly five routes (`Overview`, `Scenario Builder`, `Optimize`, `Compare`, `Supply Plan`) — all loading, error, infeasibility, audit, stale, and CSV preview states render contextually in-screen. All WP10 safeguards (`WorkspaceState`, monotonic request sequence IDs, immutable submitted snapshots, request-start mock preset capture, `resultConsistency.ts`, stale CSV export lock, RFC 4180 + formula-prefix CSV escaping, and production mock stripping) remain fully enforced.
