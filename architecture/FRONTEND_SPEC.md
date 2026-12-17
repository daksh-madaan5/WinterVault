# Frontend specification
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; package-specific readiness gates active (`PROC-001`: mock-based UI packages `WP08`–`WP10` gated by `WP03`/`WP10` interfaces and cross-language schema Link, without requiring live AWS connectivity).

A compact, professional winter logistics command center built with React, TypeScript, Vite, Tailwind, MapLibre GL, and Recharts. Prioritize usable officer workflow over decorative effects. Desktop-first for planning workflows; mobile readable; keyboard navigable with visible focus indicators, WCAG-aligned contrast, `aria-live` status announcements, and non-color status badges (text + icon paired with slate/icy-blue/amber/red/green). Public judge mode requires no login (`ADR 007`).

## Screens and API mapping

| Screen | Data dependencies | Required content and actions |
|---|---|---|
| `Overview` | `GET /v1/network`, `GET /v1/weather`, `GET /v1/scenario/templates` | Case-study header, explicit data-provenance & synthetic-data disclaimer, warehouse stock/capacity defaults (`warehouse_operational_source`), map (warehouse + junctions + communities + roads, offsetting/distinguishing parallel edges) with weather freshness badge (`fresh`/`stale`/`unavailable`); select village/road; edit baseline parameters while preserving source provenance |
| `Scenario builder` | `WorkspaceState`, optional `POST /v1/simulate` | Edit per-scenario community `isolation_days_by_community` (explicitly entered by operator), `weight` (with live sum-to-1.0 check within `1e-8`), road `dispatch_open` vs `post_dispatch_closed_road_ids` separately (clarifying post-dispatch closures are scenario context only and never calculate isolation days), capacities, `minimum_coverage_target`, and optional `baseline_allocations`; preview operator baseline via `/v1/simulate` (handle `422` infeasible and `503 SOLVER_TIMEOUT` without auto-retry) |
| `Optimize` | `POST /v1/optimize` | Submit validated request (`warehouse_operational_source` included); disable duplicate submit while pending; show loading skeleton; handle `200 optimal`, `200 infeasible` (display `maximum_feasible_minimum_coverage` + `warnings`), `200 timeout`, `200 error`, `422` inline field errors (`error.details[].path`), and transient transport retry option (never auto-retry `200 timeout` or `503 SOLVER_TIMEOUT`); preserve `input_sha256` & `run_id` |
| `Compare` | `WorkspaceState.activeResult`, `WorkspaceState.lastSolvedRequest` | Compare baseline (`operator` if provided, `population`, `equal`, `gap`) vs `optimized` on `weighted_unmet_kg`, `worst_unmet_kg`, `minimum_coverage_ratio`, per-community unmet kg for selected scenario, remaining unused stock caused by physical constraints/projection, and baseline fairness violations. Omit percentage reduction when baseline `weighted_unmet_kg == 0`; do not exaggerate improvements |
| `Plan` | `WorkspaceState.activeResult`, `WorkspaceState.lastSolvedRequest` | Delivered `allocations` (kg), route `flows` (kg, direction), remaining unmet demand, unused stock notes, assumptions, source badges (`historical`, `forecast`, `operator`, `synthetic`, `derived`) including `warehouse_operational_source`, `solver_version`, `run_id`, `input_sha256`; client-side CSV export (disabled when stale); zero physical dispatch controls |

## Map and visual provenance rules
- Plot `warehouse`, `junctions`, `communities`, and `roads` using `NetworkSeed` coordinates (`GET /v1/network`). Visually distinguish: (a) pre-dispatch closed roads (`dispatch_open == false`), (b) post-dispatch closed roads for the selected scenario (`post_dispatch_closed_road_ids`), and (c) open roads carrying positive `Flow.quantity_kg`. Offset or visually differentiate parallel roads sharing endpoints.
- **MapLibre resilience:** Use a compliant licensed/attributed basemap OR a self-contained GeoJSON/schematic vector layer fallback if external tiles fail or are offline. Never scrape `tile.openstreetmap.org`. Weather layer/panel explicitly states forecasts are contextual only, not road-closure predictions, and do not calculate isolation days.
- **Provenance preservation on edits (ADR 011):** When an operator edits warehouse (`available_stock_kg`, `dispatch_capacity_kg`), community (`daily_demand_kg`, `current_stock_kg`, `storage_capacity_kg`), or road (`dispatch_capacity_kg`, `dispatch_open`) operational values, update the corresponding `Source` (`warehouse_operational_source`, `Community.operational_source`, `Road.operational_source`) honestly. **Never** relabel unchanged `synthetic` or `historical` values as verified real operational data. Where grouped fields have mixed provenance (e.g., operator-edited stock alongside synthetic demand/storage), explicitly describe the constituent sources in `Source.reference` instead of assigning a misleading label.
- Clear unit labels everywhere: `kg/day`, `kg`, `days`, `km`, `°C`, `cm`. Dense tables horizontally scroll on narrow viewports.

## Shared state ownership (`WP10`), in-flight race safety, and stale-result invariant
- `frontend/src/app/` (`WP10`) owns `WorkspaceState`:
  - `networkSeed: NetworkSeed | null`
  - `requestDraft: OptimizationRequest | null`
  - `weather: WeatherResource | null`
  - `simulatedOperatorPlan: Plan | null`
  - `lastSimulatedRequest: OptimizationRequest | null`
  - `activeOptimizeSeq: number` (monotonic request sequence ID for `POST /v1/optimize`)
  - `inFlightOptimizeSnapshot: OptimizationRequest | null` (immutable deep copy captured at `POST /v1/optimize` submit)
  - `activeSimulateSeq: number` (monotonic request sequence ID for `POST /v1/simulate`)
  - `inFlightSimulateSnapshot: OptimizationRequest | null` (immutable deep copy captured at `POST /v1/simulate` submit)
  - `activeResult: OptimizationResult | null`
  - `lastSolvedRequest: OptimizationRequest | null` (immutable deep copy of the request snapshot submitted at request start that produced `activeResult`)
  - `lastSolvedSha256: string | null`
  - `isResultStale: boolean` (`true` whenever `activeResult != null` and `requestDraft` differs from `lastSolvedRequest`)
  - `pendingAction: "idle" | "loading_seed" | "simulating" | "optimizing"`
  - `errorState: ApiError | null`
- `frontend/src/services/` (`WP10`) owns the typed HTTP client and dev-only mock adapter (`VITE_USE_MOCK_API`, forced `false` in production builds; backed by `contracts/fixtures/`).
- `WP08` (`features/scenarios/`, `features/maps/`) and `WP09` (`features/results/`) consume typed state/callbacks from `WP10` without owning duplicate API clients or solver logic.
- **In-flight request race resolution:**
  1. At `POST /v1/optimize` submission, capture an immutable snapshot `submittedSnapshot = structuredClone(requestDraft)`, increment `activeOptimizeSeq`, store `inFlightOptimizeSnapshot = submittedSnapshot`, and disable duplicate manual `Optimize` clicks while `pendingAction === "optimizing"`.
  2. When a response arrives, check its captured sequence number: if `responseSeq !== activeOptimizeSeq`, **discard the superseded response** immediately. Never attach an older response to a newer request.
  3. When the matching response arrives (`responseSeq === activeOptimizeSeq`), bind `activeResult = result` and `lastSolvedRequest = submittedSnapshot` (never binding `lastSolvedRequest` to a mutated `requestDraft`). Recompute `isResultStale` immediately by comparing current `requestDraft` against `lastSolvedRequest`: if the user edited `requestDraft` while solving, the arriving result is immediately marked `isResultStale = true` relative to the new draft.
  4. Apply the same monotonic sequence + immutable snapshot guard (`activeSimulateSeq`, `inFlightSimulateSnapshot`, `lastSimulatedRequest`) to `POST /v1/simulate` previews.
- **Stale result banner & export lock:** Whenever `isResultStale == true`, `Compare` and `Plan` display a visible caution banner ("Inputs changed since last solve — results are stale; re-run Optimize"), continue reading request context (`minimum_coverage_target`, community names/provenance, scenario labels, `warehouse_operational_source`) from `lastSolvedRequest`, and **disable CSV export in P0**. No baseline comparison or CSV export is enabled when `activeResult == null`, `activeResult.status != "optimal"`, or `isResultStale == true`.

## Client-side CSV export specification (P0)
CSV export is enabled **only** when `activeResult != null`, `activeResult.status == "optimal"`, `lastSolvedRequest != null`, and `isResultStale == false`. Browser exports a deterministic UTF-8 CSV file (`wintervault-plan-<run_id>.csv`) containing:
1. Metadata header block: `run_id`, `input_sha256`, `schema_version` (`0.1`), `solver_version`, `status`, `minimum_coverage_target`, `warehouse_operational_source_kind`, `warehouse_operational_source_ref`, `weighted_unmet_kg`, `worst_unmet_kg`, `minimum_coverage_ratio`, and disclaimer (`Advisory simulation only; synthetic/historical inputs labeled`).
2. `allocations` section (`record_type=allocation`, `community_id`, `community_name`, `quantity_kg`, `operational_source_kind`, `operational_source_ref`).
3. `flows` section (`record_type=flow`, `road_id`, `from_id`, `to_id`, `quantity_kg`).
4. `outcomes` section (`record_type=outcome`, `scenario_id`, `community_id`, `requirement_kg`, `unmet_kg`, `coverage_ratio`).

- **Formula-prefix escaping & RFC 4180 quoting:** Escape any user-controlled text cell (e.g., `community_name`, `community_id`, `scenario_id`, `road_id`, `from_id`, `to_id`, `source.reference`, `run_id`) whose value begins with `=`, `+`, `-`, `@`, `\t`, or `\r` by prefixing with a single quote (`'`) prior to RFC 4180 CSV quoting (wrapping fields containing commas, quotes, or newlines in `"..."` and doubling internal `"`). **Do NOT prefix or alter numeric fields** (`quantity_kg`, `requirement_kg`, `unmet_kg`, `coverage_ratio`, `weighted_unmet_kg`, `worst_unmet_kg`, `minimum_coverage_ratio`, etc.); preserve exact unrounded numeric values returned by the backend with zero client-side recalculation.
