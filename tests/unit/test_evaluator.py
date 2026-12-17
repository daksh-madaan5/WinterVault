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


# ---------------------------------------------------------------------------
# B. Flow normalization
# ---------------------------------------------------------------------------


def test_flow_normalization_forward_reverse_netting_and_omission() -> None:
    req = _make_request(
        communities=[_make_community("C1"), _make_community("C2")],
        roads=[
            _make_road("R_FWD", "WH_1", "C1"),
            _make_road("R_REV", "C2", "WH_1"),
            _make_road("R_NET", "C1", "C2"),
            _make_road("R_EXACT_OMIT", "WH_1", "C2"),
            _make_road("R_TINY_OMIT", "C1", "WH_1"),
        ],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 2, "C2": 2})],
    )
    raw = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 10.0, "C2": 20.0},
        raw_edge_flows={
            "R_FWD": ("WH_1", "C1", 15.0, 0.0),
            "R_REV": ("C2", "WH_1", 0.0, 15.0),
            "R_NET": ("C1", "C2", 12.0, 7.0),
            "R_EXACT_OMIT": ("WH_1", "C2", 1e-7, 0.0),
            "R_TINY_OMIT": ("C1", "WH_1", 5e-8, 1e-8),
        },
        solver_status="optimal",
        objective_values={},
    )
    plan = materialize_and_verify_plan(req, raw, {"C1", "C2"}, check_alpha=False)
    by_road = {f.road_id: f for f in plan.flows}
    assert set(by_road.keys()) == {"R_FWD", "R_NET", "R_REV"}
    assert by_road["R_FWD"].from_id == "WH_1" and by_road["R_FWD"].to_id == "C1"
    assert by_road["R_FWD"].quantity_kg == pytest.approx(15.0)
    assert by_road["R_REV"].from_id == "WH_1" and by_road["R_REV"].to_id == "C2"
    assert by_road["R_REV"].quantity_kg == pytest.approx(15.0)
    assert by_road["R_NET"].from_id == "C1" and by_road["R_NET"].to_id == "C2"
    assert by_road["R_NET"].quantity_kg == pytest.approx(5.0)


def test_flow_normalization_rejects_closed_unknown_endpoints_negative_nonfinite() -> None:
    req = _make_request(
        communities=[_make_community("C1")],
        roads=[
            _make_road("R_OPEN", "WH_1", "C1", dispatch_open=True),
            _make_road("R_CLOSED", "WH_1", "C1", dispatch_open=False),
        ],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 1})],
    )
    # Closed road with positive flow
    raw_closed = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 10.0},
        raw_edge_flows={"R_CLOSED": ("WH_1", "C1", 10.0, 0.0)},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError) as exc_closed:
        materialize_and_verify_plan(req, raw_closed, {"C1"}, check_alpha=False)
    assert any("Closed road" in v for v in exc_closed.value.violations)

    # Unknown road
    raw_unknown = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 0.0},
        raw_edge_flows={"R_NONE": ("WH_1", "C1", 1.0, 0.0)},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError) as exc_unk:
        materialize_and_verify_plan(req, raw_unknown, {"C1"}, check_alpha=False)
    assert any("Unknown road_id" in v for v in exc_unk.value.violations)

    # Wrong endpoints
    raw_end = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 0.0},
        raw_edge_flows={"R_OPEN": ("WH_1", "J_WRONG", 1.0, 0.0)},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError) as exc_end:
        materialize_and_verify_plan(req, raw_end, {"C1"}, check_alpha=False)
    assert any("Endpoints" in v for v in exc_end.value.violations)

    # Materially negative raw flow
    raw_neg = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 0.0},
        raw_edge_flows={"R_OPEN": ("WH_1", "C1", -0.5, 0.0)},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError) as exc_neg:
        materialize_and_verify_plan(req, raw_neg, {"C1"}, check_alpha=False)
    assert any("negative raw flow" in v for v in exc_neg.value.violations)

    # Non-finite raw flow
    raw_nan = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 0.0},
        raw_edge_flows={"R_OPEN": ("WH_1", "C1", float("nan"), 0.0)},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError) as exc_nan:
        materialize_and_verify_plan(req, raw_nan, {"C1"}, check_alpha=False)
    assert any("Non-finite raw flow" in v for v in exc_nan.value.violations)


def test_verify_rejects_duplicate_road_in_serialized_flows() -> None:
    req = _make_request(
        communities=[_make_community("C1")],
        roads=[_make_road("R1", "WH_1", "C1")],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 1})],
    )
    plan = Plan.model_construct(
        strategy="optimized",
        allocations=[Allocation(community_id="C1", quantity_kg=10.0)],
        flows=[
            Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=5.0),
            Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=5.0),
        ],
        weighted_unmet_kg=0.0,
        worst_unmet_kg=0.0,
        minimum_coverage_ratio=1.0,
        outcomes=[],
    )
    violations = verify_plan_feasibility(req, plan, {"C1"}, check_alpha=False)
    assert any("Duplicate road_id" in v for v in violations)


# ---------------------------------------------------------------------------
# D. Physical verification
# ---------------------------------------------------------------------------


def test_physical_verification_warehouse_junction_community_and_limits() -> None:
    req = _make_request(
        communities=[
            _make_community("C1", daily_demand_kg=10.0, current_stock_kg=10.0, storage_capacity_kg=50.0),
            _make_community("C2", daily_demand_kg=10.0, current_stock_kg=0.0, storage_capacity_kg=50.0),
        ],
        junction_ids=["J1"],
        roads=[
            _make_road("R_WJ", "WH_1", "J1", dispatch_capacity_kg=40.0),
            _make_road("R_JC1", "J1", "C1", dispatch_capacity_kg=30.0),
            _make_road("R_JC2", "J1", "C2", dispatch_capacity_kg=30.0),
            _make_road("R_CLOSED", "WH_1", "C2", dispatch_capacity_kg=100.0, dispatch_open=False),
        ],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 3, "C2": 3})],
        available_stock_kg=60.0,
        dispatch_capacity_kg=50.0,
    )

    # Valid balanced plan
    valid_plan = evaluate_plan(
        req,
        strategy="optimized",
        allocations=[
            Allocation(community_id="C1", quantity_kg=20.0),
            Allocation(community_id="C2", quantity_kg=20.0),
        ],
        flows=[
            Flow(road_id="R_WJ", from_id="WH_1", to_id="J1", quantity_kg=40.0),
            Flow(road_id="R_JC1", from_id="J1", to_id="C1", quantity_kg=20.0),
            Flow(road_id="R_JC2", from_id="J1", to_id="C2", quantity_kg=20.0),
        ],
    )
    assert verify_plan_feasibility(req, valid_plan, {"C1", "C2"}, check_alpha=False) == []

    # Invalid warehouse & junction & community balance (missing R_WJ flow)
    bad_balance = valid_plan.model_copy(
        update={
            "flows": [
                Flow(road_id="R_JC1", from_id="J1", to_id="C1", quantity_kg=20.0),
                Flow(road_id="R_JC2", from_id="J1", to_id="C2", quantity_kg=20.0),
            ]
        }
    )
    v_bal = verify_plan_feasibility(req, bad_balance, {"C1", "C2"}, check_alpha=False)
    assert any("Warehouse" in v for v in v_bal)
    assert any("Junction" in v for v in v_bal)

    # Community inflow mismatch
    bad_comm_flow = valid_plan.model_copy(
        update={
            "flows": [
                Flow(road_id="R_WJ", from_id="WH_1", to_id="J1", quantity_kg=40.0),
                Flow(road_id="R_JC1", from_id="J1", to_id="C1", quantity_kg=25.0),
                Flow(road_id="R_JC2", from_id="J1", to_id="C2", quantity_kg=15.0),
            ]
        }
    )
    v_comm = verify_plan_feasibility(req, bad_comm_flow, {"C1", "C2"}, check_alpha=False)
    assert any("Community 'C1' net inflow" in v for v in v_comm)
    assert any("Community 'C2' net inflow" in v for v in v_comm)

    # Road capacity violation (45 > 40 on R_WJ)
    bad_cap = valid_plan.model_copy(
        update={
            "allocations": [
                Allocation(community_id="C1", quantity_kg=25.0),
                Allocation(community_id="C2", quantity_kg=20.0),
            ],
            "flows": [
                Flow(road_id="R_WJ", from_id="WH_1", to_id="J1", quantity_kg=45.0),
                Flow(road_id="R_JC1", from_id="J1", to_id="C1", quantity_kg=25.0),
                Flow(road_id="R_JC2", from_id="J1", to_id="C2", quantity_kg=20.0),
            ],
        }
    )
    v_cap = verify_plan_feasibility(req, bad_cap, {"C1", "C2"}, check_alpha=False)
    assert any("exceeds capacity" in v for v in v_cap)

    # Global dispatch budget violation (55 > min(60, 50) = 50) and storage cap (10 + 45 > 50)
    bad_budget_storage = valid_plan.model_copy(
        update={
            "allocations": [
                Allocation(community_id="C1", quantity_kg=45.0),
                Allocation(community_id="C2", quantity_kg=10.0),
            ],
        }
    )
    v_bs = verify_plan_feasibility(req, bad_budget_storage, {"C1", "C2"}, check_alpha=False)
    assert any("exceeds storage_capacity_kg" in v for v in v_bs)
    assert any("exceeds dispatch budget" in v for v in v_bs)

    # Unreachable allocation & closed road shipment
    bad_unreach_closed = valid_plan.model_copy(
        update={
            "flows": [
                Flow(road_id="R_WJ", from_id="WH_1", to_id="J1", quantity_kg=20.0),
                Flow(road_id="R_JC1", from_id="J1", to_id="C1", quantity_kg=20.0),
                Flow(road_id="R_CLOSED", from_id="WH_1", to_id="C2", quantity_kg=20.0),
            ]
        }
    )
    v_uc = verify_plan_feasibility(req, bad_unreach_closed, {"C1"}, check_alpha=False)
    assert any("Unreachable community 'C2'" in v for v in v_uc)
    assert any("Closed road 'R_CLOSED'" in v for v in v_uc)


# ---------------------------------------------------------------------------
# E. Fairness & numerical tolerances
# ---------------------------------------------------------------------------


def test_fairness_check_alpha_true_and_false_and_tolerances() -> None:
    req = _make_request(
        communities=[_make_community("C1", daily_demand_kg=10.0, current_stock_kg=0.0)],
        roads=[_make_road("R1", "WH_1", "C1")],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 10})],  # D = 100
        minimum_coverage_target=0.8,
    )
    # 79 kg -> 0.79 < 0.8
    plan_short = evaluate_plan(
        req,
        strategy="population",
        allocations=[Allocation(community_id="C1", quantity_kg=79.0)],
        flows=[Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=79.0)],
    )
    # Allowed when check_alpha=False (e.g. baseline)
    assert verify_plan_feasibility(req, plan_short, {"C1"}, check_alpha=False) == []
    # Rejected when check_alpha=True
    v_alpha = verify_plan_feasibility(req, plan_short, {"C1"}, check_alpha=True)
    assert any("Coverage" in v for v in v_alpha)

    # Just inside dimensionless ratio tolerance (1e-8) and physical tolerance:
    # 80.0 - 5e-7 -> ratio = 0.8 - 5e-9 >= 0.8 - 1e-8, phys_diff = 5e-7 <= eps_feas(100) = 1e-6
    qty_inside = 80.0 - 5e-7
    plan_inside = evaluate_plan(
        req,
        strategy="optimized",
        allocations=[Allocation(community_id="C1", quantity_kg=qty_inside)],
        flows=[Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=qty_inside)],
    )
    assert verify_plan_feasibility(req, plan_inside, {"C1"}, check_alpha=True) == []


def test_tiny_and_large_scale_fixtures() -> None:
    tiny_req = _load_request("valid_tiny_scale_request.json")
    tiny_allocs = [Allocation(community_id=c.id, quantity_kg=0.0) for c in tiny_req.communities]
    tiny_plan = evaluate_plan(tiny_req, strategy="optimized", allocations=tiny_allocs, flows=[])
    assert verify_plan_feasibility(tiny_req, tiny_plan, {c.id for c in tiny_req.communities}, check_alpha=False) == []

    large_req = _load_request("valid_large_scale_request.json")
    large_res = _load_result("valid_large_scale_result.json")
    assert large_res.plan is not None
    reachable = {c.id for c in large_req.communities}
    assert verify_plan_feasibility(large_req, large_res.plan, reachable, check_alpha=True) == []


# ---------------------------------------------------------------------------
# F. Objective verification
# ---------------------------------------------------------------------------


def test_objective_verification_consistency_mismatch_tolerance_and_unknown_key() -> None:
    req = _make_request(
        communities=[_make_community("C1", daily_demand_kg=10.0)],
        roads=[_make_road("R1", "WH_1", "C1", distance_km=12.5)],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 5})],  # D = 50
    )
    plan = evaluate_plan(
        req,
        strategy="optimized",
        allocations=[Allocation(community_id="C1", quantity_kg=20.0)],
        flows=[Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=20.0)],
    )
    # Exact match (plus optional l1_deviation_kg omitted)
    assert (
        verify_plan_feasibility(
            req,
            plan,
            {"C1"},
            check_alpha=False,
            expected_objectives={
                "weighted_unmet_kg": 30.0,
                "total_allocated_kg": 20.0,
                "total_distance_kg": 250.0,
            },
        )
        == []
    )

    # Just inside eps_lex(30.0) = 1e-7
    assert (
        verify_plan_feasibility(
            req,
            plan,
            {"C1"},
            check_alpha=False,
            expected_objectives={"weighted_unmet_kg": 30.0 + 9e-8},
        )
        == []
    )

    # Just outside eps_lex(30.0) = 1e-7
    v_w = verify_plan_feasibility(
        req,
        plan,
        {"C1"},
        check_alpha=False,
        expected_objectives={"weighted_unmet_kg": 30.0 + 2e-7},
    )
    assert any("Objective weighted_unmet_kg mismatch" in v for v in v_w)

    v_a = verify_plan_feasibility(
        req,
        plan,
        {"C1"},
        check_alpha=False,
        expected_objectives={"total_allocated_kg": 21.0},
    )
    assert any("Objective total_allocated_kg mismatch" in v for v in v_a)

    v_d = verify_plan_feasibility(
        req,
        plan,
        {"C1"},
        check_alpha=False,
        expected_objectives={"total_distance_kg": 260.0},
    )
    assert any("Objective total_distance_kg mismatch" in v for v in v_d)

    # Unknown objective key must not be silently ignored
    v_unk = verify_plan_feasibility(
        req,
        plan,
        {"C1"},
        check_alpha=False,
        expected_objectives={"mystery_metric": 1.0},
    )
    assert any("Unknown expected_objectives key" in v for v in v_unk)


# ---------------------------------------------------------------------------
# G. Offline evaluation (300+ holdout scenarios)
# ---------------------------------------------------------------------------


def test_offline_holdout_300_plus_scenarios_and_no_mutation() -> None:
    communities = [_make_community(f"C{i:02d}", daily_demand_kg=10.0) for i in range(1, 13)]
    roads = [
        _make_road(f"R{i:02d}", "WH_1", f"C{i:02d}", dispatch_capacity_kg=200.0)
        for i in range(1, 13)
    ]
    req = _make_request(
        communities=communities,
        roads=roads,
        scenarios=[_make_scenario("S_TRAIN", 1.0, {c.id: 2 for c in communities})],
        available_stock_kg=500.0,
        dispatch_capacity_kg=500.0,
    )
    req_snapshot = copy.deepcopy(req.model_dump())

    n_holdout = 320
    weight = 1.0 / n_holdout
    holdout_scenarios = [
        _make_scenario(
            f"HOLD_{idx:03d}",
            weight,
            {c.id: (idx + i) % 10 for i, c in enumerate(communities)},
        )
        for idx in range(n_holdout)
    ]
    allocs = [Allocation(community_id=c.id, quantity_kg=20.0) for c in communities]
    flows = [
        Flow(road_id=f"R{i:02d}", from_id="WH_1", to_id=f"C{i:02d}", quantity_kg=20.0)
        for i in range(1, 13)
    ]

    plan_a = evaluate_plan(req, "optimized", allocs, flows, scenarios=holdout_scenarios)
    plan_b = evaluate_plan(req, "optimized", allocs, flows, scenarios=holdout_scenarios)

    assert len(plan_a.outcomes) == 320
    assert [o.scenario_id for o in plan_a.outcomes[:3]] == ["HOLD_000", "HOLD_001", "HOLD_002"]
    assert plan_a.model_dump() == plan_b.model_dump()
    assert req.model_dump() == req_snapshot


# ---------------------------------------------------------------------------
# H. Adversarial numerical cases
# ---------------------------------------------------------------------------


def test_adversarial_tiny_negative_clamping_and_tolerance_boundaries() -> None:
    req = _make_request(
        communities=[_make_community("C1", daily_demand_kg=10.0, current_stock_kg=0.0, storage_capacity_kg=100.0)],
        roads=[_make_road("R1", "WH_1", "C1", dispatch_capacity_kg=100.0)],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 5})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )

    # Tiny negative raw allocation & flow within -eps_feas -> clamped to 0.0
    raw_tiny_neg = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": -5e-7},
        raw_edge_flows={"R1": ("WH_1", "C1", -5e-7, 0.0)},
        solver_status="optimal",
        objective_values={"weighted_unmet_kg": 50.0, "total_allocated_kg": 0.0, "total_distance_kg": 0.0},
    )
    plan_zero = materialize_and_verify_plan(req, raw_tiny_neg, {"C1"}, check_alpha=False)
    assert plan_zero.allocations[0].quantity_kg == 0.0
    assert plan_zero.flows == []

    # Just outside -eps_feas(100.0) = -1e-6 -> rejected
    raw_outside_neg = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": -2e-6},
        raw_edge_flows={},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError):
        materialize_and_verify_plan(req, raw_outside_neg, {"C1"}, check_alpha=False)

    # Floating-point cancellation on bidirectional flow near threshold
    raw_cancel = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 0.0},
        raw_edge_flows={"R1": ("WH_1", "C1", 50.0 + 5e-8, 50.0)},
        solver_status="optimal",
        objective_values={"total_distance_kg": 0.0},
    )
    plan_cancel = materialize_and_verify_plan(req, raw_cancel, {"C1"}, check_alpha=False)
    assert plan_cancel.flows == []


def test_adversarial_large_scale_and_boundary_epsilon() -> None:
    # Large scale: capacity 1e9 -> eps_feas(1e9) = 1e-3
    req = _make_request(
        communities=[
            _make_community(
                "C1",
                daily_demand_kg=1e7,
                current_stock_kg=0.0,
                storage_capacity_kg=1e9,
            )
        ],
        roads=[_make_road("R1", "WH_1", "C1", dispatch_capacity_kg=1e9)],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 90})],  # D = 9e8
        available_stock_kg=1e9,
        dispatch_capacity_kg=1e9,
        planning_horizon_days=90,
    )
    assert eps_feas(1e9) == pytest.approx(1e-3)
    assert eps_lex(1.08e10) == pytest.approx(1e-2)

    # Flow just inside 1e9 + 0.5e-3 (within eps_feas(1e9)=1e-3) -> passes physical check
    # Note: Allocation.quantity_kg schema cap is 1e9, so test budget/road boundary with 5e8
    req_half = req.model_copy(
        update={
            "available_stock_kg": 5e8,
            "dispatch_capacity_kg": 5e8,
            "roads": [_make_road("R1", "WH_1", "C1", dispatch_capacity_kg=5e8)],
        }
    )
    # 5e8 + 5e-4 <= 5e8 + eps_feas(5e8)=1e-3 -> inside
    plan_in = evaluate_plan(
        req_half,
        strategy="optimized",
        allocations=[Allocation(community_id="C1", quantity_kg=5e8 + 5e-4)],
        flows=[Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=5e8 + 5e-4)],
    )
    assert verify_plan_feasibility(req_half, plan_in, {"C1"}, check_alpha=False) == []

    # 5e8 + 2e-3 > 5e8 + eps_feas(5e8)=1e-3 -> outside
    with pytest.raises(PlanVerificationError) as exc_out:
        evaluate_plan(
            req_half,
            strategy="optimized",
            allocations=[Allocation(community_id="C1", quantity_kg=5e8 + 2e-3)],
            flows=[Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=5e8 + 2e-3)],
        )
    assert any("exceeds dispatch budget" in v for v in exc_out.value.violations)
    assert any("exceeds capacity" in v for v in exc_out.value.violations)


# ---------------------------------------------------------------------------
# I. Final Hardening (Holdout keys, Metric tampering, Flow & Objective adversarial)
# ---------------------------------------------------------------------------


def test_evaluate_plan_rejects_holdout_scenario_missing_community_key() -> None:
    req = _make_request(
        communities=[_make_community("C1"), _make_community("C2")],
        roads=[_make_road("R1", "WH_1", "C1"), _make_road("R2", "WH_1", "C2")],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 1, "C2": 1})],
    )
    bad_holdout = [_make_scenario("H_BAD", 1.0, {"C1": 2})]  # missing C2
    allocs = [
        Allocation(community_id="C1", quantity_kg=0.0),
        Allocation(community_id="C2", quantity_kg=0.0),
    ]
    with pytest.raises(PlanVerificationError) as exc_info:
        evaluate_plan(req, "optimized", allocs, [], scenarios=bad_holdout)
    assert any("H_BAD" in v and "C2" in v for v in exc_info.value.violations)


def test_verify_detects_tampered_plan_metrics_with_valid_physical_flows() -> None:
    req = _make_request(
        communities=[
            _make_community("C1", daily_demand_kg=10.0),
            _make_community("C2", daily_demand_kg=10.0),
        ],
        roads=[
            _make_road("R1", "WH_1", "C1", dispatch_capacity_kg=100.0),
            _make_road("R2", "WH_1", "C2", dispatch_capacity_kg=100.0),
        ],
        scenarios=[
            _make_scenario("S1", 0.4, {"C1": 4, "C2": 2}),
            _make_scenario("S2", 0.6, {"C1": 5, "C2": 5}),
        ],
    )
    valid_plan = evaluate_plan(
        req,
        strategy="optimized",
        allocations=[
            Allocation(community_id="C1", quantity_kg=20.0),
            Allocation(community_id="C2", quantity_kg=10.0),
        ],
        flows=[
            Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=20.0),
            Flow(road_id="R2", from_id="WH_1", to_id="C2", quantity_kg=10.0),
        ],
    )
    assert verify_plan_feasibility(req, valid_plan, {"C1", "C2"}, check_alpha=False) == []

    # 1. Tampered weighted_unmet_kg
    tampered_weighted = valid_plan.model_copy(
        update={"weighted_unmet_kg": valid_plan.weighted_unmet_kg + 1.0}
    )
    v_w = verify_plan_feasibility(req, tampered_weighted, {"C1", "C2"}, check_alpha=False)
    assert any("weighted_unmet_kg mismatch" in v for v in v_w)

    # 2. Tampered worst_unmet_kg
    tampered_worst = valid_plan.model_copy(
        update={"worst_unmet_kg": valid_plan.worst_unmet_kg + 1.0}
    )
    v_wst = verify_plan_feasibility(req, tampered_worst, {"C1", "C2"}, check_alpha=False)
    assert any("worst_unmet_kg mismatch" in v for v in v_wst)

    # 3. Tampered minimum_coverage_ratio
    tampered_min_cov = valid_plan.model_copy(update={"minimum_coverage_ratio": 0.99})
    v_mc = verify_plan_feasibility(req, tampered_min_cov, {"C1", "C2"}, check_alpha=False)
    assert any("minimum_coverage_ratio mismatch" in v for v in v_mc)

    # 4. Tampered CommunityOutcome (unmet_kg)
    bad_comm_outcomes = list(valid_plan.outcomes[0].communities)
    bad_comm_outcomes[0] = bad_comm_outcomes[0].model_copy(
        update={"unmet_kg": bad_comm_outcomes[0].unmet_kg + 5.0}
    )
    tampered_comm = valid_plan.model_copy(
        update={
            "outcomes": [
                valid_plan.outcomes[0].model_copy(update={"communities": bad_comm_outcomes}),
                valid_plan.outcomes[1],
            ]
        }
    )
    v_co = verify_plan_feasibility(req, tampered_comm, {"C1", "C2"}, check_alpha=False)
    assert any("unmet_kg mismatch" in v for v in v_co)

    # 5. Tampered ScenarioOutcome.total_unmet_kg
    tampered_scen_tot = valid_plan.model_copy(
        update={
            "outcomes": [
                valid_plan.outcomes[0].model_copy(
                    update={"total_unmet_kg": valid_plan.outcomes[0].total_unmet_kg + 3.0}
                ),
                valid_plan.outcomes[1],
            ]
        }
    )
    v_st = verify_plan_feasibility(req, tampered_scen_tot, {"C1", "C2"}, check_alpha=False)
    assert any("total_unmet_kg mismatch" in v for v in v_st)

    # 6. Tampered ScenarioOutcome ordering
    tampered_order = valid_plan.model_copy(
        update={"outcomes": [valid_plan.outcomes[1], valid_plan.outcomes[0]]}
    )
    v_ord = verify_plan_feasibility(req, tampered_order, {"C1", "C2"}, check_alpha=False)
    assert any("Scenario order/ID mismatch" in v for v in v_ord)


def test_flow_adversarial_reversed_direction_and_over_capacity_after_netting() -> None:
    req = _make_request(
        communities=[_make_community("C1", storage_capacity_kg=200.0)],
        roads=[_make_road("R1", "WH_1", "C1", dispatch_capacity_kg=100.0)],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 3})],
        available_stock_kg=200.0,
        dispatch_capacity_kg=200.0,
    )

    # Reversed-direction flow with valid magnitude (20.0 from C1 -> WH_1 while alloc=20.0)
    with pytest.raises(PlanVerificationError) as exc_rev:
        evaluate_plan(
            req,
            strategy="optimized",
            allocations=[Allocation(community_id="C1", quantity_kg=20.0)],
            flows=[Flow(road_id="R1", from_id="C1", to_id="WH_1", quantity_kg=20.0)],
        )
    assert any("Warehouse" in v for v in exc_rev.value.violations)
    assert any("Community 'C1' net inflow" in v for v in exc_rev.value.violations)

    # Bidirectional raw flow whose net (120 - 10 = 110) exceeds road capacity (100)
    raw_over = RawSolution(
        strategy="optimized",
        allocations_by_id={"C1": 110.0},
        raw_edge_flows={"R1": ("WH_1", "C1", 120.0, 10.0)},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(PlanVerificationError) as exc_over:
        materialize_and_verify_plan(req, raw_over, {"C1"}, check_alpha=False)
    assert any("exceeds capacity" in v for v in exc_over.value.violations)


def test_expected_objectives_rejects_non_finite_values() -> None:
    req = _make_request(
        communities=[_make_community("C1")],
        roads=[_make_road("R1", "WH_1", "C1")],
        scenarios=[_make_scenario("S1", 1.0, {"C1": 1})],
    )
    plan = evaluate_plan(
        req,
        strategy="optimized",
        allocations=[Allocation(community_id="C1", quantity_kg=10.0)],
        flows=[Flow(road_id="R1", from_id="WH_1", to_id="C1", quantity_kg=10.0)],
    )
    for bad_val in (float("nan"), float("inf"), float("-inf")):
        violations = verify_plan_feasibility(
            req,
            plan,
            {"C1"},
            check_alpha=False,
            expected_objectives={"weighted_unmet_kg": bad_val},
        )
        assert any("Non-finite expected objective" in v for v in violations)
