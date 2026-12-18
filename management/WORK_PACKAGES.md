# Work packages — dependency-first specification
Status: BLUEPRINT FROZEN 0.1 | `PROC-001` & `PROC-002` ACTIVE | Synchronized with `main` (`2bdb40b93579246eeb37791a57796b192254e096`, 2026-12-18): `WP01`–`WP12-D` local implementation merged (`260/260` pytest, `50/50` Vitest, `13/13` Playwright E2E, `1/1` local live-backend smoke, `sam validate/build` PASS); `WP11` AWS deployment, `WP12-C`/`WP12-D` live cloud smoke, and `WP14` remain PENDING / LOCKED behind region & account-owner authorization.

> **Completion truth rule:** Verified on `main` (`2bdb40b93579246eeb37791a57796b192254e096`): `WP01` (local + read-only AWS identity), `WP02`–`WP10`, `WP12-A`, `WP12-B`, local `WP12-C`/`WP12-D`, and `WP11` IaC implementation are merged and locally verified. Live AWS deployment (`WP11` Gates 1–4 & Amplify Hosting), cloud smoke (`WP12-C`/`WP12-D`), and `WP14` submission have **not** been executed and must not be marked passed.

## 1. Final package ownership summary

| ID | Deliverable | Owner | Branch | Current status / readiness | Exclusive write area |
|---|---|---|---|---|---|
| `WP01` | Link proof: remaining AWS identity, credits, concurrency, Docker (`linux/amd64`), SAM, native Lambda smoke | **Srinivash** (Python/schema partial by Daksh already on `main`) | `link/aws-foundation` | **MERGED ON `main`** (PR #9 `6529cdc`; local Python/Docker/SAM/RIE PASS; historical `2026-12-18 IST` read-only STS identity & `get-account-settings` PASS with `ConcurrentExecutions: 10` / `UnreservedConcurrentExecutions: 10` observed in configured `ap-southeast-2` — **not** region confirmation or deploy authorization; recheck current quota in approved region per `infrastructure/DEPLOY_RUNBOOK.md` before deployment; live cloud smoke NOT RUN) | AWS/Docker/SAM scripts in `tools/link/`, sanitized reports in `management/link/` (preserve existing Daksh Link reports) |
| `WP02` | Census/OSM seed, provenance, Open-Meteo weather adapter & data pipeline | **Daksh** | `feature/wp02-data` | **MERGED ON `main`** (`test_weather.py`: 21 passed, `test_seed.py`: 10 passed) | `datasets/`, `tools/data/weather.py`, `tools/data/seed.py`, `tests/unit/test_weather.py`, `tests/unit/test_seed.py` |
| `WP03` | Shared generated schemas (`0.1`), fixtures, and validator | **Daksh** | `feature/wp03-contracts` | **MERGED ON `main`** (`generate_schema.py --check` PASS; `test_validation.py`: 87 passed) | `contracts/`, `tools/engine/validation.py`, `tests/unit/test_validation.py`, `management/handoffs/WP03.md` |
| `WP04` | Graph, scenarios, and physical LP constraint builder (`DispatchNetwork`, `PhysicalLPSystem`) | **Daksh** | `feature/wp04-graph` | **MERGED ON `main`** (`test_graph.py`: 16 passed) | `tools/engine/graph.py`, `tests/unit/test_graph.py` |
| `WP05` | Optimization engine and fairness diagnostic (`RawSolution`, `RawSolveOutcome`) | **Aryan** | `feature/wp05-optimizer` | **MERGED ON `main`** (`test_optimizer.py`: 24 passed) | `tools/engine/optimizer.py`, `tests/unit/test_optimizer.py` |
| `WP06-A` | Independent evaluator (`Plan` materialization, metrics, post-serialization verification, offline holdout) | **Aryan** | `feature/wp06a-evaluator` | **MERGED ON `main`** (`test_evaluator.py`: 22 passed) | `tools/engine/evaluator.py`, `tests/unit/test_evaluator.py` |
| `WP06-B` | Iterative water-filling baselines (`population`, `equal`, `gap`) and operator allocation feasibility | **Aryan** | `feature/wp06b-baselines` | **MERGED ON `main`** (`test_baselines.py`: 15 passed) | `tools/engine/baselines.py`, `tests/unit/test_baselines.py` |
| `WP07` | Backend API orchestration (`handler.py`, `router.py`, `config.py`) and S3 weather-cache adapter | **Srinivash** | `feature/wp07-backend` | **MERGED ON `main`** (PR #12 `3f5b804`; `test_api.py`: 29 passed; real local HTTP endpoints verified) | `backend/`, `tests/unit/test_api.py` |
| `WP08` | Frontend scenario builder, MapLibre/vector map, and provenance presentation | **Pankaj** | `feature/wp08-scenarios-map` | **MERGED ON `main`** (verified in Vitest `50/50` & Playwright `13/13`) | `frontend/src/features/scenarios/`, `frontend/src/features/maps/` |
| `WP09` | Frontend results, baseline comparison dashboard, and client-side CSV export | **Pankaj** | `feature/wp09-results` | **MERGED ON `main`** (PR #8 `f933874` + PR #14 `2bdb40b` ADR 012 tie fix; verified in Vitest & Playwright) | `frontend/src/features/results/` |
| `WP10` | Frontend scaffolding, shared manifests, `WorkspaceState`, typed API client & dev mock adapter | **Pankaj** | `feature/wp10-frontend-shell` | **MERGED ON `main`** (PR #10 `3fecb63`, PR #11 `77624b7` route isolation; `typecheck` & `vite build` PASS) | `frontend/package.json`, `frontend/tsconfig.json`, `frontend/vite.config.ts`, `frontend/tailwind.config.*`, `frontend/index.html`, `frontend/src/index.css`, `frontend/src/app/`, `frontend/src/services/` |
| `WP11` | AWS infrastructure, Docker `linux/amd64` container, SAM, ECR, Amplify Hosting, CloudWatch, S3 weather cache | **Srinivash** | `feature/wp11-infrastructure` | **INFRASTRUCTURE IMPLEMENTATION MERGED ON `main` (PR #13 `8b6a9a6`); AWS DEPLOYMENT NOT PERFORMED** (`sam validate --lint` & `sam build --use-buildkit` PASS; Gates 1–4 & Amplify Hosting locked pending region & owner approval) | `infrastructure/` |
| `WP12-A` | Integration coordination, shared E2E regression tests, root Python manifest & shared Python entrypoints | **Daksh** | `feature/wp12-integration` | **MERGED ON `main`** (`test_end_to_end.py`: 24 passed) | `tests/integration/test_end_to_end.py`, shared integration harness, root `pyproject.toml` / `requirements.txt`, `tools/engine/__init__.py` |
| `WP12-B` | Reproducible benchmarks and offline 300-scenario holdout evaluation | **Aryan** | `feature/wp12b-benchmark` | **MERGED ON `main`** (`test_benchmark.py`: 6 passed) | `tests/integration/test_benchmark.py`, benchmark scripts and sanitized evidence |
| `WP12-C` | Backend integration tests and live cloud smoke verification | **Srinivash** | `feature/wp12c-cloud-tests` | **LOCAL COMPLETE (`test_backend_integration.py`: 6 passed on `main`); CLOUD VERIFICATION PENDING** (locked behind `WP11` Gates 1–4 & owner approval) | `tests/integration/test_backend_integration.py`, cloud smoke scripts and sanitized evidence |
| `WP12-D` | Playwright browser E2E, race/stale/CSV-escape, and accessibility testing | **Pankaj** | `feature/wp12d-browser-tests` | **LOCAL & LOCAL LIVE-BACKEND COMPLETE (PR #10/#11/#14 on `main`: `13/13` E2E + `1/1` local `07-live-smoke.spec.ts` PASS); CLOUD LIVE SMOKE PENDING** (awaits Amplify URL) | `frontend/tests/e2e/`, browser-test config (e.g., `frontend/playwright.config.ts`) |
| `WP13` | Deferred post-P0 services (DynamoDB, EventBridge, SQS, Claude/Bedrock) | **Unassigned (Deferred)** | — | **DEFERRED / LOCKED** until P0 passes and team approves expansion | Separately scoped later |
| `WP14` | Demo video (< 3 min), writeup, submission, and signed-out verification | **Pankaj** | `release/submission` | **PENDING** (awaits live AWS deployment/cloud smoke, final demo video, writeup, attributions, public checks & portal submission) | `submission/`, approved `README.md` submission edits |

---

## 2. Dependency-aware execution matrix

Do **not** treat a dependency's full implementation as a prerequisite when its frozen interface (`GEMINI.md`, `DATA_CONTRACTS.md`, `API_CONTRACT.md`, `OPTIMIZATION_ENGINE.md`, `FRONTEND_SPEC.md`, `contracts/`) is sufficient. No global AWS gate applies to local development.

| Package | Dependencies required to start | Replaceable with frozen interfaces or test doubles | Dependencies required for final integration acceptance |
|---|---|---|---|
| `WP01` | Blueprint `0.1`; owner-approved AWS profile/region for live cloud checks | Local Docker/SAM container smoke testable before cloud account checks | Authorized AWS identity, budget alerts, concurrency check, `linux/amd64` container smoke |
| `WP02` | `WP03` (`contracts/` types) + passed Link probes (`Open-Meteo`, `Census`, `OSM`) | Mocked Open-Meteo HTTP responses & optional S3 cache in unit tests | Real `datasets/` Zanskar seed + verified Open-Meteo/fallback unit tests |
| `WP03` | Blueprint `0.1`, Python scientific Link (PASS), cross-language JSON Schema Link (PASS) | None (leaf foundation package) | `pytest`, schema drift check, TS/Ajv fixture suite PASS, merged to `main` |
| `WP04` | `WP03` (`contracts/`, `validation.py`), Python scientific Link | None (`OPTIMIZATION_ENGINE.md` freezes `DispatchNetwork` / `PhysicalLPSystem`) | Real `build_dispatch_graph` & `build_physical_flow_system` unit tests PASS on `main` |
| `WP05` | `WP03` + frozen `WP04` interface (`DispatchNetwork`, `PhysicalLPSystem`) | `WP04` implementation replaceable with controlled test doubles matching `OPTIMIZATION_ENGINE.md` | Real `WP04` (`graph.py`) + `WP06-A` (`evaluator.py`) cross-checks + ADR 012 HiGHS scale/timeout tests |
| `WP06-A` | `WP03` only (`contracts/`, `validation.py`) — must NOT wait for `WP04` | None (`evaluator.py` does not import `graph.py`, `optimizer.py`, or `baselines.py`) | Real `WP03` contracts + ADR 012 post-serialization verification & holdout tests |
| `WP06-B` | `WP03` + frozen `WP04` interface (`DispatchNetwork`, `PhysicalLPSystem`) | `WP04` implementation replaceable with controlled test doubles matching `OPTIMIZATION_ENGINE.md` | Real `WP04` (`graph.py`) + `WP06-A` (`evaluator.py`) + ADR 013 water-filling/L1 tests |
| `WP07` | `WP03` + frozen `WP02`/`WP04`/`WP05`/`WP06-A`/`WP06-B` signatures | All of `WP02`, `WP04`, `WP05`, `WP06-A`, `WP06-B`, and S3 boto3 client mocked locally | Real `WP02`, `WP04`, `WP05`, `WP06-A`, `WP06-B` wired in `backend/` with `test_api.py` PASS |
| `WP08` | `WP03` TS contracts/fixtures + `WP10` shell/state interface | Backend API replaced by `WP10` dev mock adapter + `contracts/fixtures/` | Integrated into `WP10` app shell + tested against real/mock API (`WP12-D`) |
| `WP09` | `WP03` TS contracts/fixtures + `WP10` shell/state interface | Backend API replaced by `WP10` dev mock adapter + `contracts/fixtures/` | Integrated into `WP10` app shell + stale/CSV-escape verified (`WP12-D`) |
| `WP10` | `WP03` (`contracts/ts/`, `contracts/fixtures/`) | Backend API replaced by `VITE_USE_MOCK_API` fixture adapter; no AWS needed | Full frontend build (`tsc` + `vite build`) wired to `WP08` + `WP09` + live/local API |
| `WP11` | `WP01` (AWS/Docker/SAM Link PASS) + explicit account-owner approval + `WP07` | Local `sam local` build before cloud deploy (requires Docker) | Real `backend/`, `tools/`, `datasets/` packaged on `linux/amd64`, deployed via SAM + Amplify |
| `WP12-A` | `WP03` on `main` (for root setup); `WP02`, `WP04`–`WP07` for full E2E | None (integration test package) | Full Python `WP02`–`WP07` real-solver E2E regression suite PASS |
| `WP12-B` | `WP03`, `WP04`, `WP05`, `WP06-A`, `WP06-B` (+ `WP02` seed for Zanskar holdout) | Synthetic seed fixture from `WP03` before `WP02` seed lands | Real `WP02` seed + real `WP04`–`WP06` reproducible benchmark & 300-scenario holdout |
| `WP12-C` | `WP07` + real `WP02`–`WP06` (local backend integration); `WP01` + `WP11` + owner approval (live cloud) | Mocked Open-Meteo in `test_backend_integration.py` | Local backend integration PASS + live deployed `/health`, `/v1/network`, `/v1/optimize` smoke PASS |
| `WP12-D` | `WP10`, `WP08`, `WP09` | `WP10` mock API (`VITE_USE_MOCK_API`) or local `WP07` server before AWS deploy | Playwright signed-out P0 suite + accessibility checks PASS against live/preview app |
| `WP14` | Stable P0 (`WP12-A`..`D` passing) + live AWS evidence (`WP11`/`WP12-C`) | Draft storyboard/writeup structure prepared early (no fabricated metrics) | < 3 min YouTube video, writeup, signed-out verification, clean Git history, portal receipt |

---

## 3. Non-idling policy and file-transfer rules

1. **Unblock via frozen interfaces:** If an engineer cannot advance an assigned task due to an upstream dependency, first check whether an approved mock, fixture (`contracts/fixtures/`), or frozen interface (`OPTIMIZATION_ENGINE.md`, `API_CONTRACT.md`, `DATA_PIPELINE.md`, `FRONTEND_SPEC.md`) resolves the blocker.
2. **Finish independent slices:** Continue independent implementation portions and unit tests on the current branch.
3. **Advance personal queue:** Move to the next ready package in the engineer's assigned queue.
4. **Claim unstarted ready work:** If an engineer's personal queue is exhausted, claim an unstarted ready package by recording the ownership transfer here before starting work.
5. **Assist via exclusive submodules:** If another engineer needs assistance, take a separable submodule or test suite with **exclusive file ownership**.

**Strict ownership & scheduling rules:**
- Never allow two engineers to edit the same file simultaneously. One active owner per file at all times.
- Record any ownership or file transfer in `management/WORK_PACKAGES.md` through the integration owner (`Daksh`) **before** overlapping implementation begins.
- Do not make every routine ownership transfer or in-contract choice require a team meeting.
- Genuine dependency waiting is acceptable near final integration when all remaining independent work is exhausted. A 90–95% parallel utilization target is a scheduling objective, **not** a fabricated progress metric.

---

## 4. Shared integration & `WP12` configuration dependencies

- **Shared integration roles (decentralized routine merges):**
  - **Daksh:** Shared contract (`contracts/`, `GEMINI.md` governance) and Python integration owner (`tools/engine/__init__.py`, root Python dependency manifest, `tests/integration/test_end_to_end.py`).
  - **Aryan:** Mathematical implementation and numerical regression tests (`tools/engine/optimizer.py`, `evaluator.py`, `baselines.py`, `tests/integration/test_benchmark.py`).
  - **Srinivash:** Infrastructure manifests, backend configuration, and deployment (`infrastructure/`, `backend/`, `tests/integration/test_backend_integration.py`).
  - **Pankaj:** Frontend shared manifests, state, and entrypoints (`frontend/package.json`, `frontend/src/app/`, `frontend/src/services/`, `frontend/tests/e2e/`).
  - Package owners integrate reviewed, tested work within their own scope rather than bottlenecking routine approvals through Daksh. Shared contract changes (`GEMINI.md`, `contracts/`), solver-policy changes (`OPTIMIZATION_ENGINE.md`), and cloud spending still require existing explicit approvals.
- **AWS account & authorization separation:** AWS account ownership and cloud-resource authorization are separate from package ownership. Do **not** assume Srinivash owns an AWS account. If another teammate owns the AWS account, coordinate authorized profile/IAM access without sharing credentials.
- **Explicit shared configuration dependencies across `WP12`:**
  - `WP12-A` owns unifying root Python dependencies (reconciling `contracts/requirements.txt` and `tools/link/requirements-python-foundation.txt` + `pytest`/`boto3` dev/runtime pins) and `tools/engine/__init__.py`. Before `WP12-A` merges root Python packaging, packages run pytest with repo root on `PYTHONPATH` against `.venv`.
  - `WP12-B` depends on `WP12-A`'s Python environment/import paths (and `WP02` seed once available) and keeps benchmark outputs/scripts strictly inside its own non-overlapping paths.
  - `WP12-C` aligns `backend/` and `infrastructure/` Python dependencies/Dockerfile (`WP07` + `WP11`) with `WP12-A`'s pinned versions; live cloud smoke stays locked until `WP01` + `WP11` + owner approval.
  - `WP12-D` coordinates `frontend/package.json` devDependencies (`@playwright/test`, axe/accessibility plugin) with `WP10` (both owned by Pankaj, avoiding cross-engineer manifest conflicts).

---

## 5. Detailed per-package specifications (Git & Antigravity workflow)

> **Antigravity chat & Git rules (all packages):** Start each independent work package in a **NEW Antigravity chat** and its assigned Git branch. Continue the same chat for corrections, tests, and checkpoint commits within that package; close the chat once accepted and merged. Push meaningful checkpoint commits early. Publish early interface checkpoints to `main` when tested and reviewed, even if the rest of the package is still in progress. Never force-push, discard another engineer's work, or expose secrets.

### `WP01` — AWS, Docker, SAM & native Lambda smoke verification
- **Owner:** Srinivash (Python `3.12.10` scientific & cross-language schema Link checks already completed by Daksh and merged on `main`)
- **Branch:** `link/aws-foundation`
- **Allowed paths:** New AWS/Docker/SAM Link probe scripts under `tools/link/` and sanitized verification reports under `management/link/` (do **not** overwrite Daksh's `PYTHON_FOUNDATION.md`, `CONTRACT_COMPATIBILITY.md`, or `LINK_REPORT.md`).
- **Start readiness:** **READY NOW** (branch from `main`). If account authorization, downloads, or tool installation block useful progress, switch immediately to `WP07` local backend work once `WP03` is on `main`.
- **First interface checkpoint:** Local `docker --version`, `sam --version`, `aws --version`, and `linux/amd64` SciPy/HiGHS container build + `sam local invoke` smoke output committed/documented.
- **Final acceptance tests:** Sanitized proof of `aws sts get-caller-identity` (account IDs masked), region, `aws lambda get-account-settings` concurrency check, `$5`/`$10` budget confirmation (with account owner), `linux/amd64` SciPy HiGHS native Lambda smoke invoke, and CORS/outbound Open-Meteo check.
- **Merge requirements:** All executed checks honestly reported (never mark unperformed checks passed), zero secrets or raw account IDs in files/logs, report committed to `management/link/`.
- **Next ready assignment:** `WP07` (locally mocked backend) or `WP11` (only if `WP01` passes + `WP07` ready + account-owner approval obtained).

### `WP02` — Census/OSM seed, provenance, weather adapter & data pipeline
- **Owner:** Daksh
- **Branch:** `feature/wp02-data`
- **Allowed paths:** `datasets/`, `tools/data/weather.py`, `tools/data/seed.py`, `tools/data/__init__.py` (or data helpers under `tools/data/`), `tests/unit/test_weather.py`, `tests/unit/test_seed.py`.
- **Start readiness:** Ready after `WP03` merges to `main` (can also be pulled forward or transferred if needed); Daksh executes `WP04` first so `Aryan` is never blocked on real graph integration.
- **First interface checkpoint:** `tools/data/weather.py` and `tools/data/seed.py` matching frozen signatures in `architecture/DATA_PIPELINE.md`, plus initial valid `datasets/` Zanskar `NetworkSeed` + `Scenario[]` templates validated against `WP03` schemas.
- **Final acceptance tests:** `pytest tests/unit/test_weather.py tests/unit/test_seed.py` covering mocked Open-Meteo `200`, UTC `:00Z` normalization, null preservation, `1–2` bounded retries, timeout -> `stale`/`unavailable` fallback, `WeatherResource.id` regex compliance, `NetworkSeed` schema validation (`warehouse_operational_source` included), and Census/OSM provenance attribution.
- **Merge requirements:** Unit tests passing, zero raw large `.tmp/` downloads committed, ODbL/Census attributions preserved, `WP03` contract validation passing on all `datasets/` JSON files.
- **Next ready assignment:** `WP12-A` (integration coordination & E2E harness).

### `WP03` — Shared generated schemas (`0.1`), fixtures, and validator
- **Owner:** Daksh
- **Branch:** `feature/wp03-contracts`
- **Allowed paths:** `contracts/`, `tools/engine/validation.py`, `tests/unit/test_validation.py`, `management/handoffs/WP03.md`.
- **Start readiness:** Authorized under `PROC-001`. **Implementation & tests verified at `58ec58b`** (`87` pytest tests, `generate_schema.py --check`, TS `npm run verify` `35/35` fixtures).
- **First interface checkpoint:** `d003cb6` (`contracts/python/`, `contracts/ts/`, `contracts/schema/wintervault.0.1.schema.json`).
- **Final acceptance tests:** `pytest tests/unit/test_validation.py` (`87 passed`), `contracts/scripts/generate_schema.py --check`, `cd contracts && npm run verify` (`35/35` fixtures).
- **Merge requirements:** **Immediate next action:** Merge `feature/wp03-contracts` (`58ec58b`) into `main` so `WP04`, `WP06-A`, `WP07`, and `WP10` can branch cleanly from `main`.
- **Next ready assignment:** `WP04` (graph and physical constraint system).

### `WP04` — Graph and physical constraint system
- **Owner:** Daksh
- **Branch:** `feature/wp04-graph`
- **Allowed paths:** `tools/engine/graph.py`, `tests/unit/test_graph.py`.
- **Start readiness:** **READY IMMEDIATELY AFTER `WP03` MERGE TO `main`** (Priority 1 for Daksh).
- **First interface checkpoint:** Early verified checkpoint implementing `DispatchNetwork`, `PhysicalLPSystem`, `GraphError`, `build_dispatch_graph`, and `build_physical_flow_system` (exact frozen fields/types in `architecture/OPTIMIZATION_ENGINE.md`) with core unit tests, merged to `main` as soon as reviewed/tested to unblock real-graph integration for `WP05` and `WP06-B`.
- **Final acceptance tests:** `pytest tests/unit/test_graph.py` passing reachability (`dispatch_open` & `dispatch_capacity_kg > 0`), empty-roads/unreachable cases, `nx.MultiGraph` parallel-edge preservation, bidirectional road capacity matrices, junction/community transshipment conservation (`A_eq_flow`, `A_ub_phys`, sorted IDs, CSC matrices), and `requirement_matrix` ($D_{is} = d_i \cdot T_{is}$).
- **Merge requirements:** `WP03` merged on `main`, `test_graph.py` green, frozen signatures in `OPTIMIZATION_ENGINE.md` matched exactly, no edits outside allowed paths.
- **Next ready assignment:** `WP02` (data pipeline & Zanskar seed).

### `WP05` — Optimization engine and fairness diagnostic
- **Owner:** Aryan
- **Branch:** `feature/wp05-optimizer`
- **Allowed paths:** `tools/engine/optimizer.py`, `tests/unit/test_optimizer.py`.
- **Start readiness:** Ready after `WP03` merges to `main` (start immediately after/alongside `WP06-A` using frozen `WP04` `DispatchNetwork`/`PhysicalLPSystem` interfaces and controlled test doubles; do not wait for full `WP04` implementation to start).
- **First interface checkpoint:** 3-stage lexicographic LP + diagnostic LP returning `RawSolveOutcome` / `RawSolution` against `WP04` interface doubles.
- **Final acceptance tests:** `pytest tests/unit/test_optimizer.py` integrated with **real `WP04` `graph.py`** (and cross-checked with `WP06-A` `evaluator.py`), covering known-answer bottleneck, tiny-scale (`0.01 kg`), large-scale (`1e8 kg` & `1.08e10 kg`), zero-objective (`Z1* = 0`), ADR 012 ULP-safe $\epsilon_{\text{lex}}$ & per-constraint $\epsilon_{\text{feas}}$ under actual HiGHS, single shared `10s` monotonic deadline across stages, and infeasible diagnostic `max_feasible_alpha`.
- **Merge requirements:** Real `WP04` integration tests passing (not mocks alone), `optimizer.py` does not import `evaluator.py`, zero I/O, no edits outside allowed paths.
- **Next ready assignment:** `WP06-B` (if not already started) or `WP12-B` (benchmarks & offline holdout).

### `WP06-A` — Independent evaluator
- **Owner:** Aryan
- **Branch:** `feature/wp06a-evaluator`
- **Allowed paths:** `tools/engine/evaluator.py`, `tests/unit/test_evaluator.py`.
- **Start readiness:** **READY IMMEDIATELY AFTER `WP03` MERGE TO `main`** (Priority 1 for Aryan; requires `WP03` only and **must NOT wait for `WP04`**).
- **First interface checkpoint:** `materialize_and_verify_plan`, `verify_plan_feasibility`, `evaluate_plan`, and `PlanVerificationError` matching `architecture/OPTIMIZATION_ENGINE.md` signatures, published early to `main` to unblock `WP05`/`WP06-B`/`WP07` cross-checks.
- **Final acceptance tests:** `pytest tests/unit/test_evaluator.py` verifying clamping/netting/flow-omission (`> 1e-7 kg`), exact `0.0` unreachable allocations, zero closed-road flows, per-constraint $\epsilon_{\text{feas}}(\text{scale})$, dimensionless `1e-8` ratio check, hard $\alpha$ (`check_alpha=True`), objective consistency (`eps_lex`), `PlanVerificationError` on post-serialization failure, and offline `evaluate_plan` over `300+` scenarios with `coverage_ratio=null` for `T_is=0`.
- **Merge requirements:** Does not import `optimizer.py`, `baselines.py`, or `build_physical_flow_system`; zero I/O; `test_evaluator.py` green against `WP03` fixtures.
- **Next ready assignment:** `WP05` (optimization engine) and `WP06-B` (baselines).

### `WP06-B` — Iterative water-filling baselines and operator allocation feasibility
- **Owner:** Aryan
- **Branch:** `feature/wp06b-baselines`
- **Allowed paths:** `tools/engine/baselines.py`, `tests/unit/test_baselines.py`.
- **Start readiness:** Ready after `WP03` merges to `main` (can begin against frozen `WP04` interface with controlled test doubles; real `WP04` required for final acceptance).
- **First interface checkpoint:** `validate_and_solve_operator_raw`, `generate_baseline_raws`, `OperatorInfeasibleError`, and `SolverTimeoutError` matching `architecture/OPTIMIZATION_ENGINE.md` signatures.
- **Final acceptance tests:** `pytest tests/unit/test_baselines.py` integrated with **real `WP04` `graph.py`** (and verified via `WP06-A` `evaluator.py`), covering ADR 013 deterministic iterative water-filling (`population`, `equal`, `gap`), sorted-ID redistribution rounds, unreachable exclusion, `gap` positive-gap/storage capping, zero-weight/zero-gap immediate skip, two-stage L1 projection + min-distance cycle-free flows, unused-stock warning documentation, and `operator` feasibility failure / timeout behavior.
- **Merge requirements:** Real `WP04` integration tests passing, returns `RawSolution` without computing `Plan` metrics, zero I/O, no edits outside allowed paths.
- **Next ready assignment:** `WP12-B` (benchmarks and offline holdout evaluation).

### `WP07` — Backend API orchestration and S3 weather-cache adapter
- **Owner:** Srinivash
- **Branch:** `feature/wp07-backend`
- **Allowed paths:** `backend/` (`handler.py`, `router.py`, `config.py`, S3 cache adapter, `__init__.py`), `tests/unit/test_api.py`.
- **Start readiness:** **READY AFTER `WP03` MERGE TO `main`** (fallback immediately if `WP01` is blocked on downloads/auth/installs; uses `WP03` contracts + mocked `WP02`/`WP04`/`WP05`/`WP06-A`/`WP06-B` and mocked `boto3` S3).
- **First interface checkpoint:** `lambda_handler` and framework-agnostic `dispatch_request` + `backend/config.py` with `GET /health`, `GET /v1/network`, `GET /v1/weather`, `GET /v1/scenario/templates`, `POST /v1/optimize`, `POST /v1/simulate` (404 on `/v1/plans/*`) passing mocked unit tests.
- **Final acceptance tests:** `pytest tests/unit/test_api.py` covering `400 MALFORMED_JSON` (`NaN`/`Infinity` rejected), `413 PAYLOAD_TOO_LARGE` (`> 128 KiB`), `422 INVALID_INPUT` (including operator infeasibility taking precedence before `solve_optimal_plan`), `200` `optimal`/`infeasible`/`timeout`/`error` on `/v1/optimize`, `503 SOLVER_TIMEOUT` & `500 INTERNAL_ERROR` on `/v1/simulate`, S3 weather cache hit/stale/unavailable fallback, and sanitized CloudWatch JSON logging.
- **Merge requirements:** Zero duplicate solver/validation/metric math in `backend/`, `test_api.py` green, no hardcoded secrets or AWS account IDs.
- **Next ready assignment:** `WP11` (if `WP01` + owner approval ready) or `WP12-C` (local backend integration).

### `WP08` — Frontend scenario builder, map, and provenance presentation
- **Owner:** Pankaj
- **Branch:** `feature/wp08-scenarios-map`
- **Allowed paths:** `frontend/src/features/scenarios/`, `frontend/src/features/maps/`.
- **Start readiness:** Waiting on `WP10` first interface checkpoint (`WorkspaceState`, callbacks, typed API client, map/UI dependencies in `frontend/package.json`). Uses `WP03` synthetic fixtures via `WP10` mock adapter.
- **First interface checkpoint:** Editable `Overview` + `Scenario builder` views + MapLibre/vector map rendering `NetworkSeed` (`warehouse`, `junctions`, `communities`, parallel/closed roads) wired to `WP10` `WorkspaceState`.
- **Final acceptance tests:** Component/TypeScript build checks (`tsc --noEmit` + `vite build`) verifying valid `OptimizationRequest` edits, `weight` sum-to-`1.0` (`1e-8`) indicator, honest provenance preservation on edits (ADR 011, never relabeling unchanged `synthetic`/`historical` values), separate `dispatch_open` vs `post_dispatch_closed_road_ids`, contextual-only weather/post-dispatch notices, and `/v1/simulate` preview error handling.
- **Merge requirements:** Zero duplicate API client or solver logic, responsive/accessible controls, passes TypeScript check and build with `WP10`.
- **Next ready assignment:** `WP09` (results, comparison, CSV export).

### `WP09` — Frontend results, comparison dashboard, and CSV export
- **Owner:** Pankaj
- **Branch:** `feature/wp09-results`
- **Allowed paths:** `frontend/src/features/results/`.
- **Start readiness:** Waiting on `WP10` first interface checkpoint (uses `WP03` synthetic fixtures via `WP10` mock adapter).
- **First interface checkpoint:** `Compare` and `Plan` panels consuming `activeResult` & `lastSolvedRequest` with baseline comparison charts/tables and CSV export implementation.
- **Final acceptance tests:** Build/unit checks verifying exact unrounded metrics from backend, `maximum_feasible_minimum_coverage` on `infeasible`, `timeout`/`error` states, unused stock & fairness violation notes, omission of `%` reduction when baseline `weighted_unmet_kg == 0`, stale-result banner + **CSV export disabled when stale**, and RFC 4180 + formula-prefix escaping (`=`, `+`, `-`, `@`, `\t`, `\r`) on text cells only.
- **Merge requirements:** Zero client-side solver/metric recalculation, TypeScript & Vite build green, stale/CSV invariants verified.
- **Next ready assignment:** `WP12-D` (browser and accessibility testing).

### `WP10` — Frontend project scaffolding, shared state, typed API client, and mock adapter
- **Owner:** Pankaj
- **Branch:** `feature/wp10-frontend-shell`
- **Allowed paths:** `frontend/package.json`, `frontend/package-lock.json`, `frontend/tsconfig.json`, `frontend/vite.config.ts`, `frontend/tailwind.config.*`, `frontend/index.html`, `frontend/src/index.css`, `frontend/src/main.tsx`, `frontend/src/app/`, `frontend/src/services/`, and shared `frontend/` root config files.
- **Start readiness:** **READY IMMEDIATELY AFTER `WP03` MERGE TO `main`** (Priority 1 for Pankaj; uses `contracts/ts/` and `contracts/fixtures/`; no live backend or AWS required).
- **First interface checkpoint:** Runnable Vite + React + TypeScript + Tailwind shell with `WorkspaceState` (`activeOptimizeSeq`, `inFlightOptimizeSnapshot`, `activeSimulateSeq`, `inFlightSimulateSnapshot`, `lastSolvedRequest`, `isResultStale`), typed API client, and `VITE_USE_MOCK_API` fixture switch merged early to `main` to unblock `WP08` and `WP09`.
- **Final acceptance tests:** `npm run build` (`tsc` + `vite build`) passes cleanly with `VITE_USE_MOCK_API` forced `false` in production builds, monotonic request sequence race guard verified, bounded GET/transient-only retries (max `2`, never retrying `422`/`200 timeout`/`503 SOLVER_TIMEOUT`), `128 KiB` / `30s` client timeout handling.
- **Merge requirements:** Reuses `contracts/ts/` types without duplicating schema shapes, production build clean, `VITE_USE_MOCK_API=false` default in prod.
- **Next ready assignment:** `WP08` (scenario builder & map) and `WP09` (results & CSV export).

### `WP11` — AWS infrastructure, packaging, deployment, and hosting
- **Owner:** Srinivash
- **Branch:** `feature/wp11-infrastructure`
- **Allowed paths:** `infrastructure/` (`template.yaml`, `Dockerfile`, `samconfig.toml` sanitized, deploy/rollback/cleanup runbooks).
- **Start readiness:** **LOCKED** until `WP01` (AWS/Docker/SAM Link checks PASS), explicit **account-owner authorization** for cloud resource creation, and `WP07` (`backend/`) are satisfied.
- **First interface checkpoint:** `sam validate --lint` + `linux/amd64` `Dockerfile` building `backend/` + `tools/` + `datasets/` + `contracts/` and passing `sam local start-api` / `sam local invoke`.
- **Final acceptance tests:** Live SAM deploy (API GW HTTP API + Lambda 2048 MB/25s + ECR + CloudWatch 7d + private S3 weather cache, zero DynamoDB/EventBridge/SQS/Bedrock, least-privilege IAM, restricted CORS), Amplify Hosting live build (`VITE_API_BASE_URL`), and live `GET /health` + `POST /v1/optimize` known-answer response on `linux/amd64`.
- **Merge requirements:** No secrets/keys/account IDs committed, rollback & post-judging cleanup instructions documented, ECR digest & stack version recorded (never in public secrets).
- **Next ready assignment:** `WP12-C` (live cloud smoke tests).

### `WP12-A` — Integration coordination, shared E2E regression tests & root Python setup
- **Owner:** Daksh
- **Branch:** `feature/wp12-integration`
- **Allowed paths:** `tests/integration/test_end_to_end.py`, shared integration test fixtures/helpers under `tests/integration/` (excluding `test_benchmark.py` and `test_backend_integration.py`), root `pyproject.toml` / `requirements.txt`, `tools/engine/__init__.py`.
- **Start readiness:** Root manifest/entrypoint prep can start after `WP03` merges to `main`; full E2E acceptance requires `WP02`, `WP04`, `WP05`, `WP06-A`, `WP06-B`, and `WP07`.
- **First interface checkpoint:** Root Python dependency manifest + `tools/engine/__init__.py` + E2E test skeleton merged to `main`.
- **Final acceptance tests:** `pytest tests/integration/test_end_to_end.py` running real `WP02` seed -> `WP03` validation -> `WP04` graph -> `WP05` optimizer -> `WP06-B` baselines -> `WP06-A` evaluator -> `WP07` `dispatch_request` end-to-end across all `TESTING_PROTOCOL.md` deterministic cases.
- **Merge requirements:** Full unit + `test_end_to_end.py` suite green with zero skipped assertions.
- **Next ready assignment:** Integration support / release candidate stabilization.

### `WP12-B` — Reproducible benchmarks and offline holdout evaluation
- **Owner:** Aryan
- **Branch:** `feature/wp12b-benchmark`
- **Allowed paths:** `tests/integration/test_benchmark.py`, benchmark runner scripts and sanitized benchmark evidence under `tests/integration/` or `management/` (non-overlapping with `WP12-A`/`WP12-C`).
- **Start readiness:** Waiting on `WP04`, `WP05`, `WP06-A`, `WP06-B` (can prototype against `WP03` seed fixture before `WP02` Zanskar seed lands).
- **First interface checkpoint:** Reproducible benchmark script + `test_benchmark.py` running on `WP03` representative fixture.
- **Final acceptance tests:** `pytest tests/integration/test_benchmark.py` + reproducible benchmark evidence comparing `optimized` vs `population`, `equal`, `gap` (and `operator`) on identical Zanskar resources/scenarios, plus offline `evaluate_plan` on `300` held-out scenarios (zero reoptimization), documenting unused stock, fairness violations, solver version, warm latency (`<2s` target measured honestly), and zero reuse of unverified `48.8%` claims.
- **Merge requirements:** All metrics reproducible from versioned inputs/scripts, honest caveats recorded, `test_benchmark.py` green.
- **Next ready assignment:** Regression fixes for P0 freeze (Dec 19).

### `WP12-C` — Backend integration and live cloud smoke testing
- **Owner:** Srinivash
- **Branch:** `feature/wp12c-cloud-tests`
- **Allowed paths:** `tests/integration/test_backend_integration.py`, cloud smoke scripts and sanitized smoke evidence (non-overlapping with `WP12-A`/`WP12-B`).
- **Start readiness:** Local `test_backend_integration.py` starts once `WP07` + `WP02`–`WP06` are on `main`; live cloud smoke remains **LOCKED** until `WP01`, `WP11`, and explicit account-owner approval.
- **First interface checkpoint:** `tests/integration/test_backend_integration.py` testing real local `WP07` + real `tools/engine/` + mocked Open-Meteo/S3.
- **Final acceptance tests:** Local backend integration suite PASS + live AWS smoke verification against deployed `/health`, `/v1/network`, `/v1/weather`, `/v1/scenario/templates`, `/v1/optimize` (known-answer fixture), and `/v1/simulate` (`422` & `200`), with CloudWatch sanitized log confirmation and warm/cold timings recorded.
- **Merge requirements:** Zero secrets or raw account IDs in smoke logs/evidence, all assertions executed and passing.
- **Next ready assignment:** Release-blocking backend/cloud support during Dec 19–20 freeze.

### `WP12-D` — Browser and accessibility testing
- **Owner:** Pankaj
- **Branch:** `feature/wp12d-browser-tests`
- **Allowed paths:** `frontend/tests/e2e/`, browser-test config (e.g., `frontend/playwright.config.ts`). (Coordinate `frontend/package.json` script additions within Pankaj's own `WP10` scope.)
- **Start readiness:** Waiting on `WP10`, `WP08`, `WP09` (can execute against local API or `VITE_USE_MOCK_API` while `WP11` deploys, then re-run against live Amplify URL).
- **First interface checkpoint:** Playwright test harness running signed-out load + `Overview` -> `Optimize` smoke against local frontend.
- **Final acceptance tests:** Full Playwright P0 suite passing: signed-out load, map/provenance badges (`warehouse_operational_source` & edit preservation), scenario edit, in-flight race guard (edit while pending -> stale banner), **CSV export disabled when stale**, CSV formula-prefix escaping (`=`, `+`, `-`, `@`, `\t`, `\r`) + RFC 4180 quoting preserving unrounded numbers, baseline compare, `infeasible`/`timeout`/`error` UI states, keyboard navigation/contrast/WCAG accessibility checks, and live Amplify URL smoke.
- **Merge requirements:** Playwright suite & accessibility checks green with sanitized screenshots/logs; zero secrets in frontend bundle.
- **Next ready assignment:** `WP14` (demo video, writeup, submission; free from new feature coding by Dec 20).

### `WP13` — Deferred post-P0 services
- **Owner:** Unassigned (Deferred)
- **Branch:** None (`—`)
- **Allowed paths:** None in P0.
- **Start readiness:** **DEFERRED / LOCKED** until P0 passes all gates and the team explicitly approves expansion.
- **First interface checkpoint / Final acceptance / Merge / Next:** Separately scoped only if P0 finishes early with explicit approval.

### `WP14` — Demo video, writeup, submission, and signed-out verification
- **Owner:** Pankaj (other engineers support only release-blocking issues on Dec 20)
- **Branch:** `release/submission`
- **Allowed paths:** `submission/` (`DEMO_SCRIPT.md`, `SUBMISSION_CHECKLIST.md`, writeup), approved `README.md` documentation/attribution/results updates.
- **Start readiness:** Outline/checklist prep allowed anytime; final recording & submission wait on frozen P0 release candidate and live AWS evidence (target Dec 19 freeze, Dec 20 production). Unfinished coding work assigned to Pankaj must be redistributed before Dec 20.
- **First interface checkpoint:** Frozen demo scenario input JSON, expected `OptimizationResult`, tested commit SHA, and updated `submission/DEMO_SCRIPT.md`.
- **Final acceptance tests:** Every item in `submission/SUBMISSION_CHECKLIST.md` verified: signed-out public repo + live Amplify URL + YouTube video (`< 3 min`) verified in incognito/signed-out browser, real AWS Lambda/CloudWatch shown, zero secrets in Git history, third-party data/AI attributions complete, portal receipt saved privately.
- **Merge requirements:** Zero unverified claims, zero fabricated metrics, clean Git history, owner sign-off before portal submit.
- **Next ready assignment:** Final hackathon submission & judging support.
