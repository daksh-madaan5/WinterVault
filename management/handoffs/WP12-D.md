# WinterVault — WP12-D Handoff: Playwright Browser E2E, Race/Stale, CSV-Escape & Accessibility Suite

- **Engineer:** Pankaj
- **Date:** 2026-12-18
- **Branches:** `feature/wp12d-browser-tests` (PR #10 `3fecb63`, PR #11 `77624b7`), `feature/wp12d-live-integration` (final live local backend verification & ADR 012 solver-tie fix based on `main` `8b6a9a6`)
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
- `frontend/tests/e2e/07-live-smoke.spec.ts` — Opt-in signed-out real-API full-stack smoke spec (`WINTERVAULT_LIVE_URL=<url> npm run test:e2e:live`) with zero request interception or fixture substitution. Verifies real `/health`, `/v1/network`, `/v1/scenario/templates`, `/v1/weather` HTTP 200 envelopes, canonical 5-community Zanskar seed, all 5 distinct routes, live `POST /v1/simulate`, live `POST /v1/optimize` (HiGHS), honest Compare tie classification (zero `-0 kg`), real browser CSV file download validated field-by-field against backend JSON, stale-result export lock, real `status="infeasible"` fairness diagnostic, modified-scenario re-optimization, and zero console/page/network errors.
- `frontend/tests/e2e/08-route-isolation-regression.spec.ts` — P0 route-isolation regression suite verifying unique `[data-route-view]` roots across all 5 tabs, strict absence of Scenario Builder DOM on other tabs, rapid navigation without stale content, delayed lazy import showing route-specific loading fallback instead of retaining prior tab DOM, failed lazy chunk error boundary with clean tab-switch recovery, and shared state persistence across navigation.
- `frontend/package.json`, `frontend/package-lock.json`, `frontend/tsconfig.node.json`, `frontend/.gitignore` — Coordinated within Pankaj's WP10/WP12-D frontend manifest ownership (`@playwright/test`, `@axe-core/playwright`, E2E scripts, Playwright report ignores).
- `management/handoffs/WP12-D.md` — This handoff report.

No files owned by other engineers (`contracts/`, `datasets/`, `tools/`, `backend/`, `infrastructure/`, `tests/integration/`) were modified.

---

## 2. Dependency & Integration Audit (Synchronized with `origin/main` `8b6a9a6`)

| Dependency | Status | Impact on WP12-D |
|---|---|---|
| `WP08`, `WP09`, `WP10`, Phase A Alignment, P0 Route Isolation | **MERGED on `main`** (`3fecb63`, `77624b7`) | Verified in Vitest, Playwright, and real local full-stack runs |
| `WP02`–`WP06`, `WP12-A`, `WP12-B` | **MERGED on `main`** | All `260` Python unit/integration tests pass (`6.98s`) |
| `WP01` (AWS Foundation Link) | **MERGED on `main`** (`6529cdc`, PR #9) | Local Python/Docker/SAM + read-only AWS identity verified by Srinivash |
| `WP07` (`backend/`) & `WP12-C` (local `test_backend_integration.py`) | **MERGED on `main`** (`3f5b804`, PR #12) | **UNBLOCKED & VERIFIED LIVE LOCALLY** — Real `WP07` backend + real HiGHS solver + real production frontend bundle tested end-to-end (`07-live-smoke.spec.ts` PASS) |
| `WP11` (`infrastructure/` IaC foundation) | **FOUNDATION MERGED on `main`** (`8b6a9a6`, PR #13); **NOT DEPLOYED TO AWS** | Local `linux/amd64` Docker container parity verified (`18.1 ms` Zanskar solve). Live cloud deployment (ECR, SAM stack, API GW, Lambda, Amplify Hosting) has **not** occurred yet per `infrastructure/DEPLOY_RUNBOOK.md` (region undecided; Gates 1–4 require account-owner approval). |
| `WP12-C` / `WP12-D` Live AWS Cloud Smoke | **BLOCKED PENDING LIVE AWS DEPLOYMENT** | Cannot execute `07-live-smoke.spec.ts` against AWS Amplify URL until Srinivash + AWS account owner deploy backend (`WP11` Gates 1–4) and provision Amplify Hosting with `VITE_API_BASE_URL`. |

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
| Live local `WP07` backend full-stack smoke (`07-live-smoke.spec.ts`, real HiGHS + real CSV download) | `07-live-smoke.spec.ts` | **PASS** (live local backend `http://127.0.0.1:8000` + prod bundle `http://127.0.0.1:4175`) |
| Live deployed AWS Amplify URL smoke | `07-live-smoke.spec.ts` | **BLOCKED / NOT RUN** (no live AWS stack or Amplify URL provisioned yet per `infrastructure/DEPLOY_RUNBOOK.md`) |

---

## 4. Actually Executed Verification Commands & Results (2026-12-18)

Executed against synchronized `main` (`8b6a9a6`) + `feature/wp12d-live-integration` on Windows 11 (Python `3.12.14` `.venv` with pinned `scipy==1.18.1`, `numpy==2.5.5`, `networkx==3.7`, `pydantic==2.14.4`, `pytest==9.2.0`; Node + Playwright `1.66.1`):

| Check | Command | Observed Result |
|---|---|---|
| Canonical schema drift check | `.\.venv\Scripts\python.exe contracts\scripts\generate_schema.py --check` | **PASS** (matches `GEMINI.md` `urn:wintervault:contract:0.1`) |
| Full Python unit + integration regression | `.\.venv\Scripts\python.exe -m pytest -q` | **PASS** — **260 passed in 6.98s** (`0` failed, `0` skipped) |
| Independent math, sensitivity & adversarial backend verification | `.\.venv\Scripts\python.exe <scratch>/verify_math_and_adversarial.py` | **PASS** — **14/14 experiments passed** (5x repeatability median `45.38 ms`, stock/alpha/road/weight/isolation sweeps, disconnected Sani exact `0.0`, 400/413/404/422, operator precedence, 5-strategy invariants) |
| WP11 `linux/amd64` Docker container parity smoke | `docker build --platform linux/amd64 -f infrastructure/Dockerfile ...` + in-container `lambda_handler` | **PASS** (`Os=linux Architecture=amd64`, Zanskar solve `18.09 ms`, exact `input_sha256` & `weighted_unmet_kg`) |
| Frontend TypeScript check (app + Playwright E2E) | `npm run typecheck` | **PASS** (`0` errors) |
| Vitest unit & component regression suite | `npm test` | **PASS** — **9/9 test files, 50/50 tests passed** (`9.38s`, including ADR 012 `eps_lex` solver-tie & `-0 kg` normalization regressions) |
| Production Vite build + mock & secret scan | `VITE_USE_MOCK_API=true npm run build` | **PASS** (`5.99s`; `"Dev Mock Mode"` hits in `dist/assets/*.js`: `0`; secret pattern hits: `0`) |
| Full Playwright E2E + axe-core WCAG suite | `npm run test:e2e` | **PASS** — **13/13 tests passed** (`42.3s`, `0` retries, `0` console/page errors — `mock-desktop`: `9/9`, `mock-mobile`: `1/1`, `http-contract`: `2/2`, `production-preview`: `1/1`) |
| Live local WP07 backend + production bundle Playwright suite | `$env:WINTERVAULT_LIVE_URL="http://127.0.0.1:4175"; npm run test:e2e:live` | **PASS** — **1/1 test passed** (`5.5s`, zero mocking/interception, real `POST /v1/simulate`, real `POST /v1/optimize`, honest Compare `Tied (0 kg diff)`, real downloaded CSV validated against backend JSON, stale lock, real `infeasible` diagnostic, modified-scenario re-optimization) |
| Live deployed AWS Amplify + API Gateway smoke | `WINTERVAULT_LIVE_URL=<amplify-url> npm run test:e2e:live` | **NOT RUN — BLOCKED PENDING LIVE AWS DEPLOYMENT (`WP11` Gates 1–4 + Amplify Hosting)** |

### Real-Backend Integration Defects Discovered & Fixed (2026-12-18)
1. **ADR 012 Solver-Tolerance Tie Misclassification & `-0 kg` Artifact (`frontend/src/features/results/analytics.ts`, `frontend/src/app/state/workspaceUtils.ts`):**
   - **Observed on real HiGHS Zanskar output:** Stage 2/3 ADR 012 tolerance produced `optimized.weighted_unmet_kg = 8299.25000829925` while `gap.weighted_unmet_kg = 8299.25000005` (`diff = -8.25e-6 kg`). Comparing a `kg` difference against dimensionless `COVERAGE_RATIO_TOLERANCE = 1e-8` misclassified `Demand-Gap Heuristic` as `baseline_better` and formatted `-8.25e-6` as `"-0 kg (Lower than Opt)"`.
   - **Fix:** Implemented ADR 012 `computeLexicographicToleranceKg` and `computeWeightedUnmetTieToleranceKg` in `analytics.ts`, explicitly disclosed tied baselines with higher/equal minimum coverage in `buildHonestComparisonNarrative`, and normalized sub-half-step negative values to `0` in `formatKg`.
   - **Verification:** Confirmed via unit test (`resultsAnalytics.test.tsx`), live Playwright (`07-live-smoke.spec.ts`), and visual browser inspection (`Demand-Gap Heuristic` now renders `Tied (0 kg diff)` and banner explicitly states `"Ties Demand-Gap (63.3% min coverage) on weighted unmet (8,299.3 kg within solver tolerance)"`).
2. **Technical Audit Metadata Spacing (`frontend/src/app/views/SupplyPlanView.tsx`):**
   - **Observed:** 28-character live backend `run_id` (`run_...`) sat tight against `Schema: v0.1` in the 4-column grid.
   - **Fix:** Switched the audit metadata header row to `flex flex-wrap gap-x-6 gap-y-1.5`; visually confirmed crisp spacing.

### Test Breakdown (Distinguishing Test Layers Honestly)
- **Python Engine & Backend (`pytest` + independent verification):** `260/260` pytest PASS + `14/14` independent math/adversarial checks PASS + `linux/amd64` Docker Lambda container smoke PASS (`18.09 ms`).
- **Component & Unit Tests (`Vitest`):** `50/50` PASS.
- **Dev-Mock Browser E2E (`mock-desktop` 1440×900 & `mock-mobile` 390×844):** `10/10` PASS (including WCAG 2.2 AA and P0 route-isolation).
- **Real HTTP Client Contract Browser E2E (`http-contract`):** `2/2` PASS (formula-escaped CSV download + zero auto-retry on `503 SOLVER_TIMEOUT`).
- **Production Bundle Preview E2E (`production-preview`):** `1/1` PASS (mock stripping, `SERVICE_UNAVAILABLE` safeguard, deferred Recharts).
- **Live Local Full-Stack Browser E2E (`live-smoke` against real `WP07` backend + real `dist/`):** `1/1` PASS (`5.5s`) — zero request interception, zero fixtures.
- **Live Deployed AWS Amplify (`WP11`) Integration:** **NOT EXECUTED — BLOCKED PENDING `WP11` CLOUD DEPLOYMENT (Gates 1–4) & AMPLIFY PROVISIONING**. Local backend and Docker container parity do **not** replace live AWS cloud verification.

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
  2. P0 route-isolation fix (`d2c52ed15ef6900a9d6bb9865807383d7f5a6d69`) integrated into `main` via PR #11 (`77624b7`).
  3. Live local `WP07` backend integration, ADR 012 solver-tie fix, Technical Audit spacing polish, and strengthened `07-live-smoke.spec.ts` verified on `feature/wp12d-live-integration` against synchronized `main` (`8b6a9a6`).
- **WP12-D Status:** **COMPLETE FOR ALL LOCAL FULL-STACK, MOCK, CONTRACT, ACCESSIBILITY, AND PRODUCTION-PREVIEW DELIVERABLES.**
- **Remaining External Release Blocker (AWS):** Live AWS deployment (`WP11` Gates 1–4: ECR repo, container push, SAM stack deploy, API Gateway URL, and separate AWS Amplify Hosting setup with `VITE_API_BASE_URL`, owned by Srinivash + AWS account owner) has not yet been executed. Once the public Amplify URL is live, run `WINTERVAULT_LIVE_URL=<amplify-url> npm run test:e2e:live` from `frontend/` to complete the final cloud acceptance gate before `WP14` video recording and submission.
