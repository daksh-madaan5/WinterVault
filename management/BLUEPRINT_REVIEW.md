# WinterVault — Independent Blueprint Review
Date: 2026-12-17 | Reviewer Role: Independent Principal Engineer & Adversarial Architecture Reviewer
Phase: Blueprint (`B`) | Implementation Gate: **LOCKED** (no code, scripts, credentials, or approvals altered)

---

## 1. Executive Verdict

**Final recommended Blueprint status: `CONDITIONALLY READY`**
*(Coherent proposal, pending explicitly listed decisions and human approval in `task_plan.md` and `management/DECISIONS.md` before freezing `GEMINI.md` and unlocking Phase L.)*

The repository documentation is architecturally sound, deterministic, honest about provenance and unverified assumptions, and free of core runtime AI dependencies. All implementation gates remain locked (`task_plan.md`, `GEMINI.md`, `AGENTS.md`, `progress.md`). However, independent adversarial review uncovered **4 new/remaining technical gaps** (including an IEEE-754 `float64` ULP rounding hazard in `ADR 012` at max schema scale, a `422` vs `200 infeasible` orchestration conflict on `baseline_allocations`, missing `lastSolvedRequest` state in `WorkspaceState` for stale-input UI/CSV safety, and minor schema/clamping/ownership details), all of which have now either been mechanically corrected or escalated in `management/DECISIONS.md` (`ADR 012` amended).

---

## 2. Independent Findings

### A. Verified Strengths (Confirmed Independently)
1. **Strict A.N.T. & deterministic boundaries:** `CLAUDE.md`, `SYSTEM_ARCHITECTURE.md`, and `OPTIMIZATION_ENGINE.md` enforce pure, AWS-free `tools/engine/` modules with zero LLM dependency in P0 (`ADR 008`).
2. **Honest provenance & unverified external status:** `findings.md`, `DATA_PIPELINE.md`, `AWS_INFRASTRUCTURE.md`, and `task_plan.md` explicitly mark AWS access/region/concurrency, Docker `linux/amd64`, Open-Meteo units/responses, Census 2011 extraction, OSM coverage, and the prior `48.8%` claim as **unverified** pending Link (`Phase L`).
3. **MVP scope achievability (Dec 17–20 IST):** With ~3 days remaining before the Dec 20 midnight IST cutoff, P0 is achievable **if** scope stays strictly locked (1 warehouse, 1 commodity, <=12 communities, synchronous API, bundled `datasets/`, optional S3/P1 deferred, self-contained GeoJSON/schematic MapLibre fallback).
4. **No unnecessary P0 dependencies:** DynamoDB, EventBridge, SQS, Claude/Bedrock, and `/v1/plans/*` are cleanly isolated to P1 (`404 NOT_FOUND` or disabled in P0).

### B. New Issues Discovered During Independent Review
1. **Float64 ULP collapse in `ADR 012` Option 1 at max scale (P1 Mathematical/Numerical):**
   - `ADR 012` Option 1 recommended a constant lexicographic tolerance $\epsilon_{\text{lex}} = 10^{-7}\text{ kg}$.
   - However, under `GEMINI.md` bounds ($12 \times 10^7\text{ kg/day} \times 90\text{ days} = 1.08 \times 10^{10}\text{ kg}$), IEEE-754 `float64` unit in the last place is $\text{ulp}(1.08 \times 10^{10}) = 2^{-19} \approx 1.91 \times 10^{-6}\text{ kg} > 10^{-7}\text{ kg}$ (and even at $10^9\text{ kg}$, $\text{ulp}(10^9) \approx 1.19 \times 10^{-7}\text{ kg} > 10^{-7}\text{ kg}$).
   - Thus `Z1* + 1e-7` evaluates to `Z1*` unchanged in `float64` at $10^9$–$10^{10}\text{ kg}$ scale, risking spurious Stage 2/3/B infeasibilities.
   - **Action taken:** Amended `ADR 012` in `management/DECISIONS.md` (still `Proposed / PENDING APPROVAL`) to add Option 3: $\epsilon_{\text{lex}}(Z^*) = \max(10^{-7},\, \min(10^{-2},\, 10^{-9} \cdot Z^*))\text{ kg}$ (at most 10 grams on $10^{10}\text{ kg}$, safely $> 5000\times$ float64 ULP, and $10^{-7}\text{ kg}$ when $Z^* \le 100\text{ kg}$).
2. **`POST /v1/optimize` orchestration precedence (`422` vs `200 infeasible`) (P0/P1 Integration):**
   - `API_CONTRACT.md` and `DATA_CONTRACTS.md` require `422 INVALID_INPUT` whenever `baseline_allocations` is physically infeasible.
   - Yet `SYSTEM_ARCHITECTURE.md` ordered `optimizer.py` *before* `baselines.py`, which would return `200 status="infeasible"` (with `baselines=[]`) before checking `baseline_allocations` when `minimum_coverage_target` is also infeasible.
   - **Action taken:** Corrected `SYSTEM_ARCHITECTURE.md` and `OPTIMIZATION_ENGINE.md` so `backend/` calls `validate_and_solve_operator_plan` before `solve_optimal_plan` whenever `baseline_allocations is not None`, and passes any pre-solved `operator_plan` to `generate_baselines`.
3. **Stale-result metadata mismatch in `WorkspaceState` (`FRONTEND_SPEC.md`) (P1 Frontend/Correctness):**
   - `OptimizationResult` does not echo `minimum_coverage_target`, `community.name`, `community.operational_source`, or `scenario.label`, which `Compare`, `Plan`, and CSV export require.
   - Without storing the solved request snapshot, editing `requestDraft` after solving (`isResultStale == true`) would mix new edited labels/targets with old `activeResult` metrics.
   - **Action taken:** Added `lastSolvedRequest: OptimizationRequest | null` to `WorkspaceState` in `FRONTEND_SPEC.md` and directed `Compare`/`Plan` to read request context from `lastSolvedRequest`.
4. **Minor solver/schema/interface clarifications (P1/P2):**
   - **Schema boundary clamping (`OPTIMIZATION_ENGINE.md`):** Tiny HiGHS primal boundary noise (e.g., `-1e-12` on $x_i$ or `1 + 1e-12` on diagnostic $\alpha^*$) can fail `GEMINI.md` `minimum: 0` / `maximum: 1` validation unless clamped after `verify_plan_feasibility`. Corrected in `OPTIMIZATION_ENGINE.md`.
   - **`WP04` interface freeze (`OPTIMIZATION_ENGINE.md`):** `DispatchNetwork` and `PhysicalLPSystem` field definitions are not spelled out in prose, so `WP04` must freeze those dataclasses as its first interface commit before `WP05`/`WP06` implement against them. Clarified in `OPTIMIZATION_ENGINE.md`.
   - **Minor `DOCUMENTATION_AUDIT.md` count correction:** `DOCUMENTATION_AUDIT.md` stated "up to 7 LP calls" (`F13`, Section 9); worst-case `POST /v1/optimize` with `baseline_allocations != null` actually runs up to **10 LPs** (`1` operator + `3` optimizer stages + `3 * 2` baseline L1/min-distance stages; `9` without `baseline_allocations`). All 10 still share the single `10s` monotonic deadline and run in milliseconds for $\le 412$ variables.
   - **Minor UI/ID notes:** `WeatherResource.id` must match `Id` (`^[A-Za-z0-9_-]{1,64}$`, no `:` from ISO timestamps); `SimulateRequest` wrapper needs `additionalProperties: false`; parallel roads between the same `(from_id, to_id)` share identical node coordinates and need visual offset/list differentiation in MapLibre; `WP02` Python modules (`weather.py`, `seed.py`) bind to `WP03` `contracts/` types, and `WP10` owns Tailwind/CSS configs.

---

## 3. Previous Audit Corrections Verified

Independently checked all fixes claimed in `management/DOCUMENTATION_AUDIT.md`:
- **Verified `GEMINI.md` JSON Schema (via Node `v26.15.0`):** Valid Draft 2020-12 JSON, `12` `$defs`, `35` `$ref` pointers (`0` unresolved), `additionalProperties: false` on all objects, all properties listed in `required`. Bounds on `ScenarioOutcome.total_unmet_kg`, `Plan.weighted_unmet_kg`, and `Plan.worst_unmet_kg` are `1.2e10 >= 1.08e10` (verified).
- **Verified `DATA_CONTRACTS.md`:** Arithmetic bounds note, parallel-edge `MultiGraph` rule, `dispatch_window_days` & transshipment semantics, `422` rejection of all-zero-demand sets, `OptimizationResult` status invariants table, `input_sha256` canonical JSON rules, `NetworkSeed` & `WeatherResource` shapes, `weather_snapshot_id` non-blocking rule, and `validation.py` interface are all present and consistent.
- **Verified `OPTIMIZATION_ENGINE.md`:** Reachability zeroing ($x_i = 0$), shared `10s` monotonic deadline, cycle-free min-distance tie-break on Operator/Baseline LPs, deterministic `population`/`equal`/`gap` formulas and 2-stage L1 projection, evaluator `check_alpha`, offline holdout evaluation signature, and `graph.py`/`optimizer.py`/`baselines.py`/`evaluator.py` interfaces are all present.
- **Verified `API_CONTRACT.md`, `AWS_INFRASTRUCTURE.md`, `DATA_PIPELINE.md`, `FRONTEND_SPEC.md`, `TESTING_PROTOCOL.md`, `WORK_PACKAGES.md`, `SUBMISSION_CHECKLIST.md`:** Error codes (`400`–`504`), `/health` root path, `/v1/plans/*` P0 `404` status, `128 KiB` body limit, `linux/amd64` container build hazard, `get-account-settings` concurrency check, MapLibre fallback, `isResultStale`, CSV export format, `WP03` dependency fix, and private-note scrubbing checklist item are all present.

---

## 4. Remaining P0 Blockers

No unlogged P0 technical/documentation defects remain. **Human gate blockers before coding/Link:**
1. Explicit human confirmation of the 5 Discovery items in `task_plan.md`.
2. Explicit human resolution of pending ADRs `001`–`013` in `management/DECISIONS.md` (especially `ADR 011` on `OptimizationRequest.warehouse_operational_source` before `GEMINI.md` can be bumped from `0.1-draft`).
3. Explicit human sign-off on `GEMINI.md` payload version, Blueprint/SOPs, and Phase L (`Link`) unlock in `task_plan.md`.

---

## 5. Remaining P1 Risks

1. **Windows-to-Lambda `linux/amd64` container build & AWS account setup (`WP01`, `WP11`):** Local environment currently has Node `v26.15.0`, no Python installed locally, and no `.git` repository (`findings.md`). Docker Desktop / `linux/amd64` build, SAM CLI, AWS region/credits, and `aws lambda get-account-settings` concurrency quota are unverified and represent the #1 schedule risk for the Dec 20 deadline.
2. **Data extraction & OSM/Census join (`WP02`):** Kargil Census PCA 2011 village join and OSM Zanskar geometry extraction are untested. Mitigation already documented: fall back to explicitly labeled `synthetic` / `derived` edges and operational defaults where real records are unverified.
3. **`ADR 011` / `ADR 012` / `ADR 013` policy choices:** Pending decisions affect `OptimizationRequest` schema (`ADR 011`), high-scale Stage 2/3 numerical robustness (`ADR 012`), and baseline strength (`ADR 013`).
4. **Parallel-road map rendering & `WP04` interface freeze:** Parallel edges between identical node pairs will visually overlap in a straight-line vector layer unless offset/styled; `WP04` must merge `DispatchNetwork`/`PhysicalLPSystem` dataclass definitions before `WP05`/`WP06` implement against them.
5. **Pre-public Git scrubbing (`WORK_PACKAGES.md` line 21):** Private team preference notes must be removed *before* initial public commit/push so they do not persist in Git history (`SUBMISSION_CHECKLIST.md`).

---

## 6. Mathematical Correctness Assessment

Verified analytically across constraints, objectives, and known-answer cases (`OPTIMIZATION_ENGINE.md`, `TESTING_PROTOCOL.md`):
- **Pre- vs post-dispatch separation:** `dispatch_open` gates dispatch flows; `post_dispatch_closed_road_ids` is contextual scenario metadata only.
- **Physical conservation & bounds:** Transshipment through junctions and communities does not consume `storage_capacity_kg`; $0 \le x_i \le K_i - b_i$, $\sum x_i \le \min(S_{\text{avail}}, C_{\text{disp}})$, $f_{uv,e} + f_{vu,e} \le C_e$ (shared bidirectional capacity), and unreachable communities forced to $x_i = 0$ prior to LP construction.
- **Known-answer traces verified:**
  - Single village (`d=10, T=5, b=20, K=100, stock=100, disp=100, cap=100, alpha=0`): $D=50 \implies x=30$, `unmet=0` (Stage 2 prevents surplus shipping).
  - Zero stock (`stock=0`): $x=0$, `unmet=30`.
  - Closed/no road (`roads=[]` or `dispatch_open=false`, $\alpha=1$): $x=0$, `status="infeasible"`, diagnostic LP yields $\alpha^* = 20/50 = 0.4$.
  - Road bottleneck (`cap=15`): $x=15$, `unmet=15`.
  - Shared junction bottleneck (`w->J1 cap=40`, `J1->C1 cap=30`, `J1->C2 cap=30`): $x_1 + x_2 \le 40$, junction flow balance $= 0$.
  - Multi-scenario equity trade-off ($D_{1,1}=100, p_1=0.9$; $D_{2,2}=100, p_2=0.1$; $B=100$): $\alpha=0 \implies x=(100, 0), Z_1^*=10$; $\alpha=0.5 \implies x=(50, 50), Z_1^*=50$; $\alpha=0.6 \implies \text{infeasible}, \alpha_{\max}=0.5$.
  - Full-storage transshipment ($w \to C_1 \to C_2$, $b_1 = K_1$): $x_1 = 0$ while $f_{w,C_1} = f_{C_1,C_2} = 50$ delivers $x_2 = 50$.
- **Stage 3 & baseline cycles:** Minimizing $\sum_e L_e (f_{uv,e} + f_{vu,e})$ with $L_e > 0$ eliminates both bidirectional edge cancellation and cycles across connected and disconnected components.
- **Evaluator independence:** `evaluator.py` has zero LP/graph builder dependencies (`WP03` only) and checks all physical, reference, uniqueness, and $\alpha$ invariants independently.

---

## 7. Contract Consistency Assessment

- **JSON Schema (`GEMINI.md`):** Independently validated with Node `v26.15.0` (valid JSON, `12` `$defs`, `35` `$ref`s, strict `additionalProperties: false`).
- **API & Frontend completeness:** Every required field across all 5 `FRONTEND_SPEC.md` screens (`Overview`, `Scenario builder`, `Optimize`, `Compare`, `Plan`) and P0 CSV export traces to documented responses (`GET /v1/network`, `GET /v1/weather`, `GET /v1/scenario/templates`, `POST /v1/optimize`, `POST /v1/simulate`) plus `WorkspaceState.lastSolvedRequest`, **except** warehouse operational provenance on edited requests, which is cleanly captured in pending `ADR 011`.
- **Canonical hashing & error paths:** `input_sha256` serialization, `400`/`413`/`422`/`504` vs `200` (`optimal`/`infeasible`/`timeout`) semantics, and strict `SimulateRequest` shape are aligned across `DATA_CONTRACTS.md`, `API_CONTRACT.md`, and `TESTING_PROTOCOL.md`.

---

## 8. Integration Readiness Assessment

- **Parallel workstreams:** `WP01`–`WP03` start after Blueprint; `WP04`, `WP07`, `WP10` start after Link + `WP03`; `WP05`, `WP06` start after `WP04` freezes `DispatchNetwork`/`PhysicalLPSystem`; `WP08`, `WP09` start after `WP10` exports `WorkspaceState` + mock client.
- **Independent module testability:** `evaluator.py` depends only on `WP03`; `optimizer.py` does not import `evaluator.py`; `backend/` (`WP07`) orchestrates validation, operator check, optimization, baselines, and independent evaluation without duplicating math.
- **Exclusive file ownership:** All modules, test files, frontend feature folders, and shared configs (`WP10` + integrator) have non-overlapping write scopes in `management/WORK_PACKAGES.md`.

---

## 9. AWS Feasibility and Unverified Assumptions

- **Feasible architecture:** API Gateway HTTP API v2 (`29s`) > Lambda `linux/amd64` container (`25s`, `2048 MB`) > shared monotonic solver deadline (`10s`) > `GET /v1/weather` bounded retries (`5s * 3 + backoff < 25s`), with bundled `datasets/` fallback if S3 is unconfigured/misses.
- **Unverified until Phase L (`Link`):** AWS account identity/credentials, deployment region, credit/free-tier eligibility, `aws lambda get-account-settings` concurrency quota, Docker Desktop/`linux/amd64` + SAM CLI availability, ECR push/Lambda cold-start latency for SciPy/NumPy/NetworkX, Open-Meteo outbound HTTPS + exact units, and Census/OSM data extraction.

---

## 10. Decisions Requiring Human Approval

Consolidated in `task_plan.md` and `management/DECISIONS.md`:
1. Confirm the 5 Discovery answers in `task_plan.md` (including public read-only seeded judge mode per `ADR 007` and P0 AWS scope/budget per `ADR 006`).
2. Approve core Blueprint ADRs `001`–`010`.
3. Decide `ADR 011`: Add `warehouse_operational_source` (`Source`) to `OptimizationRequest` in `GEMINI.md` (Recommended) vs client/seed-only provenance.
4. Decide `ADR 012`: Approve ULP-safe $\epsilon_{\text{lex}}(Z^*) = \max(10^{-7},\, \min(10^{-2},\, 10^{-9} \cdot Z^*))\text{ kg}$ (Recommended) vs constant $10^{-7}\text{ kg}$ / relative alternative, and $\epsilon_{\text{feas}} = 10^{-6} \cdot \max(1.0, \text{scale})$.
5. Decide `ADR 013`: Single-pass baseline target cap (Recommended) vs iterative water-filling redistribution.
6. Freeze `GEMINI.md` schema version (`0.1-draft` -> `0.1`), approve Blueprint/SOPs, confirm AWS account/region/budget alerts (`$5/$10`), and grant explicit permission to unlock Phase L (`Link`).

---

## 11. Corrections Made During This Review

- `management/DECISIONS.md`: Amended `ADR 012` (kept `Proposed / PENDING APPROVAL`) with float64 ULP analysis and recommended Option 3 ($\epsilon_{\text{lex}}(Z^*) = \max(10^{-7}, \min(10^{-2}, 10^{-9} \cdot Z^*))$).
- `architecture/SYSTEM_ARCHITECTURE.md`: Fixed `POST /v1/optimize` orchestration order so `baseline_allocations` physical feasibility runs before `solve_optimal_plan`, and `backend/` invokes `evaluator.verify_plan_feasibility` independently.
- `architecture/OPTIMIZATION_ENGINE.md`: Added boundary residual clamping (`-eps_feas <= val < 0 -> 0.0`, `1 < alpha <= 1 + eps_feas -> 1.0`), `pre_solved_operator_plan` parameter on `generate_baselines`, `WP04` dataclass interface freeze requirement, and explicit `optimizer.py` non-import of `evaluator.py`.
- `architecture/DATA_CONTRACTS.md`: Clarified pre-dispatch `current_stock_kg` wording and `WeatherResource.id` `Id`-regex compatibility (no colons).
- `architecture/API_CONTRACT.md`: Specified `additionalProperties: false` and required keys on `SimulateRequest`.
- `architecture/FRONTEND_SPEC.md`: Added `lastSolvedRequest` to `WorkspaceState` for stale-result metadata consistency across `Compare`, `Plan`, and CSV export.
- `management/WORK_PACKAGES.md`: Clarified `WP02` dependency on `WP03` `contracts/` types for `weather.py`/`seed.py`, and assigned Tailwind/CSS configs to `WP10`.

---

## 12. Verification Actually Performed

1. Read all 22 Markdown files in the repository in full via `read_file`.
2. Validated `GEMINI.md` JSON Schema block via `node` (`v26.15.0`): verified valid JSON, `$id: urn:wintervault:contract:0.1-draft`, `12` `$defs`, `35` `$ref` pointers (`0` unresolved), strict `additionalProperties: false`, and complete `required` lists.
3. Verified all analytical LP/baseline/diagnostic known-answer cases, max-scale schema bounds (`1.08e10 <= 1.2e10`), and IEEE-754 float64 ULP behavior by mathematical derivation.
4. **Not executed (prohibited during Blueprint verification):** No Python/SciPy execution, no Docker/SAM build, no AWS CLI calls, no Open-Meteo network calls, no gate unlocked.


---

## Resolution Note (2026-12-17 — Blueprint 0.1 Freeze)
*Historical independent review findings above are preserved unchanged.*
- All human decisions listed in Section 10 were resolved on 2026-12-17: Discovery answers approved under reduced P0 scope, ADRs `001`–`010` accepted, `ADR 011` Option 1 accepted, `ADR 012` Amended Option 3 accepted, and `ADR 013` Option 2 accepted.
- `GEMINI.md` frozen at version `0.1`, all 9 targeted corrections applied across the SOPs, and Phase L (`Link`) authorized while full Architect implementation remains locked pending Link checks. See `management/BLUEPRINT_FINALIZATION.md`.
