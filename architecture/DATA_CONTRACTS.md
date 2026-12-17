# Data contracts — semantic dictionary
Status: FROZEN 0.1 | Canonical structural JSON Schema: `../GEMINI.md` (`0.1`)

| Entity | Meaning / invariants |
|---|---|
| Community | Stable ID, actual or labeled synthetic coordinates, historical population, explicit daily grain demand kg/day (`> 0`), current local stock and storage capacity kg. Demand is not silently derived from population. |
| Warehouse | Single source node; request carries available dispatch stock (`available_stock_kg`), aggregate transport capacity (`dispatch_capacity_kg`), and required operational provenance (`warehouse_operational_source` of type `Source`, ADR 011). Map/seed metadata (`name`, `latitude`, `longitude`, `geography_source`) lives in `NetworkSeed` (`GET /v1/network`), not `OptimizationRequest`. |
| Junction | Transit node only; no stock, no demand, no storage. Map/seed metadata lives in `NetworkSeed`. |
| Road | Undirected edge with unique ID, distinct endpoints (`from_id != to_id`), distance (`> 0` km), aggregate bidirectional capacity kg during dispatch window, dispatch-open flag and provenance. Parallel edges between the same node pair are permitted when each has a unique `id`. |
| Scenario | Operator-selected positive weight (`0 < weight <= 1`), explicit integer isolation days (`0..planning_horizon_days`) for every community, and `post_dispatch_closed_road_ids` for scenario/map context. Days already encode the total no-resupply demand window; weather and `post_dispatch_closed_road_ids` alone never calculate or infer `isolation_days_by_community`. |
| Source | `kind` (`historical`, `forecast`, `operator`, `synthetic`, `derived`), `reference`, `as_of` (strict ISO 8601 UTC string ending in `Z` or `+00:00`, or `null` only when unknown). Preserve source information on operational edits: never relabel unchanged `synthetic` or `historical` values as verified real operational data. Where grouped fields (`warehouse_operational_source`, `Community.operational_source`, `Road.operational_source`) have mixed provenance, explicitly preserve or describe the constituent sources in `reference` instead of assigning a misleading provenance label. |
| Allocation / Flow | Continuous kg delivered to community (`0.0` exact for unreachable communities); `Flow` represents positive net flow (`quantity_kg > 1e-7`) on `road_id` oriented in actual transport direction (`from_id -> to_id`). Road capacity is shared across both nominal directions (`f_uv,e + f_vu,e <= dispatch_capacity_kg`). Closed roads (`dispatch_open == false`) never have emitted flows. |
| Plan / Result | Feasible allocations and cycle-free positive flows verified after all clamping/netting/omission transformations, per-scenario per-community requirement/unmet/coverage, weighted and worst shortage, minimum coverage, run metadata and warnings. |

## Numeric bounds consistency
- Per-community scenario requirement $D_{is} = \text{daily\_demand\_kg} \times \text{isolation\_days} \le 10^7 \times 90 = 9 \times 10^8\text{ kg}$ fits within `CommunityOutcome.requirement_kg` and `unmet_kg` (`max = 1e9`).
- Across up to 12 communities, `ScenarioOutcome.total_unmet_kg`, `Plan.weighted_unmet_kg`, and `Plan.worst_unmet_kg` can reach $12 \times 9 \times 10^8 = 1.08 \times 10^{10}\text{ kg}$, so `GEMINI.md` sets their `maximum` to `12000000000.0` (`1.2e10`).

## Semantic checks beyond JSON Schema
- **Identifiers & references:** IDs unique across nodes; `warehouse_id`, `junction_ids`, and `communities[].id` strictly disjoint. `roads[].id`, `scenarios[].id`, and `baseline_allocations[].community_id` unique within their collections. Every road `from_id` and `to_id` exists in `{warehouse_id} U junction_ids U {c.id}` and `from_id != to_id`. No unknown keys; reject `NaN`/`Infinity`.
- **Scenarios & timing:** Every scenario's `isolation_days_by_community` keys match the exact set of `communities[].id`; all days `<= planning_horizon_days`. Scenario `weights` sum to `1.0` within the dimensionless ratio tolerance `1e-8` (reject `422` rather than normalizing silently). Every `post_dispatch_closed_road_ids` entry exists in `roads[].id` (overlap with `dispatch_open == false` roads is permitted); `post_dispatch_closed_road_ids` provides scenario context only and never blocks pre-dispatch flows or calculates isolation days.
- **Zero-demand rules:** `daily_demand_kg` is always `> 0`, while per-community `isolation_days` may be `0` (`requirement_kg = 0`, `unmet_kg = 0`, `coverage_ratio = null`, excluded from `minimum_coverage_ratio`). An entire request where `requirement_kg == 0` for *every* `(community, scenario)` pair has no meaningful optimization demand and is rejected (`422 INVALID_INPUT`). `Plan.minimum_coverage_ratio` remains nullable in schema for offline holdout compatibility.
- **Physical limits & transshipment:** `current_stock_kg <= storage_capacity_kg` for every community. Parallel roads with distinct `id`s are preserved via `nx.MultiGraph` / edge-indexed LP variables. `dispatch_window_days` is pre-isolation context: do NOT multiply `dispatch_capacity_kg` by `dispatch_window_days` and do NOT require `dispatch_window_days <= planning_horizon_days`. `current_stock_kg` represents pre-dispatch community stock (`current_stock_kg + allocation` is effective stock at the start of isolation); no consumption is modeled during dispatch and no replenishment occurs during isolation. Flow passing *through* a community to another node does not consume the transit community's `storage_capacity_kg`; only its retained allocation `x_i` does.
- **Baselines (`baseline_allocations`):** `null` instructs the solver to generate and evaluate the 3 deterministic system baselines (`population`, `equal`, `gap`). Non-null must cover each community ID in `communities` exactly once and be physically feasible (verified via operator flow LP); invalid operator plans fail with HTTP `422` (never silently clipped). When non-null and valid, `OptimizationResult.baselines` includes all 4 baselines (`operator`, `population`, `equal`, `gap`) on `status == "optimal"`.
- **Weather snapshot ID:** `weather_snapshot_id` is contextual metadata hashed into `input_sha256` and never enters solver equations. A missing or expired server-side weather snapshot for that ID must NOT block or fail `/v1/optimize` (emit an informational warning only if snapshot lookup is checked and absent).

## Status-dependent `OptimizationResult` invariants
| `status` | `plan` | `baselines` | `maximum_feasible_minimum_coverage` | Notes |
|---|---|---|---|---|
| `optimal` | Non-null `Plan` (`strategy == "optimized"`) | 3 plans (`population`, `equal`, `gap`) if `baseline_allocations` is `null`; 4 plans (adding `operator`) if non-null; distinct `strategy` values | `null` | `plan` & all `baselines` verified by independent evaluator |
| `infeasible` | `null` | `[]` | Number in `[0, 1]` from diagnostic LP, or `null` with warning if diagnostic fails/times out | Hard `minimum_coverage_target` impossible under physical limits |
| `timeout` | `null` | `[]` | `null` | Shared solver deadline exceeded; `warnings` names stage |
| `error` | `null` | `[]` | `null` | Bounded internal solver or post-serialization verification failure (`500 INTERNAL_ERROR` for unhandled HTTP exceptions) |

- Deterministic ordering in `Plan`: `allocations` and `ScenarioOutcome.communities` sorted ascending by `community_id`; `flows` sorted ascending by `(road_id, from_id, to_id)` (omitting flows `<= 1e-7 kg` and closed-road flows); `outcomes` ordered to match request `scenarios` order; `baselines` ordered `["operator", "population", "equal", "gap"]` (omitting `"operator"` when `baseline_allocations` is `null`).
- Internal typed solver boundary (`RawSolution`): `optimizer.py` and `baselines.py` emit typed `RawSolution` outputs (`strategy`, `allocations_by_id`, `raw_edge_flows`, `solver_status`, `objective_values`, `warnings`, `runtime_ms`), and `evaluator.py` is the single authoritative component that materializes `Plan` metrics and verifies the final serialized `Plan` after clamping, netting, and omitted-flow transformations.

## Canonical `input_sha256` serialization
Compute SHA-256 over the validated, schema-normalized request dictionary (number-typed fields as IEEE-754 `float`, integer-typed fields as `int`, array orders preserved, `null` as JSON `null`) serialized as UTF-8 compact JSON:
`json.dumps(normalized_request, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")` -> lowercase 64-char hex digest. Compute before optimization.

## HTTP resource shapes (outside `GEMINI.md` solver payload)
### `NetworkSeed` (`GET /v1/network`)
- `warehouse`: `{ "id": Id, "name": string, "latitude": number, "longitude": number, "geography_source": Source }`
- `junctions`: `Array<{ "id": Id, "name": string, "latitude": number, "longitude": number, "geography_source": Source }>`
- `communities`: `Community[]` (from `GEMINI.md`)
- `roads`: `Road[]` (from `GEMINI.md`)
- `defaults`: `{ "available_stock_kg": number, "dispatch_capacity_kg": number, "dispatch_window_days": integer, "planning_horizon_days": integer, "minimum_coverage_target": number, "warehouse_operational_source": Source }` (seeds `OptimizationRequest.warehouse_operational_source`)

### `WeatherResource` (`GET /v1/weather`)
- `id`: `Id | null` (`null` when `status == "unavailable"`; when non-null, must satisfy `Id` pattern `^[A-Za-z0-9_-]{1,64}$`, e.g., `openmeteo-20261217T1200Z` without colons)
- `provider`: `"open-meteo"`
- `retrieved_at`: ISO 8601 UTC string or `null`
- `valid_from`: ISO 8601 UTC string or `null`
- `valid_to`: ISO 8601 UTC string or `null`
- `status`: `"fresh" | "stale" | "unavailable"` (stale threshold: > 6 hours old)
- `locations`: `Array<{ "location_id": Id, "name": string, "latitude": number, "longitude": number, "hourly": Array<{ "timestamp_utc": string, "temperature_c": number | null, "snowfall_cm": number | null }> }>` (empty `[]` when `unavailable`)
- `source_reference`: `string`
- `advisory_note`: `string` (explicitly states forecast is contextual only and not a road-closure prediction)

## Frozen module interface: Semantic validation (`WP03`)
- **Module:** `tools/engine/validation.py`
- **Functions:**
  - `validate_request(raw: dict) -> ValidationResult[OptimizationRequest]`
  - `validate_operator_allocations(req: OptimizationRequest, allocations: list[dict]) -> list[Allocation]`
  - `compute_input_sha256(req: OptimizationRequest) -> str`
- **Errors:** Raises `ValidationError(details: list[ErrorDetail(path, reason)])` mapped by `backend/` to HTTP `422 INVALID_INPUT`; never returns partial objects or silently mutates weights/allocations.
- **Side effects & dependencies:** Pure, zero network/disk I/O; depends only on Pydantic/`contracts/` schema generated from `GEMINI.md`.
- **Tests:** `tests/unit/test_validation.py` covering every JSON Schema `0.1` rule (including required `warehouse_operational_source`), all cross-record semantic checks, NaN rejection, and stable `input_sha256` golden vectors; shared valid/invalid/edge fixture verification under `contracts/fixtures/`.
