# Optimization engine SOP
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; package-specific readiness gates active (`PROC-001`: Python scientific Link PASS; `WP04`–`WP06` gated by `WP03` and `WP04` interfaces).

## Timing and graph
Single central warehouse $w$. Pre-disruption dispatch happens in one aggregate window (`dispatch_window_days` is descriptive context only; do not multiply `dispatch_capacity_kg` by days). Inputs represent stock available immediately before isolation starts. Each scenario assumes no later replenishment during its specified community isolation period $T_{is} \in [0, \text{planning\_horizon\_days}]$, where `planning_horizon_days` acts as the upper bound on $T_{is}$.

Roads marked `dispatch_open == false` cannot carry flow ($f_{uv,e} = f_{vu,e} = 0$) and must **never** have emitted positive flows. `post_dispatch_closed_road_ids` provides **scenario context only** (map visualization and scenario documentation) and does not block shipments that arrived during dispatch. Operators explicitly enter `isolation_days_by_community`; weather forecasts and post-dispatch road statuses alone never calculate or infer isolation days. Transit junctions and communities may pass flow through without storing it (transshipment flow does not consume `storage_capacity_kg`). Parallel roads with distinct `id`s are preserved as distinct edges ($e \in \mathcal{E}$).

Before LP construction, `graph.py` computes reachability from $w$ over edges with `dispatch_open == true` and `dispatch_capacity_kg > 0`. Any community $i$ unreachable from $w$ (including when `roads` is empty) is fixed to $x_i = 0$ explicitly so solver primal tolerances cannot leak nonzero deliveries into disconnected villages; serialized output for unreachable communities MUST have `quantity_kg == 0.0` exact.

## LP formulation
For community $i \in \mathcal{C}$ and scenario $s \in \mathcal{S}$: daily demand $d_i > 0$, initial stock $b_i \ge 0$, storage $K_i \ge b_i$, isolation days $T_{is} \ge 0$, scenario weight $p_s \in (0, 1]$ with $|\sum_s p_s - 1| \le 10^{-8}$. Scenario requirement $D_{is} = d_i \cdot T_{is}$.
- Decision variables: $x_i \ge 0$ (retained delivered kg), directed flows $f_{uv,e} \ge 0$ and $f_{vu,e} \ge 0$ on each open road $e = (u, v)$ with $C_e > 0$, and shortfall $u_{is} \ge 0$.
- Physical constraints:
  - Flow conservation: net inflow minus outflow at community $i$ equals $x_i$; junction net inflow $= 0$; warehouse net outflow $= \sum_i x_i$.
  - Road capacity: $f_{uv,e} + f_{vu,e} \le C_e$ (bidirectional shared capacity; $0$ if closed).
  - Global dispatch budget: $\sum_i x_i \le B = \min(\text{available\_stock\_kg}, \text{dispatch\_capacity\_kg})$.
  - Community storage cap: $x_i \le K_i - b_i$, and $x_i = 0$ if unreachable from $w$.
  - Shortfall definition: $u_{is} \ge D_{is} - b_i - x_i$, $u_{is} \ge 0$.
- Hard coverage target $\alpha \in [0, 1]$ (`minimum_coverage_target`): $b_i + x_i \ge \alpha \cdot D_{is}$ for every $(i, s)$ with $D_{is} > 0$ (including disconnected communities; if impossible, return `status = "infeasible"`, never relax $\alpha$).

### Lexicographic stages, shared deadline, and tolerances (ADR 005 & ADR 012)
Sort all node, edge, and scenario IDs ascending before building LP matrices. Use `scipy.optimize.linprog(method="highs")` with sparse CSC matrices and a **single shared monotonic deadline** (`budget = 10.0s` total across up to **10 LP calls**: `1` operator LP + `3` optimizer stages + `3 * 2` baseline L1/min-distance stages; `9` when `baseline_allocations` is `null`; or `3` on infeasible optimized runs with operator input):
- **Never** restart the deadline per stage.
- Before starting every LP stage, compute `remaining = deadline - monotonic()`. If `remaining <= 0`, **do not begin another stage**; immediately return timeout (`status = "timeout"` for `POST /v1/optimize`, or `503 SOLVER_TIMEOUT` for `POST /v1/simulate`).
- Pass `options={"time_limit": remaining}` to each HiGHS call; if any required stage hits time/iteration limit, return timeout immediately.

Lexicographic stages:
1. **Stage 1 (Primary):** Minimize $Z_1 = \sum_s p_s \sum_i u_{is}$.
2. **Stage 2 (No surplus shipping):** Constrain $\sum_s p_s \sum_i u_{is} \le Z_1^* + \epsilon_{\text{lex}}(Z_1^*)$; minimize $Z_2 = \sum_i x_i$.
3. **Stage 3 (Cycle-free minimum transport):** Constrain $\sum_s p_s \sum_i u_{is} \le Z_1^* + \epsilon_{\text{lex}}(Z_1^*)$ and $\sum_i x_i \le Z_2^* + \epsilon_{\text{lex}}(Z_2^*)$; minimize $Z_3 = \sum_e \text{distance}_e (f_{uv,e} + f_{vu,e})$.

#### Approved numerical policy (ADR 012 — Amended Option 3)
*Implementation note: these numerical policies require actual HiGHS solver verification during Architect implementation (`WP05`/`WP06`).*
- **Lexicographic tolerance:** $\epsilon_{\text{lex}}(Z^*) = \max(10^{-7},\, \min(10^{-2},\, 10^{-9} \cdot |Z^*|))\text{ kg}$.
  - *Caveat:* The weighted shortage tolerance $\epsilon_{\text{lex}}(Z_1^*)$ limits degradation of the weighted objective $Z_1$; do **not** claim that it guarantees the same unweighted delivery tolerance for every individual community.
- **Physical feasibility tolerance (per-constraint scale):** $\epsilon_{\text{feas}}(\text{scale}) = \max(10^{-6},\, \min(10^{-3},\, 10^{-9} \cdot \text{scale}))\text{ kg}$, where `scale` is defined **per physical constraint**, not globally:
  - Community storage cap ($x_i \le K_i - b_i$): `scale = max(K_i, b_i)`
  - Unreachable community ($x_i = 0$): `scale = 1.0` (and serialized `quantity_kg` MUST be exact `0.0`)
  - Global dispatch budget ($\sum_i x_i \le B$): `scale = B`
  - Road edge capacity ($f_{uv,e} + f_{vu,e} \le C_e$): `scale = C_e` (closed roads `dispatch_open == false` must have zero emitted flows)
  - Node flow conservation at node $v$: `scale = max(inflow_v, outflow_v, abs(net_target_v))`
  - Hard coverage target ($b_i + x_i \ge \alpha \cdot D_{is}$, $D_{is} > 0$): `scale = max(D_{is}, b_i)`
- **Dimensionless ratio tolerance:** `1e-8` (coverage ratios, $\alpha$ comparisons, and scenario-weight sum verification).
- **Flow omission threshold:** $\epsilon_{\text{flow}} = 10^{-7}\text{ kg}$. Net each edge $e$: $f^{\text{net}}_e = f_{uv,e} - f_{vu,e}$. Emit `Flow` only when $|f^{\text{net}}_e| > 10^{-7}\text{ kg}$, setting `from_id -> to_id` along actual positive flow direction; never emit flows for closed roads (`dispatch_open == false`).
- **Clamping & post-serialization verification:** Force unreachable community allocations to exact `0.0`, omit flows $\le 10^{-7}\text{ kg}$, and clamp tiny negative solver boundary noise (`-eps_feas(scale) <= val < 0` to `0.0`, and `1 < alpha <= 1 + 1e-8` to `1.0`). Then run `evaluator.py` on the **final serialized `Plan`** after all clamping, netting, and omitted-flow transformations to verify physical feasibility, hard $\alpha$ (when `check_alpha=True`), and objective consistency. If the final serialized plan fails independent feasibility or objective verification, return an explicit solver error (`status = "error"`, `plan = null`, `baselines = []`, `maximum_feasible_minimum_coverage = null`). **Never** silently relax constraints or inflate tolerances.

## Infeasible fairness diagnostic
If Stage 1 is primal infeasible and remaining deadline `> 0`, run a bounded diagnostic LP maximizing $\alpha \in [0, 1]$ under physical constraints only, with $b_i + x_i \ge \alpha \cdot D_{is}$ for all $(i, s)$ with $D_{is} > 0$. Return `maximum_feasible_minimum_coverage` (clamped from `[1, 1 + 1e-8]` to `1.0`) if solved; otherwise `null` with an explanatory warning. Never automatically rerun optimization with a relaxed target. Note: $x = 0, \alpha = 0$ is always physically feasible for valid inputs; invalid input is rejected at validation (`422`), not treated as solver infeasibility.

## Baselines (ADR 013 — Option 2 deterministic iterative water-filling)
All baselines respect identical physical constraints ($B$, $K_i - b_i$, open edges, reachability, flow conservation) and scenarios, use deterministic minimum-distance flow tie-breaking ($\min \sum_e \text{distance}_e (f_{uv,e} + f_{vu,e})$) so `flows` are cycle-free, and are **not** required to satisfy the optimized plan's hard equity target (`minimum_coverage_target`).
- **`operator` (`baseline_allocations != null` or `POST /v1/simulate`):** Fix $x_i = \text{allocation}_i$ ($x_i = 0$ for unreachable communities) and solve minimum-distance feasible flow LP. If infeasible under physical limits (or $x_i$ missing/duplicate), fail with validation error (`422 INVALID_INPUT`), never clip or adjust. If bounded solver timeout occurs on `POST /v1/simulate`, return HTTP `503 SOLVER_TIMEOUT`.
- **`population` / `equal` / `gap` (`forecast-gap`):**
  - Exclude unreachable communities from delivery targets ($t_i = 0$).
  - Define per-community ceiling $\text{ceil}_i$ and strategy weight $w_i$ for reachable communities (in sorted `community_id` order):
    - `population`: $w_i = \text{pop}_i$, $\text{ceil}_i = \min\bigl(K_i - b_i,\; \max_s \max(0, D_{is} - b_i)\bigr)$.
    - `equal`: $w_i = 1.0$, $\text{ceil}_i = \min\bigl(K_i - b_i,\; \max_s \max(0, D_{is} - b_i)\bigr)$.
    - `gap` (`forecast-gap`): let weighted requirement $\bar{D}_i = \sum_s p_s D_{is}$ and positive weighted requirement gap $g_i = \max(0, \bar{D}_i - b_i)$; set $w_i = g_i$ and $\text{ceil}_i = \min\bigl(K_i - b_i,\; g_i\bigr)$ (never allocates beyond positive weighted requirement gap or useful storage capacity).
  - **Zero-weight and zero-gap behavior:** Initialize $t_i = 0.0$ for all $i$, remaining budget $R = B = \min(S_{\text{avail}}, C_{\text{disp}})$, and eligible set $E = \{i \text{ reachable} : \text{ceil}_i > 0 \land w_i > 0\}$ (sorted ascending by `community_id`). If $R \le 0$ or $E$ is empty (e.g., all reachable communities have $g_i = 0$ in `gap`, or no reachable community has remaining storage/need), terminate immediately with $t_i = 0$ for all $i$ and return zero allocations and empty flows without calling LP.
  - **Deterministic iterative water-filling (bounded $\le |\mathcal{C}|$ rounds):** While $R > 0$ and $E \ne \emptyset$:
    1. Compute $W = \sum_{i \in E} w_i$. If $W \le 0$, break.
    2. Compute tentative share $\delta_i = R \cdot \frac{w_i}{W}$ and headroom $h_i = \text{ceil}_i - t_i$ for $i \in E$.
    3. Identify newly capped communities $F = \{i \in E : \delta_i \ge h_i\}$.
    4. If $F \ne \emptyset$: for each $i \in F$, set $t_i = \text{ceil}_i$; subtract $\sum_{i \in F} h_i$ from $R$ (`R = max(0.0, R - sum_capped)`); remove $F$ from $E$ and continue to next round.
    5. Else ($F = \emptyset$): for each $i \in E$, set $t_i = t_i + \delta_i$, set $R = 0.0$, and terminate.
  - **L1 projection & minimum-distance tie-break:** If $\sum_i t_i > 0$, project $t$ into the physically feasible flow network via two-stage L1 LP (split deviation variables $d_i^+, d_i^- \ge 0$, $x_i - t_i = d_i^+ - d_i^-$, with $0 \le x_i \le \text{ceil}_i$):
    - Stage A: minimize $\sum_i (d_i^+ + d_i^-)$ subject to physical constraints and $0 \le x_i \le \text{ceil}_i$.
    - Stage B: constrain $\sum_i (d_i^+ + d_i^-) \le Z_A^* + \epsilon_{\text{lex}}(Z_A^*)$ and minimize $\sum_e \text{distance}_e (f_{uv,e} + f_{vu,e})$ using sorted community/edge IDs.
  - **Unused stock & honest comparison:** Document any remaining unused stock $B - \sum_i x_i > 0$ caused by road bottlenecks, closed roads, unreachable communities, per-community caps, or L1 projection behavior (via `warnings` / comparison UI). Never exaggerate improvements by comparing only against intentionally weak allocation strategies.

## Independent evaluator (`evaluator.py`) & `RawSolution` boundary
`optimizer.py` and `baselines.py` produce `RawSolution` objects (raw primal allocations, raw edge flows, solver status, and objective values) and do **not** compute `Plan` metrics. `evaluator.py` is the single authoritative implementation that transforms `RawSolution` into a serialized `Plan` and verifies the final serialized output:
1. Force unreachable allocations to exact `0.0`, net bidirectional edge flows, omit flows $\le 10^{-7}\text{ kg}$ (and omit any closed-road flow), and clamp minor boundary noise within tolerance.
2. Compute all `Plan` metrics in one place: $u_{is} = \max(0, D_{is} - b_i - x_i)$, `coverage_ratio = min(1.0, (b_i + x_i) / D_is)` when $D_{is} > 0$ else `null`, `total_unmet_kg`, `weighted_unmet_kg`, `worst_unmet_kg`, `minimum_coverage_ratio`.
3. Verify the **final serialized `Plan`** after all clamping, netting, and omitted-flow transformations:
   - Unique community IDs and exact `0.0` for unreachable communities.
   - Unique `road_id`, valid endpoints, strictly $> 10^{-7}\text{ kg}$ flows, and zero emitted flows on `dispatch_open == false` roads.
   - Per-constraint physical feasibility within $\epsilon_{\text{feas}}(\text{scale})$ (storage cap, global dispatch budget, edge capacity, node flow balance).
   - For `strategy == "optimized"`, hard coverage target $b_i + x_i \ge \alpha \cdot D_{is} - \epsilon_{\text{feas}}(\max(D_{is}, b_i))$ (and dimensionless `coverage_ratio >= alpha - 1e-8`) for all $(i, s)$ with $D_{is} > 0$.
   - Objective consistency between `Plan` metrics and `RawSolution.objective_values` within $\epsilon_{\text{lex}}(Z^*)$.
4. Offline holdout evaluation (`TESTING_PROTOCOL.md`) calls `evaluate_plan(req_holdout, strategy, frozen_allocations, flows, scenarios=holdout_scenarios)` directly in Python on up to 300+ scenarios with frozen allocations (bypassing the 20-scenario HTTP request cap; never reoptimizing).

## Frozen module interfaces and data structures (`tools/engine/`)

### Frozen shared engine types (`WP03` / `WP04`)
- **`RawSolution` (defined in `WP03` `contracts/` or `tools/engine/types.py`):**
  - `strategy: Literal["optimized", "operator", "population", "equal", "gap"]`
  - `allocations_by_id: dict[str, float]` (all community IDs -> raw primal $x_i$)
  - `raw_edge_flows: dict[str, tuple[str, str, float, float]]` (`road_id -> (u_id, v_id, f_uv, f_vu)`)
  - `solver_status: Literal["optimal", "infeasible", "timeout", "error"]`
  - `objective_values: dict[str, float]` (e.g., `weighted_unmet_kg`, `total_allocated_kg`, `total_distance_kg`, `l1_deviation_kg`)
  - `warnings: list[str]`
  - `runtime_ms: float`
- **`RawSolveOutcome`:** `status: Literal["optimal", "infeasible", "timeout", "error"]`, `raw_solution: RawSolution | None`, `max_feasible_alpha: float | None`, `warnings: list[str]`
- **`DispatchNetwork` (`WP04` `tools/engine/graph.py`):**
  - `request: OptimizationRequest`
  - `warehouse_id: str`
  - `community_ids: tuple[str, ...]` (sorted ascending)
  - `junction_ids: tuple[str, ...]` (sorted ascending)
  - `node_ids: tuple[str, ...]` (all sorted node IDs)
  - `edge_ids: tuple[str, ...]` (all road IDs sorted ascending)
  - `open_edge_ids: tuple[str, ...]` (roads with `dispatch_open == True` and `dispatch_capacity_kg > 0`, sorted ascending)
  - `scenario_ids: tuple[str, ...]` (request scenario order)
  - `graph: nx.MultiGraph` (undirected multigraph preserving parallel edges keyed by `road_id`)
  - `reachable_community_ids: frozenset[str]`
  - `unreachable_community_ids: frozenset[str]`
  - `requirement_matrix: np.ndarray` (shape `(C, S)`, float64, $D_{is} = d_i \cdot T_{is}$)
  - `dispatch_budget_kg: float` ($B = \min(\text{available\_stock\_kg}, \text{dispatch\_capacity\_kg})$)
- **`PhysicalLPSystem` (`WP04` `tools/engine/graph.py`):**
  - `network: DispatchNetwork`
  - `n_communities: int`
  - `n_open_edges: int`
  - `n_base_vars: int`
  - `x_index: dict[str, int]` (`community_id -> var index`)
  - `flow_fwd_index: dict[str, int]` (`road_id -> u->v var index`)
  - `flow_rev_index: dict[str, int]` (`road_id -> v->u var index`)
  - `flow_endpoints: dict[str, tuple[str, str]]` (`road_id -> (u_id, v_id)`)
  - `edge_distances: np.ndarray` (shape `(n_open_edges,)`, float64)
  - `A_eq_flow: scipy.sparse.csc_matrix`
  - `b_eq_flow: np.ndarray`
  - `A_ub_phys: scipy.sparse.csc_matrix`
  - `b_ub_phys: np.ndarray`
  - `base_bounds: list[tuple[float, float | None]]`

### Module functions (`tools/engine/`)
- **`tools/engine/graph.py` (`WP04`):**
  - `build_dispatch_graph(req: OptimizationRequest) -> DispatchNetwork`
  - `build_physical_flow_system(net: DispatchNetwork) -> PhysicalLPSystem`
  - Errors: raises `GraphError` on corrupt internal state. Tests: `tests/unit/test_graph.py`.
- **`tools/engine/optimizer.py` (`WP05`):**
  - `solve_optimal_plan(net: DispatchNetwork, system: PhysicalLPSystem, deadline: float) -> RawSolveOutcome`
  - `solve_max_feasible_coverage(net: DispatchNetwork, system: PhysicalLPSystem, deadline: float) -> float | None`
  - Dependencies: `WP03` (`contracts`, `validation`), `WP04` (`graph.py`), `SciPy`/`NumPy`. Pure, zero I/O (does NOT import `evaluator.py`). Tests: `tests/unit/test_optimizer.py`.
- **`tools/engine/baselines.py` (`WP06`):**
  - `validate_and_solve_operator_raw(net: DispatchNetwork, system: PhysicalLPSystem, allocations: list[Allocation], deadline: float) -> RawSolution` (raises `OperatorInfeasibleError(details)` if physically infeasible, `SolverTimeoutError` if deadline exceeded). When `OptimizationRequest.baseline_allocations` is non-null, `backend/` calls this BEFORE `solve_optimal_plan` so physically infeasible `baseline_allocations` always yields `422 INVALID_INPUT`.
  - `generate_baseline_raws(net: DispatchNetwork, system: PhysicalLPSystem, operator_allocations: list[Allocation] | None, deadline: float, pre_solved_operator_raw: RawSolution | None = None) -> list[RawSolution]`.
  - Dependencies: `WP03`, `WP04` (`graph.py`), `SciPy`/`NumPy`. Pure, zero I/O (does NOT compute `Plan` metrics). Tests: `tests/unit/test_baselines.py`.
- **`tools/engine/evaluator.py` (`WP06`):**
  - `materialize_and_verify_plan(req: OptimizationRequest, raw: RawSolution, reachable_ids: set[str] | frozenset[str], check_alpha: bool) -> Plan` (raises `PlanVerificationError(violations)` if the final serialized `Plan` fails independent feasibility or objective consistency checks; `backend/` maps this to `status="error"` on `/v1/optimize` or `500 INTERNAL_ERROR` if unhandled).
  - `verify_plan_feasibility(req: OptimizationRequest, plan: Plan, reachable_ids: set[str] | frozenset[str], check_alpha: bool, expected_objectives: dict[str, float] | None = None) -> list[str]`
  - `evaluate_plan(req: OptimizationRequest, strategy: Strategy, allocations: list[Allocation], flows: list[Flow], scenarios: list[Scenario] | None = None) -> Plan`
  - Dependencies: `WP03` only (does NOT import `optimizer.py`, `baselines.py`, or `build_physical_flow_system`). Pure, zero I/O. Tests: `tests/unit/test_evaluator.py`.
