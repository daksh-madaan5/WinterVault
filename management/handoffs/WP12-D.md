# WinterVault — WP12-D Handoff: Playwright Browser E2E, Race/Stale, CSV-Escape & Accessibility Suite

- **Engineer:** Pankaj
- **Date:** 2026-12-18
- **Branch:** `feature/wp12d-browser-tests`
- **Base Commit:** `9f95a7a5e2313e80f6c069040d299ab36f1fde01` (`feature/frontend-product-alignment`, integrated into `main` via PR #10 `3fecb63e0cf06f0f23e10dba076b9dd79ce794e1`; P0 route-isolation fix `d2c52ed15ef6900a9d6bb9865807383d7f5a6d69` integrated via PR #11)
- **Contract Version:** `0.1 (FROZEN)`

---

## 1. Approved Scope & Exclusive Owned Files

Per `management/WORK_PACKAGES.md` (`WP12-D`) and `architecture/TESTING_PROTOCOL.md`:

- `frontend/playwright.config.ts` — Multi-project Playwright configuration (`mock-desktop`, `mock-mobile`, `http-contract`, `production-preview`, and opt-in `live-smoke` via `WINTERVAULT_LIVE_URL`) with deterministic Chromium/Edge channel resolution, bounded timeouts, and automatic Vite dev/preview server orchestration.
- `frontend/tests/e2e/helpers.ts` — Shared runtime console/pageerror tracker, desktop/mobile navigation helper, CSV download reader, and horizontal-overflow assertion helper.
- `frontend/tests/e2e/01-overview-and-scenarios.spec.ts` — Signed-out Overview load, provenance badges (`warehouse_operational_source`, Census 2011, OSM, Mapzen/AWS Open Data, Open-Meteo, synthetic defaults), scenario-reactive shortfall, human corridor labels, ADR 011 mixed provenance preservation on partial edits, weight-sum (`1e-8`, never silently normalized) and `stock <= storage` validation, pre-dispatch vs. post-dispatch separation, operator simulation staleness, and `503 SOLVER_TIMEOUT`.
- `frontend/tests/e2e/02-optimize-compare-plan.spec.ts` — Full matched WP03 fixture workflow (`valid_representative_with_operator_request.json` -> `optimal_result_with_operator.json`), exact numerical metrics (`8,600 kg`, `97.0%`, `100 kg`, `250 kg`), accurate 3-stage lexicographic explanation, mutually exclusive warehouse stock accounting, 5-strategy Compare drill-downs, Supply Plan `At Cap` badges, expandable Technical Audit (`input_sha256`, `run_id`, `solver_version`), real browser CSV file download verification, and consecutive-solve scenario tab reset (`40 kg bottleneck` tie narrative).
- `frontend/tests/e2e/03-race-stale-errors.spec.ts` — In-flight race guard (`slow_1500ms` delayed solve + mid-flight edit -> automatic stale banner, `Re-Run Optimization` CTA, preserved submitted snapshot, strictly disabled CSV export buttons), mismatched mock fixture lock, `200 infeasible` (`40.0%` max feasible coverage), `200 timeout`, `200 error`, and `HTTP 422 INVALID_INPUT` field path details.
- `frontend/tests/e2e/04-responsive-accessibility.spec.ts` — `@axe-core/playwright` WCAG 2.0/2.1/2.2 A & AA automated accessibility audits across all 5 routes at both Desktop (`1440×900`) and Mobile (`390×844`), keyboard skip-link, WAI-ARIA APG `ArrowRight`/`End`/`Home` tablist focus & `role="tabpanel"` checks, and zero horizontal overflow checks.
- `frontend/tests/e2e/05-http-csv-escape.spec.ts` — Runs against real HTTP `WinterVaultApiClient` (`VITE_USE_MOCK_API=false`) with Playwright `page.route` interception to verify real browser CSV download formula-prefix escaping (`=`, `+`, `-`, `@`, `\t`) + RFC 4180 quoting while keeping exact unrounded floats (`123.456789`, `30.125`) unprefixed, plus zero automatic retry on `503 SOLVER_TIMEOUT` (strictly `1` HTTP call).
- `frontend/tests/e2e/06-production-preview.spec.ts` — Runs against built production bundle (`vite preview` on `dist/`) verifying `"Dev Mock Mode"` stripped from DOM and JS bundles, zero secrets in `dist/assets/*.js`, intentional `API Error (SERVICE_UNAVAILABLE)` safeguard when `VITE_API_BASE_URL` is unset (no silent mock fallback), deferred `vendor-recharts` loading on Overview, and clean lazy route rendering.
- `frontend/tests/e2e/07-live-smoke.spec.ts` — Opt-in signed-out smoke spec for local `WP07` backend or deployed `WP11` AWS Amplify URL (`WINTERVAULT_LIVE_URL=<url> npm run test:e2e:live`).
- `frontend/tests/e2e/08-route-isolation-regression.spec.ts` — P0 route-isolation regression suite verifying unique `[data-route-view]` roots across all 5 tabs, strict absence of Scenario Builder DOM on other tabs, rapid navigation without stale content, delayed lazy import showing route-specific loading fallback instead of retaining prior tab DOM, failed lazy chunk error boundary with clean tab-switch recovery, and shared state persistence across navigation.
- `frontend/package.json`, `frontend/package-lock.json`, `frontend/tsconfig.node.json`, `frontend/.gitignore` — Coordinated within Pankaj's WP10/WP12-D frontend manifest ownership (`@playwright/test`, `@axe-core/playwright`, E2E scripts, Playwright report ignores).
- `management/handoffs/WP12-D.md` — This handoff report.

No files owned by other engineers (`contracts/`, `datasets/`, `tools/`, `backend/`, `infrastructure/`, `tests/integration/`) were modified.

---

## 2. Dependency & Integration Audit

| Dependency | Status | Impact on WP12-D |
|---|---|---|
| `WP08`, `WP09`, `WP10` | **MERGED on `main`** (`f933874`) | Fully verified in Vitest + Playwright |
| Phase A Product Alignment | **MERGED on `main`** (`3fecb63`, PR #10 includes `9f95a7a`) | Verified on `main` in Vitest + Playwright |
| `WP12-A`, `WP12-B` | **MERGED on `main`** | Non-overlapping Python integration & benchmark suites untouched |
| `WP01` (AWS Foundation Link) | **MERGED on `main`** (`6529cdc`, PR #9) | Unblocks downstream `WP11` once `WP07` + owner authorization land |
| `WP07` (`backend/`) | **NOT MERGED / NO REMOTE BRANCH** | Local real-backend Playwright integration (`07-live-smoke.spec.ts`) is **BLOCKED PENDING WP07** |
| `WP11` / `WP12-C` (AWS / Amplify) | **NOT MERGED / LOCKED** | Live deployed AWS Amplify smoke (`07-live-smoke.spec.ts`) is **BLOCKED PENDING WP07, WP11 & OWNER AUTHORIZATION** |

---

## 3. Acceptance-Criteria Traceability

| WP12-D Acceptance Criterion (`WORK_PACKAGES.md` / `TESTING_PROTOCOL.md`) | Automated Test Coverage | Verification Status |
|---|---|---|
| Signed-out public demo load (zero login) | `01-overview-and-scenarios.spec.ts` | **PASS** (mock-desktop) |
| Map & provenance badges (`warehouse_operational_source` & ADR 011 edit preservation) | `01-overview-and-scenarios.spec.ts` | **PASS** (mock-desktop) |
| Scenario editing, weight-sum (`1e-8`), `stock <= storage`, separate pre/post-dispatch roads | `01-overview-and-scenarios.spec.ts` | **PASS** (mock-desktop) |
| In-flight request race guard (edit while pending -> stale banner) | `03-race-stale-errors.spec.ts` | **PASS** (mock-desktop) |
| **CSV export disabled when stale** (header + body buttons) | `03-race-stale-errors.spec.ts` | **PASS** (mock-desktop) |
| CSV formula-prefix escaping (`=`, `+`, `-`, `@`, `\t`, `\r`) + RFC 4180 + unrounded numbers | `05-http-csv-escape.spec.ts` (real browser download) + `src/test/csvExport.test.ts` (all 6 chars) | **PASS** (http-contract + Vitest) |
| Baseline comparison (`optimized`, `operator`, `population`, `equal`, `gap`) & honest ties | `02-optimize-compare-plan.spec.ts` | **PASS** (mock-desktop) |
| `infeasible` (`max_feasible_alpha`), `timeout` (no auto-retry), `error`, `422` UI states | `03-race-stale-errors.spec.ts`, `05-http-csv-escape.spec.ts` | **PASS** (mock-desktop + http-contract) |
| Keyboard navigation, contrast, WCAG 2.2 AA (`@axe-core/playwright`), desktop & mobile overflow | `04-responsive-accessibility.spec.ts` | **PASS** (`0` critical/serious violations at `1440×900` & `390×844`) |
| Production build mock stripping, zero secrets, honest `SERVICE_UNAVAILABLE` safeguard | `06-production-preview.spec.ts` | **PASS** (production-preview) |
| Live local `WP07` backend & deployed AWS Amplify URL smoke | `07-live-smoke.spec.ts` | **PENDING / BLOCKED** (awaiting `WP07` & `WP11`) |

---

## 4. Actually Executed Verification Commands & Results

Executed from `frontend/` on Windows 11 (Node `v22+`, Playwright `1.66.1`, Chromium/Edge engine):

| Check | Command | Observed Result |
|---|---|---|
| TypeScript check (app + Playwright E2E) | `npm run typecheck` | **PASS** (`0` errors) |
| Vitest unit & component regression suite | `npm test` | **PASS** — **9/9 test files, 50/50 tests passed** (`11.25s`, including pre-result route and `Max Dispatch Budget` / `Above Dispatch Cap` regressions) |
| Production Vite build + mock stripping | `VITE_USE_MOCK_API=true npm run build` | **PASS** (`9.30s`; `"Dev Mock Mode"` stripped from `dist/assets/*.js`: `0` hits) |
| Full Playwright E2E + axe-core WCAG suite | `npm run test:e2e` | **PASS** — **13/13 tests passed** (`57.7s`, `0` retries, `0` console errors, `0` uncaught exceptions — including P0 route-isolation, delayed lazy import, failed chunk error recovery, rapid navigation, and `dist/` production route isolation) |
| Live local `WP07` & deployed `WP11` smoke | `npm run test:e2e:live` (`07-live-smoke.spec.ts`) | **NOT RUN — BLOCKED PENDING `WP07` & `WP11`** |

### Test Breakdown (Distinguishing Test Layers Honestly)
- **Component & Unit Tests (`Vitest`):** `50/50` PASS (pure math/analytics, CSV escaping, schema validation, API client, WorkspaceContext race/stale/simulation consistency, terrain/GeoJSON/label-collision).
- **Dev-Mock Browser E2E (`mock-desktop` 1440×900 & `mock-mobile` 390×844):** `10/10` PASS against paired WP03 fixtures and canonical Zanskar seed (including `@axe-core/playwright` WCAG 2.2 AA across all 5 routes at both viewports and 3 P0 route-isolation/delayed-lazy/chunk-error tests).
- **Real HTTP Client Contract Browser E2E (`http-contract`):** `2/2` PASS against `WinterVaultApiClient` with `VITE_USE_MOCK_API=false` and Playwright `page.route` interception (real browser CSV download formula-injection escaping + zero auto-retry on `503 SOLVER_TIMEOUT`).
- **Production Bundle Preview E2E (`production-preview`):** `1/1` PASS against `dist/` via `vite preview` (verifying `Dev Mock Mode` stripping, `SERVICE_UNAVAILABLE` safeguard, deferred `vendor-recharts`, and distinct `[data-route-view]` roots with zero Scenario Builder leakage).
- **Local Real-Backend (`WP07`) & Deployed AWS Amplify (`WP11`) Integration:** **NOT EXECUTED — BLOCKED PENDING `WP07` AND `WP11`**. Mock and route-intercepted tests do **not** claim live backend/cloud integration.

### P0 Route-Isolation Fix & Visual Acceptance Gate (2026-12-18)
- **Root Cause Confirmed:** Unkeyed `<Suspense>` and `<RouteErrorBoundary>` in `frontend/src/app/App.tsx` retained previously mounted tab DOM (`ScenarioBuilderView`) inside the Suspense tree when a lazy route (`OptimizeView`, `CompareView`, `SupplyPlanView`) suspended and left `RouteErrorBoundary` unable to reset on tab switch; `recharts` was also missing from dev `optimizeDeps.include` in `frontend/vite.config.ts`.
- **Fix Applied:** Introduced `RoutedWorkspace()` keying both `<RouteErrorBoundary key={state.activeTab}>` and `<Suspense key={state.activeTab}>` outside `<WorkspaceRouter />` (keeping `<WorkspaceProvider>` outside to preserve all workspace state), added unique `data-route-view` attributes on every route root (`overview`, `scenarios`, `optimize`, `compare`, `plan`), and added `"recharts"` to Vite dev `optimizeDeps.include`.
- **Visual Acceptance Gate:** Cleared Vite caches and `dist/`, restarted clean `dev:mock` (`http://localhost:5173/`), captured and visually inspected 5 distinct pre-optimization screenshots (`Overview`, `Scenario Builder`, `Optimize`, `Compare`, `Supply Plan`) and 3 distinct post-optimization screenshots (`Optimize`, `Compare`, `Supply Plan`) with `0` failed chunks.

---

## 5. How to Run WP12-D Locally & Against Live Deployments

```powershell
cd frontend
npm ci
npm run build
npm run test:e2e
```

Once `WP07` / `WP11` deploy a live URL:

```powershell
cd frontend
$env:WINTERVAULT_LIVE_URL = "https://<your-amplify-or-local-url>"
npm run test:e2e:live
```

---

## 6. Integration Status & Release Readiness

- **Integration Order Completed:**
  1. `feature/frontend-product-alignment` (`9f95a7a`) and initial `feature/wp12d-browser-tests` (`f94fa7f`, `48f0e65`) merged into `main` via PR #10 (`3fecb63e0cf06f0f23e10dba076b9dd79ce794e1`).
  2. P0 route-isolation fix (`d2c52ed15ef6900a9d6bb9865807383d7f5a6d69`) merged cleanly with `origin/main` (preserving `WP01` `management/link/AWS_FOUNDATION.md`) and integrated into `main` via PR #11.
- **WP12-D Status:** **COMPLETE & INTEGRATED ON `main` FOR ALL INDEPENDENTLY EXECUTABLE DELIVERABLES** (mock, HTTP-contract, WCAG 2.2 AA, production preview, and P0 route-isolation).
- **Live Release Blockers:** Live `WP07` local backend integration and live `WP11` AWS Amplify deployment smoke (`07-live-smoke.spec.ts`) remain **BLOCKED / NOT RUN** until `WP07` and `WP11` are implemented and merged.
