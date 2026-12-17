# WinterVault — WP06-A Handoff: Independent Evaluator

Date: 2026-12-17 | Engineer: Aryan | Branch: `feature/wp06a-evaluator` | Contract Version: `0.1 (FROZEN)`

---

## 1. Scope Implemented

- Implemented `tools/engine/evaluator.py` as the single authoritative, pure, zero-I/O evaluator for WinterVault `0.1`.
- Depends only on `contracts.python` and Python standard library (does **not** import `optimizer.py`, `baselines.py`, `graph.py`, or `networkx`).
- Implemented:
  - `PlanVerificationError` carrying a deterministic `violations: list[str]`.
  - `materialize_and_verify_plan(...)` transforming `RawSolution` into a verified `Plan`.
  - `verify_plan_feasibility(...)` independently verifying serialized `Plan` objects against all physical, fairness, metric, and objective-consistency invariants.
  - `evaluate_plan(...)` evaluating frozen allocations and flows over request scenarios or offline holdout scenario lists (including `300+` scenarios).

---

## 2. Exact Public Interfaces

Import from repo root on `PYTHONPATH`:

```python
from tools.engine.evaluator import (
    PlanVerificationError,
    materialize_and_verify_plan,
    verify_plan_feasibility,
    evaluate_plan,
    eps_lex,
    eps_feas,
)
```

- `PlanVerificationError(violations: list[str], message: str = "Plan verification failed")`
- `materialize_and_verify_plan(req: OptimizationRequest, raw: RawSolution, reachable_ids: set[str] | frozenset[str], check_alpha: bool) -> Plan`
- `verify_plan_feasibility(req: OptimizationRequest, plan: Plan, reachable_ids: set[str] | frozenset[str], check_alpha: bool, expected_objectives: dict[str, float] | None = None) -> list[str]`
- `evaluate_plan(req: OptimizationRequest, strategy: Strategy, allocations: list[Allocation], flows: list[Flow], scenarios: list[Scenario] | None = None) -> Plan`

---

## 3. Mathematical Invariants Implemented

- **Allocations:**
  - Exact 1-to-1 coverage of `req.communities` in ascending `community_id` order; no missing, duplicate, unknown, negative, or non-finite values.
  - Unreachable communities forced to exact `0.0` (rejects raw magnitudes `> eps_feas(1.0)`).
  - Storage cap: `current_stock_kg + quantity_kg <= storage_capacity_kg + eps_feas(max(storage_capacity_kg, current_stock_kg))`.
  - Global dispatch budget: `sum(quantity_kg) <= min(available_stock_kg, dispatch_capacity_kg) + eps_feas(budget)`.
- **Flows:**
  - Nets bidirectional raw flows `net = f_uv - f_vu` and orients `Flow` along the positive direction.
  - Omits flows with `abs(net) <= 1e-7 kg`; enforces strictly `> 1e-7 kg` in serialized `Plan.flows`.
  - Rejects any positive flow on `dispatch_open == False` roads, unknown roads, mismatched endpoints, duplicate `road_id`s, or flows exceeding `dispatch_capacity_kg + eps_feas(dispatch_capacity_kg)`.
  - Sorts serialized `flows` by `(road_id, from_id, to_id)`.
- **Node Flow Conservation:**
  - Warehouse: `(outflow - inflow) == total_allocated` within `eps_feas(max(inflow, outflow, total_allocated))`.
  - Junctions: `inflow == outflow` within `eps_feas(max(inflow, outflow, 0.0))`.
  - Communities: `(inflow - outflow) == allocation` within `eps_feas(max(inflow, outflow, allocation))`.
- **Metrics & Fairness:**
  - $D_{is} = \text{daily\_demand\_kg}_i \cdot T_{is}$, $u_{is} = \max(0, D_{is} - b_i - x_i)$, $\text{coverage}_{is} = \min(1, (b_i + x_i)/D_{is})$ when $D_{is} > 0$ else `None`.
  - `minimum_coverage_ratio` is `None` when no positive demand exists across evaluated scenarios.
  - When `check_alpha=True`, checks both `b_i + x_i >= alpha * D_is - eps_feas(max(D_is, b_i))` and `coverage_ratio >= alpha - 1e-8` for all $(i, s)$ with $D_{is} > 0$.
- **Objective Consistency:**
  - Verifies `weighted_unmet_kg`, `total_allocated_kg`, and `total_distance_kg` against `expected_objectives` within `eps_lex(expected_val)`.
  - Validates `l1_deviation_kg >= -eps_feas(1.0)` when present.
  - Rejects unknown keys in `expected_objectives`.

---

## 4. Numerical Tolerance Handling (ADR 012)

- `eps_lex(Z*) = max(1e-7, min(1e-2, 1e-9 * abs(Z*)))` kg.
- `eps_feas(scale) = max(1e-6, min(1e-3, 1e-9 * max(0.0, scale)))` kg, applied per constraint using each constraint's own physical scale.
- `EPS_RATIO = 1e-8` for coverage ratios and `alpha` checks.
- `EPS_FLOW_OMIT = 1e-7` kg for flow omission.
- Tiny negative solver boundary noise in `[-eps_feas(scale), 0)` is clamped to `0.0` during materialization, and `verify_plan_feasibility` always verifies the **final serialized `Plan`** after all clamping, netting, and omissions.

---

## 5. Files Changed

- `tools/engine/evaluator.py` (new)
- `tests/unit/test_evaluator.py` (new)
- `management/handoffs/WP06-A.md` (new)

---

## 6. Test Coverage & Actual Results

Executed from repository root with `PYTHONPATH="."`:

- `python -m pytest -v tests/unit/test_evaluator.py` -> **18 passed** (`1.04s`):
  - Category A (Materialization): minimal 1-community/1-road fixture, bottleneck fixture, unreachable exact `0.0`, missing/unknown/duplicate/negative/non-finite allocations.
  - Category B (Flow normalization): forward, reverse, bidirectional netting, `1e-7` exact and tiny omission, closed-road/unknown/endpoint/duplicate/negative/non-finite rejection.
  - Category C (Metric correctness): zero-demand `null` coverage, partial/full/excess stock, scenario weights, weighted/worst unmet, all-zero-demand holdout `minimum_coverage_ratio=None`.
  - Category D (Physical verification): warehouse/junction/community flow conservation, road capacity, global dispatch budget, storage cap, unreachable allocation, closed-road shipment.
  - Category E (Fairness & scales): `check_alpha=True` vs `False`, dimensionless `1e-8` and physical boundaries, tiny-scale (`0.01 kg`) and large-scale (`1e7 kg/day`, `90` days) fixtures.
  - Category F (Objective verification): exact match, `eps_lex` inside/outside boundaries, mismatch detection, unknown-key rejection, optional key omission.
  - Category G (Offline holdout): `320` holdout scenarios across `12` communities, deterministic repeatability, zero mutation of `OptimizationRequest`.
  - Category H (Adversarial numerical): tiny negative clamping vs rejection, floating-point cancellation near `1e-7`, `5e8` scale `eps_feas` boundary.
- `python -m pytest -q tests/unit/test_validation.py` -> **87 passed** (`1.58s`).

---

## 7. Known Limitations

- `Plan.outcomes` in `contracts/python/models.py` enforces `max_length=20` for HTTP contract `0.1`. For offline holdout evaluations with `> 20` scenarios, `evaluate_plan` validates all fields and `ScenarioOutcome` items individually and uses `Plan.model_construct(...)` to bypass the 20-scenario HTTP list cap.
- `l1_deviation_kg` in `expected_objectives` is validated as finite and non-negative because the baseline's pre-projection water-filling target vector $t_i$ is not part of `Plan`.

---

## 8. Integration Instructions

- **For `WP05` (`optimizer.py`) & `WP06-B` (`baselines.py`):** Return `RawSolution` objects without computing `Plan` metrics; cross-check `RawSolution` outputs in tests using `materialize_and_verify_plan(req, raw, reachable_ids, check_alpha=...)`.
- **For `WP07` (`backend/`):**
  - Call `materialize_and_verify_plan(req, raw, net.reachable_community_ids, check_alpha=True)` for the optimized plan and `check_alpha=False` for baselines.
  - Catch `PlanVerificationError` and return `OptimizationResult` with `status="error"`, `plan=None`, `baselines=[]`, `maximum_feasible_minimum_coverage=None`, and sanitized violation warnings.

---

## 9. Example Import and Usage

```python
from tools.engine.evaluator import PlanVerificationError, evaluate_plan, materialize_and_verify_plan

try:
    plan = materialize_and_verify_plan(
        req=request,
        raw=raw_solution,
        reachable_ids=net.reachable_community_ids,
        check_alpha=(raw_solution.strategy == "optimized"),
    )
except PlanVerificationError as exc:
    # Map to status="error" on /v1/optimize
    print(exc.violations)

# Offline holdout evaluation (e.g., 300 scenarios)
holdout_plan = evaluate_plan(
    req=request,
    strategy=plan.strategy,
    allocations=plan.allocations,
    flows=plan.flows,
    scenarios=holdout_scenarios,
)
```

---

## 10. Commit Checkpoints (`feature/wp06a-evaluator`)

- Checkpoint 1: `11520d2` — `feat(evaluator): implement plan materialization, metric calculation, and initial tests`
- Checkpoint 2: `ad57b8b` — `test(evaluator): add flow normalization, physical verification, and fairness tests`
- Checkpoint 3: `d83328c` — `test(evaluator): add objective consistency, 320-scenario holdout, and adversarial tests`
- Handoff report commit: recorded in the commit immediately following `d83328c`.
