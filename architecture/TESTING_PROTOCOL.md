# Testing and self-healing SOP
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; package-specific readiness gates active (`PROC-001`: `WP03` authorized; no Architect unit/integration tests executed yet; cloud smoke verification locked pending AWS Link & owner authorization).

## Required deterministic checks

| Case | Expected |
|---|---|
| One village `d=10 kg/day, T=5, b=20, storage=100, stock=100, dispatch=100, open road cap=100, alpha=0` | `x=30, unmet=0`, no surplus shipped (Stage 2 tie-break) |
| Same with `stock=0` | `x=0, unmet=30` |
| Same with sole road closed (`dispatch_open=false`) or `roads=[]` | `x=0` exact, `unmet=30`, zero emitted flows; `alpha=1` -> `status="infeasible", plan=null, baselines=[], max_feasible_alpha=0.4` |
| Same with road `cap=15` | `x=15, unmet=15` |
| Two destinations sharing a bottleneck (`w->J1 cap=40`, `J1->C1 cap=30`, `J1->C2 cap=30`) | Total flow through shared edge `<= 40`; junction balance `0` |
| Alternate open path & parallel edges | Flow only on open edges; parallel edge IDs preserved; capacity shared bidirectionally; Stage 3 chooses shortest cycle-free route |
| Fully stocked (`b_i >= D_is`) | `x_i=0`, no unnecessary delivery |
| Zero requirement for one village (`T_is=0`) | `coverage_ratio=null`, `unmet_kg=0`, excluded from `minimum_coverage_ratio` |
| All-zero-demand scenario set (`T_is=0` for all `(i, s)`) | Reject with HTTP `422 INVALID_INPUT` |
| Zero-objective case (`Z1* = 0`, e.g., `b_i >= D_is` for some and exact sufficient supply for others) | `weighted_unmet_kg = 0`, Stage 2 minimizes shipped `x_i` within `eps_lex(0) = 1e-7 kg`, Stage 3 minimizes distance |
| Tiny-scale (`0.01 kg` demand/stock) & large-scale (`1e8 kg` and max-scale `1.08e10 kg` unmet) | Valid against `0.1` JSON Schema (`<= 1.2e10`); no Stage 2/3/B spurious ULP infeasibility; `eps_lex` and per-constraint `eps_feas` hold under actual HiGHS solver |
| Impossible equity target (`alpha > max_feasible_alpha`) | `200`, `status="infeasible"`, `plan=null`, `baselines=[]`, `maximum_feasible_minimum_coverage` populated if diagnostic solves |
| Unreachable community & closed road invariants | Unreachable community `allocations` must be **exact `0.0`** in serialized output; closed roads (`dispatch_open == false`) have **zero** emitted flows; flows `<= 1e-7 kg` omitted |
| Post-serialization verification failure | Evaluator checks final serialized `Plan` after clamping, netting, and omitted-flow transformations; failure returns explicit solver error (`status="error"`, `plan=null`, `baselines=[]`), never silently relaxing constraints or inflating tolerances |
| Iterative water-filling baselines (`population`, `equal`, `gap`) | Redistributes remaining budget among eligible reachable communities when any community hits its cap; excludes unreachable communities; `gap` never exceeds `min(K_i - b_i, g_i)`; zero-weight/zero-gap yields `t_i = 0` with empty LP skip; L1 projection + min-distance flow; unused stock documented |
| Missing/invalid `warehouse_operational_source` or invalid references, self-loops, duplicate IDs, negative values, `NaN`, weights not summing to `1` within `1e-8`, `stock > storage` | Reject with `422 INVALID_INPUT` (or `400 MALFORMED_JSON` on unparseable JSON/`NaN`), no solve |
| Partial operational edits provenance preservation | Editing warehouse/community/road operational values preserves unchanged `synthetic`/`historical` provenance descriptions rather than relabeling unchanged seed fields as verified real data |
| `POST /v1/simulate` physically infeasible | Reject with `422 INVALID_INPUT`, no silent clipping |
| `POST /v1/simulate` feasible allocations violating `minimum_coverage_target` | `200` with evaluated `Plan` (`strategy="operator"`), showing actual `minimum_coverage_ratio < target` |
| `POST /v1/simulate` bounded solver timeout / internal failure | `503 SOLVER_TIMEOUT` (never auto-retried, distinct from `504 GATEWAY_TIMEOUT`); `500 INTERNAL_ERROR` on unhandled failure |
| Same inputs/solver version | Identical objective/metrics within tolerance (`eps_lex`, `1e-8` dimensionless ratio); identical `input_sha256`; cycle-free `flows` |
| Weather unavailable / `weather_snapshot_id` absent on server | `GET /v1/weather` returns `200` (`stale`/`unavailable`); `POST /v1/optimize` still succeeds; weather & `post_dispatch_closed_road_ids` never infer `isolation_days` |
| Solver shared deadline exceeded (up to 10 LP calls, single `10s` monotonic deadline) | Deadline never restarted per stage; stops before starting next stage if expired; `POST /v1/optimize` returns `200 status="timeout", plan=null, baselines=[], maximum_feasible_minimum_coverage=null` |

## Verification layers
- **Unit tests (`pytest` under `tests/unit/`):** `test_validation.py`, `test_graph.py`, `test_optimizer.py`, `test_baselines.py`, `test_evaluator.py`, `test_weather.py`, `test_seed.py`, `test_api.py`. Include tiny-scale, large-scale, zero-objective, known-answer, water-filling redistribution, post-serialization verification failure, and randomized physical-invariant property tests. Verify ADR 012 numerical policies against actual HiGHS solver behavior during implementation.
- **Contract fixture tests (`contracts/fixtures/`):** Shared `optimal`, `infeasible`, `timeout` (`200` optimize and `503 SOLVER_TIMEOUT` simulate), `simulate`, tiny/large/zero-objective/known-answer, and `422` (including missing `warehouse_operational_source`) fixtures validated in both Python (Pydantic / JSON Schema Draft 2020-12 against `GEMINI.md` `0.1`) and TypeScript.
- **Integration tests (`tests/integration/`):** Lambda handler with mocked Open-Meteo and real local SciPy solver; separate live AWS smoke test against deployed `/health`, `/v1/network`, and `/v1/optimize` using known-answer fixture.
- **Browser tests (Playwright):** Signed-out public demo flow: load map & provenance (including `warehouse_operational_source`), edit scenario, verify in-flight request race safety (editing `requestDraft` while solving marks arriving result stale relative to submitted snapshot; superseded responses discarded), verify stale banner and **disabled CSV export when stale**, verify CSV formula-prefix escaping (`=`, `+`, `-`, `@`, `\t`, `\r`) preserves numeric values and RFC 4180 quoting, compare baselines, trigger infeasible/timeout/error states. Verify no secrets in output, logs, or Git history.
- **Performance targets:** Measure rather than promise; target `<2s` warm solver and `<5s` warm API end-to-end; record cold starts separately.

## Benchmark protocol
Freeze a versioned synthetic or permitted real-data request; record seed, scenarios, solver version, baseline definitions, constraints, and raw output. Compare `population`, `equal`, `gap`, and `operator` (when available) on identical training scenarios and physical resources, and separately evaluate frozen `allocations` directly via `evaluator.py` on held-out generated scenarios (target 300 scenarios offline, bypassing the 20-scenario HTTP request limit; zero reoptimization on holdout). Label all synthetic inputs, document remaining unused stock caused by physical constraints or L1 projection, report absolute metrics, and compute percentage improvement only when baseline `weighted_unmet_kg > 0`. Include weaker outcomes and fairness violations; do not exaggerate improvements by comparing only against intentionally weak baselines. Never reuse unverified `48.8%` claim as a measured project result.

## Self-healing procedure
Record failing test and sanitized reproduction; isolate input, solver, adapter, or UI; update SOP before any logic change (ADR + approval if contract change); minimal fix; rerun failing case and relevant regression tests; log command and actual output in `progress.md`. Two failed repair attempts -> escalate. Never skip tests or relax constraints to get green.
