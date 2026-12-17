"""Unit tests for tools/engine/evaluator.py (WP06-A)."""

from __future__ import annotations

import copy
import json
import math
from pathlib import Path

import pytest

from contracts.python import (
    Allocation,
    Community,
    Flow,
    OptimizationRequest,
    OptimizationResult,
    Plan,
    Road,
    Scenario,
    Source,
)
from contracts.python.engine_types import RawSolution
from tools.engine.evaluator import (
    EPS_FLOW_OMIT,
    EPS_RATIO,
    PlanVerificationError,
    eps_feas,
    eps_lex,
    evaluate_plan,
    materialize_and_verify_plan,
    verify_plan_feasibility,
)


FIXTURES_DIR = Path(__file__).resolve().parents[2] / "contracts" / "fixtures"


def _load_request(name: str) -> OptimizationRequest:
    data = json.loads((FIXTURES_DIR / name).read_text(encoding="utf-8"))
    return OptimizationRequest.model_validate(data)


def _load_result(name: str) -> OptimizationResult:
    data = json.loads((FIXTURES_DIR / name).read_text(encoding="utf-8"))
    return OptimizationResult.model_validate(data)


def _src(kind: str = "synthetic", ref: str = "test fixture") -> Source:
    return Source(kind=kind, reference=ref, as_of="2026-12-17T12:00:00Z")


def _make_community(
    cid: str,
    daily_demand_kg: float = 10.0,
    current_stock_kg: float = 0.0,
    storage_capacity_kg: float = 100.0,
    population: int = 100,
) -> Community:
    return Community(
        id=cid,
        name=f"Community {cid}",
        latitude=33.5,
        longitude=76.9,
        population=population,
        daily_demand_kg=daily_demand_kg,
        current_stock_kg=current_stock_kg,
        storage_capacity_kg=storage_capacity_kg,
        geography_source=_src(),
        population_source=_src(),
        operational_source=_src("operator"),
    )


def _make_road(
    rid: str,
    from_id: str,
    to_id: str,
    distance_km: float = 10.0,
    dispatch_capacity_kg: float = 100.0,
    dispatch_open: bool = True,
) -> Road:
    return Road(
        id=rid,
        from_id=from_id,
        to_id=to_id,
        distance_km=distance_km,
        dispatch_capacity_kg=dispatch_capacity_kg,
        dispatch_open=dispatch_open,
        geography_source=_src(),
        operational_source=_src("operator"),
    )


def _make_scenario(
    sid: str,
    weight: float,
    isolation_days: dict[str, int],
) -> Scenario:
    return Scenario(
        id=sid,
        label=f"Scenario {sid}",
        weight=weight,
        isolation_days_by_community=isolation_days,
        post_dispatch_closed_road_ids=[],
        source=_src("operator"),
    )


def _make_request(
    communities: list[Community],
    roads: list[Road],
    scenarios: list[Scenario],
    junction_ids: list[str] | None = None,
    available_stock_kg: float = 100.0,
    dispatch_capacity_kg: float = 100.0,
    minimum_coverage_target: float = 0.0,
    planning_horizon_days: int = 30,
) -> OptimizationRequest:
    return OptimizationRequest(
        schema_version="0.1",
        warehouse_id="WH_1",
        warehouse_operational_source=_src("operator"),
        available_stock_kg=available_stock_kg,
        dispatch_capacity_kg=dispatch_capacity_kg,
        dispatch_window_days=3,
        planning_horizon_days=planning_horizon_days,
        minimum_coverage_target=minimum_coverage_target,
        communities=communities,
        junction_ids=junction_ids or [],
        roads=roads,
        scenarios=scenarios,
        baseline_allocations=None,
        weather_snapshot_id=None,
    )


# ---------------------------------------------------------------------------
# A. Materialization
# ---------------------------------------------------------------------------


def test_materialize_one_community_one_road_fixture() -> None:
    req = _load_request("valid_minimal_request.json")
    comm = req.communities[0]
    road = req.roads[0]
    raw = RawSolution(
        strategy="optimized",
        allocations_by_id={comm.id: 20.0},
        raw_edge_flows={road.id: (road.from_id, road.to_id, 20.0, 0.0)},
        solver_status="optimal",
        objective_values={
            "weighted_unmet_kg": max(
                0.0,
                comm.daily_demand_kg * req.scenarios[0].isolation_days_by_community[comm.id]
                - comm.current_stock_kg
                - 20.0,
            ),
            "total_allocated_kg": 20.0,
            "total_distance_kg": 20.0 * road.distance_km,
        },
    )
    plan = materialize_and_verify_plan(req, raw, {comm.id}, check_alpha=False)
    assert plan.strategy == "optimized"
    assert len(plan.allocations) == 1
    assert plan.allocations[0].quantity_kg == 20.0
    assert len(plan.flows) == 1
    assert plan.flows[0].quantity_kg == 20.0


def test_materialize_multiple_communities_and_scenarios_bottleneck() -> None:
    req = _load_request("known_answer_bottleneck_request.json")
    expected_res = _load_result("known_answer_bottleneck_result.json")
    raw = RawSolution(
        strategy="optimized",
        allocations_by_id={"COM_2": 20.0, "COM_1": 20.0},
        raw_edge_flows={
            "RD_WH_J1": ("WH_PADUM", "JNC_1", 40.0, 0.0),
            "RD_J1_C1": ("JNC_1", "COM_1", 20.0, 0.0),
            "RD_J1_C2": ("JNC_1", "COM_2", 20.0, 0.0),
        },
        solver_status="optimal",
        objective_values={
            "weighted_unmet_kg": 20.0,
            "total_allocated_kg": 40.0,
            "total_distance_kg": 40.0 * 10.0 + 20.0 * 5.0 + 20.0 * 5.0,
        },
    )
    plan = materialize_and_verify_plan(req, raw, {"COM_1", "COM_2"}, check_alpha=True)
    assert [a.community_id for a in plan.allocations] == ["COM_1", "COM_2"]
    assert plan.weighted_unmet_kg == pytest.approx(expected_res.plan.weighted_unmet_kg)
    assert plan.worst_unmet_kg == pytest.approx(expected_res.plan.worst_unmet_kg)
    assert plan.minimum_coverage_ratio == pytest.approx(expected_res.plan.minimum_coverage_ratio)


def test_materialize_unreachable_community_forced_exact_zero() -> None:
    req = _make_request(
        communities=[_make_community("C_REACH"), _make_community("C_UNREACH")],
        roads=[_make_road("R1", "WH_1", "C_REACH", dispatch_capacity_kg=50.0)],
        scenarios=[_make_scenario("S1", 1.0, {"C_REACH": 3, "C_UNREACH": 3})],
    )
    raw = RawSolution(
        strategy="optimized",
        allocations_by_id={"C_REACH": 30.0, "C_UNREACH": 5e-7},
        raw_edge_flows={"R1": ("WH_1", "C_REACH", 30.0, 0.0)},
        solver_status="optimal",
        objective_values={"weighted_unmet_kg": 30.0, "total_allocated_kg": 30.0},
    )
    plan = materialize_and_verify_plan(req, raw, {"C_REACH"}, check_alpha=False)
    alloc_map = {a.community_id: a.quantity_kg for a in plan.allocations}
    assert alloc_map["C_UNREACH"] == 0.0
    assert math.copysign(1.0, alloc_map["C_UNREACH"]) == 1.0


def test_materialize_rejects_missing_and_unknown_allocation() -> None:
    req = _make_request(
        communities=[_make_community("C1"), _make_community("C2")],
        roads=[_make_road("R1", "WH_1", "C1"), _make_road("R2", "WH_1", "C2")],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 1, "C2": 1})],
    )
    raw_missing = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 10.0},
        raw_edge_flows={"R1": ("WH_1", "C1", 10.0, 0.0)},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError) as exc_missing:
        materialize_and_verify_plan(req, raw_missing, {"C1", "C2"}, check_alpha=False)
    assert any("Missing allocation" in v for v in exc_missing.value.violations)

    raw_unknown = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 10.0, "C2": 10.0, "C_GHOST": 0.0},
        raw_edge_flows={"R1": ("WH_1", "C1", 10.0, 0.0), "R2": ("WH_1", "C2", 10.0, 0.0)},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError) as exc_unknown:
        materialize_and_verify_plan(req, raw_unknown, {"C1", "C2"}, check_alpha=False)
    assert any("Unknown community" in v for v in exc_unknown.value.violations)


def test_verify_rejects_duplicate_allocation() -> None:
    req = _make_request(
        communities=[_make_community("C1")],
        roads=[_make_road("R1", "WH_1", "C1")],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 1})],
    )
    bad_plan = Plan.model_construct(
        strategy="optimized",
        allocations=[
            Allocation(community_id="C1", quantity_kg=5.0),
            Allocation(community_id="C1", quantity_kg=5.0),
        ],
        flows=[Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=10.0)],
        weighted_unmet_kg=0.0,
        worst_unmet_kg=0.0,
        minimum_coverage_ratio=1.0,
        outcomes=[],
    )
    violations = verify_plan_feasibility(req, bad_plan, {"C1"}, check_alpha=False)
    assert any("Duplicate allocation" in v for v in violations)


def test_materialize_rejects_negative_and_non_finite_allocations() -> None:
    req = _make_request(
        communities=[_make_community("C1")],
        roads=[_make_road("R1", "WH_1", "C1")],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 1})],
    )
    raw_neg = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": -0.5},
        raw_edge_flows={},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError) as exc_neg:
        materialize_and_verify_plan(req, raw_neg, {"C1"}, check_alpha=False)
    assert any("Negative allocation" in v for v in exc_neg.value.violations)

    for bad_val in (float("nan"), float("inf"), float("-inf")):
        raw_nan = RawSolution(
            strategy="optimized",
            allocations_by_id={"C1": bad_val},
            raw_edge_flows={},
            solver_status="optimal",
            objective_values={},
        )
        with pytest.raises(PlanVerificationError) as exc_nan:
            materialize_and_verify_plan(req, raw_nan, {"C1"}, check_alpha=False)
        assert any("Non-finite allocation" in v for v in exc_nan.value.violations)


# ---------------------------------------------------------------------------
# C. Metric correctness
# ---------------------------------------------------------------------------


def test_metrics_zero_demand_partial_full_excess_and_weights() -> None:
    req = _make_request(
        communities=[
            _make_community("C1", daily_demand_kg=10.0, current_stock_kg=5.0),
            _make_community("C2", daily_demand_kg=10.0, current_stock_kg=50.0),
        ],
        roads=[
            _make_road("R1", "WH_1", "C1"),
            _make_road("R2", "WH_1", "C2"),
        ],
        scenarios=[
            _make_scenario("S_ZERO", 0.25, {"C1": 0, "C2": 2}),
            _make_scenario("S_HARD", 0.75, {"C1": 4, "C2": 3}),
        ],
    )
    # Allocate 15 to C1 (eff=20), 0 to C2 (eff=50)
    # S_ZERO: C1 D=0 -> unmet=0, cov=None; C2 D=20, eff=50 -> unmet=0, cov=1.0; total=0
    # S_HARD: C1 D=40, eff=20 -> unmet=20, cov=0.5; C2 D=30, eff=50 -> unmet=0, cov=1.0; total=20
    # weighted = 0.25*0 + 0.75*20 = 15.0; worst = 20.0; min_cov = 0.5
    plan = evaluate_plan(
        req,
        strategy="operator",
        allocations=[
            Allocation(community_id="C1", quantity_kg=15.0),
            Allocation(community_id="C2", quantity_kg=0.0),
        ],
        flows=[Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=15.0)],
    )
    assert plan.outcomes[0].scenario_id == "S_ZERO"
    assert plan.outcomes[0].communities[0].coverage_ratio is None
    assert plan.outcomes[0].communities[1].coverage_ratio == 1.0
    assert plan.outcomes[0].total_unmet_kg == 0.0
    assert plan.outcomes[1].scenario_id == "S_HARD"
    assert plan.outcomes[1].communities[0].unmet_kg == pytest.approx(20.0)
    assert plan.outcomes[1].communities[0].coverage_ratio == pytest.approx(0.5)
    assert plan.weighted_unmet_kg == pytest.approx(15.0)
    assert plan.worst_unmet_kg == pytest.approx(20.0)
    assert plan.minimum_coverage_ratio == pytest.approx(0.5)


def test_metrics_all_zero_demand_gives_null_minimum_coverage() -> None:
    req = _make_request(
        communities=[_make_community("C1")],
        roads=[_make_road("R1", "WH_1", "C1")],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 1})],
    )
    holdout = [_make_scenario("H1", 1.0, {"C1": 0})]
    plan = evaluate_plan(
        req,
        strategy="equal",
        allocations=[Allocation(community_id="C1", quantity_kg=0.0)],
        flows=[],
        scenarios=holdout,
    )
    assert plan.minimum_coverage_ratio is None
    assert plan.outcomes[0].communities[0].coverage_ratio is None
    assert plan.weighted_unmet_kg == 0.0
    assert plan.worst_unmet_kg == 0.0
