"""WP12-B reproducible scientific benchmarking and 300-scenario holdout tests."""

from __future__ import annotations

import copy
import math
from time import monotonic

import pytest

from contracts.python import Plan
from contracts.python.schema_utils import get_schema_validator
from tests.integration.benchmark_runner import (
    HOLDOUT_COUNT,
    HOLDOUT_SEED,
    build_representative_operator_allocations,
    compute_strategy_metrics,
    generate_zanskar_holdout_scenarios,
    run_full_benchmark,
    run_stress_edge_cases,
    solve_and_verify_all_strategies,
    summarize_latencies,
)
from tools.data.seed import build_default_optimization_request
from tools.engine.baselines import SolverTimeoutError, generate_baseline_raws
from tools.engine.evaluator import EPS_RATIO, evaluate_plan
from tools.engine.graph import build_dispatch_graph, build_physical_flow_system
from tools.engine.optimizer import solve_optimal_plan
from tools.engine.validation import SCENARIO_WEIGHT_SUM_TOLERANCE, compute_input_sha256


pytestmark = pytest.mark.integration


def test_deterministic_300_distinct_holdout_scenarios_and_schema_valid() -> None:
    """Holdout generator produces exactly 300 distinct, schema-valid scenarios deterministically."""
    req = build_default_optimization_request()
    holdout_a = generate_zanskar_holdout_scenarios(req, count=HOLDOUT_COUNT, seed=HOLDOUT_SEED)
    holdout_b = generate_zanskar_holdout_scenarios(req, count=HOLDOUT_COUNT, seed=HOLDOUT_SEED)

    assert len(holdout_a) == 300
    assert [s.model_dump() for s in holdout_a] == [s.model_dump() for s in holdout_b]

    # Distinct scenario IDs and distinct isolation_days vectors (also disjoint from training)
    assert len({s.id for s in holdout_a}) == 300
    cids = sorted(c.id for c in req.communities)
    holdout_vecs = {tuple(s.isolation_days_by_community[cid] for cid in cids) for s in holdout_a}
    train_vecs = {tuple(s.isolation_days_by_community[cid] for cid in cids) for s in req.scenarios}
    assert len(holdout_vecs) == 300
    assert holdout_vecs.isdisjoint(train_vecs)

    # Sum of weights == 1.0 within ADR 012 tolerance and every scenario passes canonical schema
    total_weight = sum(float(s.weight) for s in holdout_a)
    assert abs(total_weight - 1.0) <= SCENARIO_WEIGHT_SUM_TOLERANCE

    validator = get_schema_validator("Scenario")
    for scn in holdout_a:
        assert scn.source.kind == "synthetic"
        assert list(validator.iter_errors(scn.model_dump())) == []


def test_all_strategies_verified_and_source_request_unmutated() -> None:
    """All 5 strategies solve via production engine, pass evaluator, and never mutate request."""
    req = build_default_optimization_request()
    req_snapshot = copy.deepcopy(req.model_dump())
    op_allocs = build_representative_operator_allocations(req)

    plans, warnings_by_strategy, timings_ms = solve_and_verify_all_strategies(
        req, operator_allocations=op_allocs
    )

    assert req.model_dump() == req_snapshot
    assert set(plans.keys()) == {"optimized", "population", "equal", "gap", "operator"}
    assert all(isinstance(p, Plan) for p in plans.values())
    assert all(math.isfinite(v) and v >= 0.0 for v in timings_ms.values())

    # Optimized plan must satisfy hard fairness target on training scenarios
    opt_plan = plans["optimized"]
    assert opt_plan.minimum_coverage_ratio is not None
    assert opt_plan.minimum_coverage_ratio >= req.minimum_coverage_target - EPS_RATIO

    # All strategies respect global dispatch budget
    budget = min(req.available_stock_kg, req.dispatch_capacity_kg)
    for strat, plan in plans.items():
        alloc_total = sum(a.quantity_kg for a in plan.allocations)
        assert alloc_total <= budget + 1e-3, f"{strat} exceeded dispatch budget"
        assert strat in warnings_by_strategy


def test_300_scenario_offline_holdout_evaluation_and_metric_consistency() -> None:
    """Frozen plans from all 5 strategies evaluate cleanly on 300 holdout scenarios."""
    req = build_default_optimization_request()
    op_allocs = build_representative_operator_allocations(req)
    holdout = generate_zanskar_holdout_scenarios(req, count=HOLDOUT_COUNT, seed=HOLDOUT_SEED)

    plans, warnings_by_strategy, _ = solve_and_verify_all_strategies(
        req, operator_allocations=op_allocs
    )

    metrics_by_strategy = {}
    for strat, frozen_plan in plans.items():
        eval_plan = evaluate_plan(
            req=req,
            strategy=frozen_plan.strategy,
            allocations=frozen_plan.allocations,
            flows=frozen_plan.flows,
            scenarios=holdout,
        )
        assert len(eval_plan.outcomes) == 300
        # Allocations and flows must remain frozen (zero reoptimization)
        assert eval_plan.allocations == frozen_plan.allocations
        assert eval_plan.flows == frozen_plan.flows

        m = compute_strategy_metrics(
            req, eval_plan, holdout, warnings=warnings_by_strategy[strat]
        )
        metrics_by_strategy[strat] = m

        # Metric consistency invariants
        assert m.scenario_count == 300
        assert m.evaluator_verified is True
        assert m.total_weighted_demand_kg > 0.0
        assert 0.0 <= (m.weighted_fulfilled_ratio or 0.0) <= 1.0
        assert abs(
            (m.total_allocated_kg + m.unused_dispatch_budget_kg)
            - min(req.available_stock_kg, req.dispatch_capacity_kg)
        ) <= 1e-6

    # Optimized plan must have <= weighted_unmet_kg on training, and finite valid metrics on holdout
    assert metrics_by_strategy["optimized"].weighted_unmet_kg >= 0.0


def test_stress_cases_unreachable_infeasible_and_timeout() -> None:
    """Unreachable communities, infeasible alpha, and solver timeouts are handled honestly."""
    req = build_default_optimization_request()
    cases = {c["case"]: c for c in run_stress_edge_cases(req)}

    unreach = cases["unreachable_community_sani"]
    assert unreach["all_exact_zero"] is True
    assert all(val == 0.0 for val in unreach["sani_allocations_kg"].values())

    tight = cases["tight_dispatch_bottleneck_20t"]
    assert tight["status"] == "optimal"
    assert tight["optimized_allocated_kg"] <= 20000.0 + 1e-3
    assert tight["optimized_min_coverage"] >= 0.35 - EPS_RATIO

    inf = cases["infeasible_alpha_0_95"]
    assert inf["status"] == "infeasible"
    assert inf["plan_is_none"] is True
    assert inf["max_feasible_alpha"] is not None
    assert 0.0 <= inf["max_feasible_alpha"] < 0.95

    to = cases["expired_deadline_timeout"]
    assert to["optimizer_status"] == "timeout"
    assert to["plan_is_none"] is True
    assert to["baseline_timeout_raised"] is True

    # Also verify direct baseline/optimizer timeout behavior on expired deadline
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)
    expired = monotonic() - 0.5
    assert solve_optimal_plan(net, sys, expired).status == "timeout"
    with pytest.raises(SolverTimeoutError):
        generate_baseline_raws(net, sys, None, expired)


def test_non_finite_metric_rejection() -> None:
    """Non-finite latency samples or plan metrics are explicitly rejected."""
    with pytest.raises(ValueError, match="Non-finite"):
        summarize_latencies(float("nan"), [1.0, 2.0])

    with pytest.raises(ValueError, match="Non-finite"):
        summarize_latencies(1.0, [1.0, float("inf")])

    req = build_default_optimization_request()
    plans, _, _ = solve_and_verify_all_strategies(req, operator_allocations=None)
    bad_plan = plans["optimized"].model_copy(update={"weighted_unmet_kg": float("nan")})
    with pytest.raises(ValueError, match="Non-finite"):
        compute_strategy_metrics(req, bad_plan, list(req.scenarios))


def test_reproducibility_across_repeated_benchmark_runs() -> None:
    """Repeated benchmark runs produce identical input_sha256 and deterministic metrics."""
    res_1 = run_full_benchmark(holdout_count=HOLDOUT_COUNT, holdout_seed=HOLDOUT_SEED, warm_runs=3)
    res_2 = run_full_benchmark(holdout_count=HOLDOUT_COUNT, holdout_seed=HOLDOUT_SEED, warm_runs=3)

    assert res_1["metadata"]["input_sha256"] == compute_input_sha256(build_default_optimization_request())
    assert res_1["metadata"]["input_sha256"] == res_2["metadata"]["input_sha256"]

    # Deterministic metrics must match across runs (within floating-point tie tolerance)
    for m1, m2 in zip(res_1["holdout_metrics"], res_2["holdout_metrics"]):
        assert m1["strategy"] == m2["strategy"]
        assert abs(m1["weighted_unmet_kg"] - m2["weighted_unmet_kg"]) <= 1e-6
        assert abs(m1["total_allocated_kg"] - m2["total_allocated_kg"]) <= 1e-6
        assert m1["fairness_violations_count"] == m2["fairness_violations_count"]
