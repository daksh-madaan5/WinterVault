"""Independent plan materialization, metric calculation, and physical verification.

Pure, deterministic evaluator for WinterVault 0.1 (WP06-A).
Depends only on `contracts.python` and Python standard library.
Performs zero network, filesystem, or cloud I/O.
"""

from __future__ import annotations

import math
from collections import deque
from typing import Iterable

from contracts.python import (
    Allocation,
    CommunityOutcome,
    Flow,
    OptimizationRequest,
    Plan,
    Scenario,
    ScenarioOutcome,
)
from contracts.python.engine_types import RawSolution, Strategy


EPS_RATIO = 1e-8
EPS_FLOW_OMIT = 1e-7
KNOWN_OBJECTIVE_KEYS = frozenset(
    {
        "weighted_unmet_kg",
        "total_allocated_kg",
        "total_distance_kg",
        "l1_deviation_kg",
    }
)


class PlanVerificationError(Exception):
    """Raised when a materialized or evaluated Plan fails independent verification."""

    def __init__(
        self,
        violations: list[str],
        message: str = "Plan verification failed",
    ) -> None:
        self.violations = list(violations)
        self.message = message
        preview = "; ".join(self.violations[:5])
        suffix = f": {preview}" if preview else ""
        super().__init__(f"{message} ({len(self.violations)} violation(s)){suffix}")


def eps_lex(z_star: float) -> float:
    """ADR 012 lexicographic objective tolerance in kg."""
    return max(1e-7, min(1e-2, 1e-9 * abs(z_star)))


def eps_feas(scale: float) -> float:
    """ADR 012 per-constraint physical feasibility tolerance in kg."""
    return max(1e-6, min(1e-3, 1e-9 * max(0.0, scale)))


def _is_finite_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def _compute_reachable_community_ids(req: OptimizationRequest) -> frozenset[str]:
    """Compute community IDs reachable from warehouse_id over open positive-capacity roads."""
    community_ids = {c.id for c in req.communities}
    adjacency: dict[str, list[str]] = {}
    for road in req.roads:
        if road.dispatch_open and road.dispatch_capacity_kg > 0.0:
            adjacency.setdefault(road.from_id, []).append(road.to_id)
            adjacency.setdefault(road.to_id, []).append(road.from_id)

    visited: set[str] = {req.warehouse_id}
    queue: deque[str] = deque([req.warehouse_id])
    while queue:
        node = queue.popleft()
        for neighbor in adjacency.get(node, ()):
            if neighbor not in visited:
                visited.add(neighbor)
                queue.append(neighbor)

    return frozenset(cid for cid in visited if cid in community_ids)


def _compute_outcomes_and_metrics(
    req: OptimizationRequest,
    alloc_by_id: dict[str, float],
    scenarios: Iterable[Scenario],
) -> tuple[list[ScenarioOutcome], float, float, float | None]:
    """Independently compute scenario outcomes and aggregate Plan metrics."""
    sorted_communities = sorted(req.communities, key=lambda c: c.id)
    scenario_list = list(scenarios)
    missing_isolation_errors: list[str] = []
    for scenario in scenario_list:
        for comm in sorted_communities:
            if comm.id not in scenario.isolation_days_by_community:
                missing_isolation_errors.append(
                    f"Scenario {scenario.id!r} missing isolation_days_by_community entry for community {comm.id!r}"
                )
    if missing_isolation_errors:
        raise PlanVerificationError(missing_isolation_errors)

    outcomes: list[ScenarioOutcome] = []
    weighted_unmet_kg = 0.0
    worst_unmet_kg = 0.0
    min_coverage_ratio: float | None = None

    for scenario in scenario_list:
        community_outcomes: list[CommunityOutcome] = []
        total_unmet_kg = 0.0
        for comm in sorted_communities:
            isolation_days = scenario.isolation_days_by_community[comm.id]
            requirement_kg = float(comm.daily_demand_kg) * float(isolation_days)
            effective_stock = float(comm.current_stock_kg) + float(alloc_by_id[comm.id])
            unmet_kg = max(0.0, requirement_kg - effective_stock)
            if requirement_kg == 0.0:
                coverage_ratio: float | None = None
            else:
                coverage_ratio = min(1.0, effective_stock / requirement_kg)
                if min_coverage_ratio is None or coverage_ratio < min_coverage_ratio:
                    min_coverage_ratio = coverage_ratio

            total_unmet_kg += unmet_kg
            community_outcomes.append(
                CommunityOutcome(
                    community_id=comm.id,
                    requirement_kg=requirement_kg,
                    unmet_kg=unmet_kg,
                    coverage_ratio=coverage_ratio,
                )
            )

        weighted_unmet_kg += float(scenario.weight) * total_unmet_kg
        if total_unmet_kg > worst_unmet_kg:
            worst_unmet_kg = total_unmet_kg

        outcomes.append(
            ScenarioOutcome(
                scenario_id=scenario.id,
                total_unmet_kg=total_unmet_kg,
                communities=community_outcomes,
            )
        )

    return outcomes, weighted_unmet_kg, worst_unmet_kg, min_coverage_ratio


def _construct_plan(
    strategy: Strategy,
    allocations: list[Allocation],
    flows: list[Flow],
    weighted_unmet_kg: float,
    worst_unmet_kg: float,
    minimum_coverage_ratio: float | None,
    outcomes: list[ScenarioOutcome],
) -> Plan:
    """Build a Plan, using model_construct only when offline holdout outcomes exceed 20."""
    if len(outcomes) <= 20:
        return Plan(
            strategy=strategy,
            allocations=allocations,
            flows=flows,
            weighted_unmet_kg=weighted_unmet_kg,
            worst_unmet_kg=worst_unmet_kg,
            minimum_coverage_ratio=minimum_coverage_ratio,
            outcomes=outcomes,
        )

    # Validate all non-outcomes fields via a 1-outcome Plan, then attach full outcomes.
    Plan(
        strategy=strategy,
        allocations=allocations,
        flows=flows,
        weighted_unmet_kg=weighted_unmet_kg,
        worst_unmet_kg=worst_unmet_kg,
        minimum_coverage_ratio=minimum_coverage_ratio,
        outcomes=outcomes[:1],
    )
    return Plan.model_construct(
        strategy=strategy,
        allocations=allocations,
        flows=flows,
        weighted_unmet_kg=weighted_unmet_kg,
        worst_unmet_kg=worst_unmet_kg,
        minimum_coverage_ratio=minimum_coverage_ratio,
        outcomes=outcomes,
    )


def materialize_and_verify_plan(
    req: OptimizationRequest,
    raw: RawSolution,
    reachable_ids: set[str] | frozenset[str],
    check_alpha: bool,
) -> Plan:
    """Materialize a final Plan from RawSolution and verify all physical/metric invariants."""
    violations: list[str] = []

    if raw.solver_status != "optimal":
        raise PlanVerificationError(
            [f"Cannot materialize plan with non-optimal solver_status={raw.solver_status!r}"]
        )

    comm_by_id = {c.id: c for c in req.communities}
    expected_cids = set(comm_by_id.keys())
    provided_cids = set(raw.allocations_by_id.keys())

    for missing_cid in sorted(expected_cids - provided_cids):
        violations.append(f"Missing allocation for community {missing_cid!r}")
    for unknown_cid in sorted(provided_cids - expected_cids):
        violations.append(f"Unknown community {unknown_cid!r} in allocations_by_id")

    allocations: list[Allocation] = []
    alloc_by_id: dict[str, float] = {}

    for cid in sorted(expected_cids):
        if cid not in raw.allocations_by_id:
            continue
        raw_val = raw.allocations_by_id[cid]
        if not _is_finite_number(raw_val):
            violations.append(f"Non-finite allocation for community {cid!r}: {raw_val!r}")
            continue
        val = float(raw_val)
        if cid not in reachable_ids:
            if abs(val) > eps_feas(1.0):
                violations.append(
                    f"Unreachable community {cid!r} has non-zero allocation {val}"
                )
                continue
            cleaned = 0.0
        else:
            comm = comm_by_id[cid]
            headroom = max(0.0, float(comm.storage_capacity_kg) - float(comm.current_stock_kg))
            tol_storage = eps_feas(max(float(comm.storage_capacity_kg), float(comm.current_stock_kg)))
            if val < -tol_storage:
                violations.append(
                    f"Negative allocation for community {cid!r}: {val} (< -{tol_storage})"
                )
                continue
            if val > headroom + tol_storage:
                violations.append(
                    f"Allocation for community {cid!r} ({val}) exceeds storage headroom ({headroom}) beyond tolerance ({tol_storage})"
                )
                continue
            if val < 0.0:
                cleaned = 0.0
            elif val > headroom:
                cleaned = headroom
            else:
                cleaned = val

        alloc_by_id[cid] = cleaned
        allocations.append(Allocation(community_id=cid, quantity_kg=cleaned))

    road_by_id = {r.id: r for r in req.roads}
    flows: list[Flow] = []
    for rid in sorted(raw.raw_edge_flows.keys()):
        if rid not in road_by_id:
            violations.append(f"Unknown road_id {rid!r} in raw_edge_flows")
            continue
        entry = raw.raw_edge_flows[rid]
        if not isinstance(entry, tuple) or len(entry) != 4:
            violations.append(f"Invalid raw_edge_flows entry for road {rid!r}")
            continue
        u_id, v_id, raw_f_uv, raw_f_vu = entry
        road = road_by_id[rid]
        if {u_id, v_id} != {road.from_id, road.to_id} or u_id == v_id:
            violations.append(
                f"Endpoints ({u_id!r}, {v_id!r}) do not match road {rid!r} ({road.from_id!r}, {road.to_id!r})"
            )
            continue
        if not _is_finite_number(raw_f_uv) or not _is_finite_number(raw_f_vu):
            violations.append(
                f"Non-finite raw flow on road {rid!r}: ({raw_f_uv!r}, {raw_f_vu!r})"
            )
            continue
        f_uv = float(raw_f_uv)
        f_vu = float(raw_f_vu)
        tol_road = eps_feas(float(road.dispatch_capacity_kg))
        if f_uv < -tol_road or f_vu < -tol_road:
            violations.append(
                f"Materially negative raw flow on road {rid!r}: ({f_uv}, {f_vu})"
            )
            continue
        f_uv = 0.0 if f_uv < 0.0 else f_uv
        f_vu = 0.0 if f_vu < 0.0 else f_vu
        net = f_uv - f_vu

        if not road.dispatch_open:
            if f_uv > EPS_FLOW_OMIT or f_vu > EPS_FLOW_OMIT or abs(net) > EPS_FLOW_OMIT:
                violations.append(f"Closed road {rid!r} has positive raw flow ({f_uv}, {f_vu})")
            continue

        if abs(net) <= EPS_FLOW_OMIT:
            continue
        if net > EPS_FLOW_OMIT:
            flows.append(Flow(road_id=rid, from_id=u_id, to_id=v_id, quantity_kg=net))
        else:
            flows.append(Flow(road_id=rid, from_id=v_id, to_id=u_id, quantity_kg=-net))

    flows.sort(key=lambda f: (f.road_id, f.from_id, f.to_id))

    if violations:
        raise PlanVerificationError(violations)

    outcomes, weighted_unmet_kg, worst_unmet_kg, min_cov = _compute_outcomes_and_metrics(
        req, alloc_by_id, req.scenarios
    )
    plan = _construct_plan(
        strategy=raw.strategy,
        allocations=allocations,
        flows=flows,
        weighted_unmet_kg=weighted_unmet_kg,
        worst_unmet_kg=worst_unmet_kg,
        minimum_coverage_ratio=min_cov,
        outcomes=outcomes,
    )

    verify_violations = verify_plan_feasibility(
        req=req,
        plan=plan,
        reachable_ids=reachable_ids,
        check_alpha=check_alpha,
        expected_objectives=raw.objective_values,
    )
    if verify_violations:
        raise PlanVerificationError(verify_violations)

    return plan


def _verify_physical_constraints(
    req: OptimizationRequest,
    allocations: list[Allocation],
    flows: list[Flow],
    reachable_ids: set[str] | frozenset[str],
) -> tuple[list[str], dict[str, float], dict[str, object]]:
    """Run physical feasibility checks (1-16) and return (violations, alloc_by_id, road_by_id)."""
    violations: list[str] = []
    comm_by_id = {c.id: c for c in req.communities}
    expected_cids = set(comm_by_id.keys())

    # 1-3. Allocation coverage, uniqueness, and non-negativity
    alloc_by_id: dict[str, float] = {}
    for alloc in allocations:
        if alloc.community_id in alloc_by_id:
            violations.append(f"Duplicate allocation for community {alloc.community_id!r}")
            continue
        if alloc.community_id not in expected_cids:
            violations.append(f"Unknown community {alloc.community_id!r} in plan allocations")
            continue
        if not _is_finite_number(alloc.quantity_kg) or alloc.quantity_kg < 0.0:
            violations.append(
                f"Invalid allocation quantity for {alloc.community_id!r}: {alloc.quantity_kg!r}"
            )
            continue
        alloc_by_id[alloc.community_id] = float(alloc.quantity_kg)

    for missing_cid in sorted(expected_cids - set(alloc_by_id.keys())):
        violations.append(f"Missing allocation for community {missing_cid!r}")

    # 4-5. Unreachable exact zero & storage capacity
    for cid in sorted(alloc_by_id.keys()):
        qty = alloc_by_id[cid]
        if cid not in reachable_ids and qty != 0.0:
            violations.append(
                f"Unreachable community {cid!r} must have exact 0.0 allocation, got {qty}"
            )
        comm = comm_by_id[cid]
        tol_storage = eps_feas(max(float(comm.storage_capacity_kg), float(comm.current_stock_kg)))
        if float(comm.current_stock_kg) + qty > float(comm.storage_capacity_kg) + tol_storage:
            violations.append(
                f"Community {cid!r} stock + allocation ({comm.current_stock_kg + qty}) exceeds storage_capacity_kg ({comm.storage_capacity_kg})"
            )

    # 6. Global dispatch budget
    total_allocated = sum(alloc_by_id.values())
    budget = min(float(req.available_stock_kg), float(req.dispatch_capacity_kg))
    tol_budget = eps_feas(budget)
    if total_allocated > budget + tol_budget:
        violations.append(
            f"Total allocated ({total_allocated}) exceeds dispatch budget ({budget}) beyond tolerance ({tol_budget})"
        )

    # 7-12. Flow validity, uniqueness, omission threshold, closed-road, and capacity
    road_by_id = {r.id: r for r in req.roads}
    seen_roads: set[str] = set()
    inflow: dict[str, float] = {}
    outflow: dict[str, float] = {}

    for flow in flows:
        if flow.road_id in seen_roads:
            violations.append(f"Duplicate road_id {flow.road_id!r} in serialized flows")
        seen_roads.add(flow.road_id)

        if flow.road_id not in road_by_id:
            violations.append(f"Unknown road_id {flow.road_id!r} in serialized flows")
            continue

        road = road_by_id[flow.road_id]
        if {flow.from_id, flow.to_id} != {road.from_id, road.to_id} or flow.from_id == flow.to_id:
            violations.append(
                f"Flow endpoints ({flow.from_id!r}, {flow.to_id!r}) do not match road {flow.road_id!r}"
            )
        if not _is_finite_number(flow.quantity_kg):
            violations.append(f"Non-finite flow quantity on road {flow.road_id!r}: {flow.quantity_kg!r}")
            continue

        qty = float(flow.quantity_kg)
        if qty <= EPS_FLOW_OMIT:
            violations.append(
                f"Serialized flow on road {flow.road_id!r} ({qty}) must be strictly > {EPS_FLOW_OMIT}"
            )
        if not road.dispatch_open:
            violations.append(f"Closed road {flow.road_id!r} has emitted flow ({qty})")

        tol_cap = eps_feas(float(road.dispatch_capacity_kg))
        if qty > float(road.dispatch_capacity_kg) + tol_cap:
            violations.append(
                f"Flow on road {flow.road_id!r} ({qty}) exceeds capacity ({road.dispatch_capacity_kg})"
            )

        outflow[flow.from_id] = outflow.get(flow.from_id, 0.0) + qty
        inflow[flow.to_id] = inflow.get(flow.to_id, 0.0) + qty

    # 13-15. Node flow conservation (only if allocations are complete)
    if len(alloc_by_id) == len(expected_cids):
        wh_in = inflow.get(req.warehouse_id, 0.0)
        wh_out = outflow.get(req.warehouse_id, 0.0)
        wh_tol = eps_feas(max(wh_in, wh_out, total_allocated))
        if abs((wh_out - wh_in) - total_allocated) > wh_tol:
            violations.append(
                f"Warehouse {req.warehouse_id!r} net outflow ({wh_out - wh_in}) != total allocated ({total_allocated})"
            )

        for jid in sorted(req.junction_ids):
            j_in = inflow.get(jid, 0.0)
            j_out = outflow.get(jid, 0.0)
            j_tol = eps_feas(max(j_in, j_out, 0.0))
            if abs(j_in - j_out) > j_tol:
                violations.append(
                    f"Junction {jid!r} flow imbalance: inflow={j_in}, outflow={j_out}"
                )

        for cid in sorted(expected_cids):
            c_in = inflow.get(cid, 0.0)
            c_out = outflow.get(cid, 0.0)
            c_alloc = alloc_by_id[cid]
            c_tol = eps_feas(max(c_in, c_out, c_alloc))
            if abs((c_in - c_out) - c_alloc) > c_tol:
                violations.append(
                    f"Community {cid!r} net inflow ({c_in - c_out}) != allocation ({c_alloc})"
                )

    return violations, alloc_by_id, road_by_id


def verify_plan_feasibility(
    req: OptimizationRequest,
    plan: Plan,
    reachable_ids: set[str] | frozenset[str],
    check_alpha: bool,
    expected_objectives: dict[str, float] | None = None,
) -> list[str]:
    """Independently verify a serialized Plan against all physical, fairness, and metric rules."""
    violations, alloc_by_id, road_by_id = _verify_physical_constraints(
        req=req,
        allocations=plan.allocations,
        flows=plan.flows,
        reachable_ids=reachable_ids,
    )
    comm_by_id = {c.id: c for c in req.communities}
    expected_cids = set(comm_by_id.keys())

    if len(alloc_by_id) == len(expected_cids):
        # 17. Hard minimum coverage target when check_alpha is True
        if check_alpha:
            alpha = float(req.minimum_coverage_target)
            for scenario in req.scenarios:
                for cid in sorted(expected_cids):
                    comm = comm_by_id[cid]
                    d_is = float(comm.daily_demand_kg) * float(
                        scenario.isolation_days_by_community[cid]
                    )
                    if d_is <= 0.0:
                        continue
                    eff_stock = float(comm.current_stock_kg) + alloc_by_id[cid]
                    cov = min(1.0, eff_stock / d_is)
                    phys_tol = eps_feas(max(d_is, float(comm.current_stock_kg)))
                    if eff_stock < alpha * d_is - phys_tol:
                        violations.append(
                            f"Coverage physical shortfall at ({cid!r}, {scenario.id!r}): eff_stock={eff_stock} < alpha*D={alpha * d_is}"
                        )
                    elif cov < alpha - EPS_RATIO:
                        violations.append(
                            f"Coverage ratio shortfall at ({cid!r}, {scenario.id!r}): ratio={cov} < alpha={alpha}"
                        )

        # 18-19. Outcome metrics & objective values consistency
        _verify_plan_metrics(req, plan, alloc_by_id, req.scenarios, violations)

    # Objective consistency against RawSolution.objective_values
    if expected_objectives is not None:
        _verify_expected_objectives(
            plan=plan,
            road_by_id=road_by_id,
            expected_objectives=expected_objectives,
            violations=violations,
        )

    return violations


def _verify_plan_metrics(
    req: OptimizationRequest,
    plan: Plan,
    alloc_by_id: dict[str, float],
    scenarios: list[Scenario],
    violations: list[str],
) -> None:
    expected_outcomes, exp_weighted, exp_worst, exp_min_cov = _compute_outcomes_and_metrics(
        req, alloc_by_id, scenarios
    )

    if len(plan.outcomes) != len(expected_outcomes):
        violations.append(
            f"Outcome count mismatch: got {len(plan.outcomes)}, expected {len(expected_outcomes)}"
        )
    else:
        for got_s, exp_s in zip(plan.outcomes, expected_outcomes):
            if got_s.scenario_id != exp_s.scenario_id:
                violations.append(
                    f"Scenario order/ID mismatch: got {got_s.scenario_id!r}, expected {exp_s.scenario_id!r}"
                )
            tot_tol = eps_feas(max(exp_s.total_unmet_kg, 1.0))
            if abs(float(got_s.total_unmet_kg) - exp_s.total_unmet_kg) > tot_tol:
                violations.append(
                    f"Scenario {exp_s.scenario_id!r} total_unmet_kg mismatch: got {got_s.total_unmet_kg}, expected {exp_s.total_unmet_kg}"
                )
            if len(got_s.communities) != len(exp_s.communities):
                violations.append(
                    f"Scenario {exp_s.scenario_id!r} community outcome count mismatch"
                )
                continue
            for got_c, exp_c in zip(got_s.communities, exp_s.communities):
                if got_c.community_id != exp_c.community_id:
                    violations.append(
                        f"Scenario {exp_s.scenario_id!r} community order mismatch: got {got_c.community_id!r}, expected {exp_c.community_id!r}"
                    )
                    continue
                req_tol = eps_feas(max(exp_c.requirement_kg, 1.0))
                if abs(float(got_c.requirement_kg) - exp_c.requirement_kg) > req_tol:
                    violations.append(
                        f"({exp_c.community_id!r}, {exp_s.scenario_id!r}) requirement_kg mismatch"
                    )
                if abs(float(got_c.unmet_kg) - exp_c.unmet_kg) > req_tol:
                    violations.append(
                        f"({exp_c.community_id!r}, {exp_s.scenario_id!r}) unmet_kg mismatch"
                    )
                if (got_c.coverage_ratio is None) != (exp_c.coverage_ratio is None):
                    violations.append(
                        f"({exp_c.community_id!r}, {exp_s.scenario_id!r}) coverage_ratio nullness mismatch"
                    )
                elif (
                    got_c.coverage_ratio is not None
                    and exp_c.coverage_ratio is not None
                    and abs(float(got_c.coverage_ratio) - exp_c.coverage_ratio) > EPS_RATIO
                ):
                    violations.append(
                        f"({exp_c.community_id!r}, {exp_s.scenario_id!r}) coverage_ratio mismatch"
                    )

    if abs(float(plan.weighted_unmet_kg) - exp_weighted) > eps_lex(exp_weighted):
        violations.append(
            f"weighted_unmet_kg mismatch: got {plan.weighted_unmet_kg}, expected {exp_weighted}"
        )
    if abs(float(plan.worst_unmet_kg) - exp_worst) > eps_lex(exp_worst):
        violations.append(
            f"worst_unmet_kg mismatch: got {plan.worst_unmet_kg}, expected {exp_worst}"
        )
    if (plan.minimum_coverage_ratio is None) != (exp_min_cov is None):
        violations.append("minimum_coverage_ratio nullness mismatch")
    elif (
        plan.minimum_coverage_ratio is not None
        and exp_min_cov is not None
        and abs(float(plan.minimum_coverage_ratio) - exp_min_cov) > EPS_RATIO
    ):
        violations.append(
            f"minimum_coverage_ratio mismatch: got {plan.minimum_coverage_ratio}, expected {exp_min_cov}"
        )


def _verify_expected_objectives(
    plan: Plan,
    road_by_id: dict[str, object],
    expected_objectives: dict[str, float],
    violations: list[str],
) -> None:
    for key in sorted(expected_objectives.keys()):
        if key not in KNOWN_OBJECTIVE_KEYS:
            violations.append(f"Unknown expected_objectives key: {key!r}")
            continue
        raw_val = expected_objectives[key]
        if not _is_finite_number(raw_val):
            violations.append(f"Non-finite expected objective {key!r}: {raw_val!r}")
            continue
        exp_val = float(raw_val)
        tol = eps_lex(exp_val)

        if key == "weighted_unmet_kg":
            if abs(float(plan.weighted_unmet_kg) - exp_val) > tol:
                violations.append(
                    f"Objective weighted_unmet_kg mismatch: plan={plan.weighted_unmet_kg}, expected={exp_val}"
                )
        elif key == "total_allocated_kg":
            actual_alloc = sum(float(a.quantity_kg) for a in plan.allocations)
            if abs(actual_alloc - exp_val) > tol:
                violations.append(
                    f"Objective total_allocated_kg mismatch: plan={actual_alloc}, expected={exp_val}"
                )
        elif key == "total_distance_kg":
            actual_dist = sum(
                float(f.quantity_kg) * float(road_by_id[f.road_id].distance_km)  # type: ignore[attr-defined]
                for f in plan.flows
                if f.road_id in road_by_id
            )
            if abs(actual_dist - exp_val) > tol:
                violations.append(
                    f"Objective total_distance_kg mismatch: plan={actual_dist}, expected={exp_val}"
                )
        elif key == "l1_deviation_kg":
            if exp_val < -eps_feas(1.0):
                violations.append(f"Objective l1_deviation_kg is negative: {exp_val}")


def evaluate_plan(
    req: OptimizationRequest,
    strategy: Strategy,
    allocations: list[Allocation],
    flows: list[Flow],
    scenarios: list[Scenario] | None = None,
) -> Plan:
    """Evaluate frozen allocations and flows over request or offline holdout scenarios."""
    eval_scenarios = list(req.scenarios if scenarios is None else scenarios)
    if not eval_scenarios:
        raise PlanVerificationError(["Cannot evaluate plan with empty scenario list"])

    reachable_ids = _compute_reachable_community_ids(req)
    sorted_allocations = sorted(allocations, key=lambda a: a.community_id)
    sorted_flows = sorted(flows, key=lambda f: (f.road_id, f.from_id, f.to_id))

    alloc_by_id: dict[str, float] = {}
    for alloc in sorted_allocations:
        if alloc.community_id in alloc_by_id:
            raise PlanVerificationError(
                [f"Duplicate allocation for community {alloc.community_id!r}"]
            )
        alloc_by_id[alloc.community_id] = float(alloc.quantity_kg)

    expected_cids = {c.id for c in req.communities}
    if set(alloc_by_id.keys()) != expected_cids:
        missing = sorted(expected_cids - set(alloc_by_id.keys()))
        unknown = sorted(set(alloc_by_id.keys()) - expected_cids)
        errs = [f"Missing allocation for community {c!r}" for c in missing] + [
            f"Unknown community {c!r} in allocations" for c in unknown
        ]
        raise PlanVerificationError(errs)

    outcomes, weighted_unmet_kg, worst_unmet_kg, min_cov = _compute_outcomes_and_metrics(
        req, alloc_by_id, eval_scenarios
    )
    plan = _construct_plan(
        strategy=strategy,
        allocations=sorted_allocations,
        flows=sorted_flows,
        weighted_unmet_kg=weighted_unmet_kg,
        worst_unmet_kg=worst_unmet_kg,
        minimum_coverage_ratio=min_cov,
        outcomes=outcomes,
    )

    # Verify physical feasibility against request network (without re-checking alpha on holdout/non-optimized)
    # Using a temporary 1-scenario view for physical checks when eval_scenarios != req.scenarios
    # Actually, verify_plan_feasibility checks req.scenarios only for check_alpha and _verify_plan_metrics!
    # So we verify physical feasibility directly if scenarios != None, or use verify_plan_feasibility when scenarios is None.
    if scenarios is None:
        violations = verify_plan_feasibility(
            req=req,
            plan=plan,
            reachable_ids=reachable_ids,
            check_alpha=False,
            expected_objectives=None,
        )
    else:
        violations, _, _ = _verify_physical_constraints(
            req=req,
            allocations=sorted_allocations,
            flows=sorted_flows,
            reachable_ids=reachable_ids,
        )
        _verify_plan_metrics(req, plan, alloc_by_id, eval_scenarios, violations)

    if violations:
        raise PlanVerificationError(violations)

    return plan
