# WinterVault — WP06-B Handoff: Baseline Generation Engine

Date: 2026-12-17 | Engineer: Aryan | Branch: `feature/wp06b-baselines` | Contract Version: `0.1 (FROZEN)`

---

## 1. Public Interfaces

Import from repository root on `PYTHONPATH`:

```python
from tools.engine.baselines import (
    OperatorInfeasibleError,
    SolverTimeoutError,
    validate_and_solve_operator_raw,
    generate_baseline_raws,
    iterative_water_filling,
)
```

- `OperatorInfeasibleError(details: list[str] | str)`: raised when operator-supplied allocations fail structural/physical validation or are unroutable under `PhysicalLPSystem`. Exposes `self.details: list[str]`.
- `SolverTimeoutError`: raised when the shared monotonic `deadline` expires before or during any LP call.
- `validate_and_solve_operator_raw(net: DispatchNetwork, system: PhysicalLPSystem, allocations: list[Allocation], deadline: float) -> RawSolution`
- `generate_baseline_raws(net: DispatchNetwork, system: PhysicalLPSystem, operator_allocations: list[Allocation] | None, deadline: float, pre_solved_operator_raw: RawSolution | None = None) -> list[RawSolution]`: validates `pre_solved_operator_raw` (strategy, solver status, community IDs, allocations, and `raw_edge_flows` road IDs, endpoints, finiteness, and non-negativity) before reuse.

`baselines.py` is pure, zero-I/O, does **not** import `evaluator.py`, and does **not** construct `Plan` objects or compute scenario `Plan` metrics.

---

## 2. ADR 013 Iterative Water-Filling Algorithm

Implemented in `iterative_water_filling(...)`:
1. Initializes `t_i = 0.0` for all communities in ascending `community_id` order and sets remaining budget `R = max(0.0, net.dispatch_budget_kg)`.
2. Filters eligible set `E` to reachable communities with `ceil_i > 0.0` and `w_i > 0.0`, preserving sorted `community_id` order.
3. If `R <= 0` or `E` is empty, returns all-zero targets immediately without invoking HiGHS.
4. Iterates for at most `len(community_ids)` rounds:
   - Computes `W = sum(w_i for i in E)` and tentative shares `delta_i = R * (w_i / W)`.
   - Caps communities where `delta_i >= ceil_i - t_i`, subtracts their headroom from `R`, and removes them from `E`.
   - When no community is capped, adds `delta_i` to each `t_i` in `E`, sets `R = 0.0`, and terminates.

---

## 3. Strategy Weight & Ceiling Definitions

For unreachable communities: `w_i = 0.0`, `ceil_i = 0.0`. For reachable communities with `headroom_i = max(0.0, K_i - b_i)`:
- **`population`**: `w_i = float(comm.population)`, `ceil_i = min(headroom_i, max_s max(0.0, D_{is} - b_i))`.
- **`equal`**: `w_i = 1.0`, `ceil_i = min(headroom_i, max_s max(0.0, D_{is} - b_i))`.
- **`gap`**: `D_bar_i = sum_s p_s * D_{is}`, `g_i = max(0.0, D_bar_i - b_i)`, `w_i = g_i`, `ceil_i = min(headroom_i, g_i)`. If no positive gap exists, no fallback weight is invented and unused stock is preserved with a warning.

---

## 4. Operator Feasibility LP & Physical Routing

- **Operator (`validate_and_solve_operator_raw`)**:
  - Validates exact 1-to-1 coverage of `net.community_ids`, finite non-negative quantities, `0.0` for unreachable communities, per-community storage headroom, and global dispatch budget.
  - Fixes `x_i = (qty_i, qty_i)` on `PhysicalLPSystem` and solves a minimum-distance LP (`min sum_e distance_e * (f_uv,e + f_vu,e)`) via `scipy.optimize.linprog(method="highs")`.
  - Preserves exact supplied `allocations_by_id`.
- **System Baselines (`_solve_l1_projection_and_flows`)**:
  - When `sum(t_i) <= 0.0`, skips LP and returns `0.0` allocations, empty `raw_edge_flows`, and an unused-stock warning when `dispatch_budget_kg > 0`.
  - Otherwise runs a two-stage LP with split deviation variables `d_i^+, d_i^- >= 0` (`x_i - d_i^+ + d_i^- = t_i`, `0 <= x_i <= ceil_i`):
    - **Stage A:** Minimize `Z_A = sum_i (d_i^+ + d_i^-)`.
    - **Stage B:** Constrain `sum_i (d_i^+ + d_i^-) <= Z_A* + eps_lex(Z_A*)` and minimize transport distance `sum_e distance_e * (f_uv,e + f_vu,e)`.
  - Documents remaining unused dispatch budget in `RawSolution.warnings`.

---

## 5. Deadline & Error Handling

- Single caller-supplied `time.monotonic()` `deadline` shared across all LP calls; never restarted per baseline or stage.
- Checks `remaining = deadline - monotonic()` before every LP call (`<= 0` raises `SolverTimeoutError`), and passes `options={"time_limit": remaining}` to HiGHS.
- HiGHS `status == 1` maps to `SolverTimeoutError`; `status == 2` in operator LP maps to `OperatorInfeasibleError`; `status in (3, 4)` or non-finite/malformed primal vectors raise `RuntimeError` (never misclassified as infeasibility).

---

## 6. Tests & Actual Results

Executed from repository root with `PYTHONPATH="."` (`Python 3.13.5`, `pytest 8.4.2`, `scipy 1.17.0`, `numpy 2.4.1`):

- `python -m pytest -c NUL -p no:cacheprovider -v tests/unit/test_baselines.py` -> **15 passed** in `9.08s` (including P1 hardening for `pre_solved_operator_raw.raw_edge_flows` and HiGHS Stage A/B timeout tests).
- Combined engine unit regression (`test_validation.py`, `test_graph.py`, `test_optimizer.py`, `test_baselines.py`, `test_evaluator.py`) -> **164 passed** in `11.31s`.

---

## 7. Known Limitations

- Environment note: global Python is `3.13.5` with `pytest 8.4.2` while `pyproject.toml` sets `minversion = "9.0"`, so pytest was invoked with `-c NUL -p no:cacheprovider`.
- In Stage B of L1 projection, HiGHS may use up to `eps_lex(Z_A*)` (`1e-7 kg` when `Z_A* = 0`) to save transport distance; `evaluator.py` verifies objective consistency within `eps_lex`.

---

## 8. Integration Usage (`WP07`)

```python
from time import monotonic
from tools.engine.baselines import (
    OperatorInfeasibleError,
    SolverTimeoutError,
    generate_baseline_raws,
    validate_and_solve_operator_raw,
)
from tools.engine.evaluator import materialize_and_verify_plan

deadline = monotonic() + 10.0
op_raw = None
if req.baseline_allocations is not None:
    op_raw = validate_and_solve_operator_raw(net, system, req.baseline_allocations, deadline)

# After solve_optimal_plan succeeds:
baseline_raws = generate_baseline_raws(
    net=net,
    system=system,
    operator_allocations=req.baseline_allocations,
    deadline=deadline,
    pre_solved_operator_raw=op_raw,
)
baseline_plans = [
    materialize_and_verify_plan(req, raw, net.reachable_community_ids, check_alpha=False)
    for raw in baseline_raws
]
```
