"""Unit and integration tests for WP06-B iterative water-filling baselines and operator feasibility."""

from __future__ import annotations

import copy
import math
from types import SimpleNamespace
from time import monotonic
from unittest.mock import patch

import numpy as np
import pytest
from scipy.optimize import OptimizeResult

from contracts.python import (
    Allocation,
    Community,
    OptimizationRequest,
    Road,
    Scenario,
    Source,
)
from contracts.python.engine_types import RawSolution
from tools.engine.baselines import (
    OperatorInfeasibleError,
    SolverTimeoutError,
    generate_baseline_raws,
    iterative_water_filling,
    validate_and_solve_operator_raw,
)
from tools.engine.evaluator import (
    PlanVerificationError,
    materialize_and_verify_plan,
    verify_plan_feasibility,
)
from tools.engine.graph import build_dispatch_graph, build_physical_flow_system


def _src(kind: str = "synthetic", ref: str = "test-seed") -> Source:
    return Source(kind=kind, reference=ref, as_of="2026-12-17T00:00:00Z")


def _comm(
    cid: str,
    *,
    population: int = 100,
    daily_demand_kg: float = 10.0,
    current_stock_kg: float = 0.0,
    storage_capacity_kg: float = 1000.0,
) -> Community:
    return Community(
        id=cid,
        name=f"Village {cid}",
        latitude=33.5,
        longitude=76.8,
        population=population,
        daily_demand_kg=daily_demand_kg,
        current_stock_kg=current_stock_kg,
        storage_capacity_kg=storage_capacity_kg,
        geography_source=_src(),
        population_source=_src("historical", "census-2011"),
        operational_source=_src("operator", "test-op"),
    )


def _road(
    rid: str,
    from_id: str,
    to_id: str,
    *,
    distance_km: float = 10.0,
    dispatch_capacity_kg: float = 1000.0,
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
        operational_source=_src("operator", "test-road"),
    )


def _scenario(
    sid: str,
    isolation_days: dict[str, int],
    weight: float = 1.0,
) -> Scenario:
    return Scenario(
        id=sid,
        label=f"Scenario {sid}",
        weight=weight,
        isolation_days_by_community=isolation_days,
        post_dispatch_closed_road_ids=[],
        source=_src("forecast", "test-scenario"),
    )


def _make_request(
    *,
    communities: list[Community],
    roads: list[Road],
    scenarios: list[Scenario],
    junction_ids: list[str] | None = None,
    available_stock_kg: float = 500.0,
    dispatch_capacity_kg: float = 500.0,
    minimum_coverage_target: float = 0.0,
    baseline_allocations: list[Allocation] | None = None,
) -> OptimizationRequest:
    return OptimizationRequest(
        schema_version="0.1",
        warehouse_id="W1",
        warehouse_operational_source=_src("operator", "wh-test"),
        available_stock_kg=available_stock_kg,
        dispatch_capacity_kg=dispatch_capacity_kg,
        dispatch_window_days=3,
        planning_horizon_days=30,
        minimum_coverage_target=minimum_coverage_target,
        communities=communities,
        junction_ids=junction_ids or [],
        roads=roads,
        scenarios=scenarios,
        baseline_allocations=baseline_allocations,
        weather_snapshot_id=None,
    )


# ---------------------------------------------------------------------------
# A. Operator validation & feasibility LP
# ---------------------------------------------------------------------------


def test_operator_valid_allocations_exact_and_materialized() -> None:
    req = _make_request(
        communities=[_comm("C1", storage_capacity_kg=100.0), _comm("C2", storage_capacity_kg=100.0)],
        roads=[_road("R1", "W1", "C1", distance_km=5.0, dispatch_capacity_kg=100.0),
               _road("R2", "W1", "C2", distance_km=12.0, dispatch_capacity_kg=100.0)],
        scenarios=[_scenario("S1", {"C1": 10, "C2": 10})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    op_allocs = [
        Allocation(community_id="C2", quantity_kg=40.0),
        Allocation(community_id="C1", quantity_kg=60.0),
    ]
    raw = validate_and_solve_operator_raw(net, system, op_allocs, monotonic() + 10.0)
    assert raw.strategy == "operator"
    assert raw.solver_status == "optimal"
    assert raw.allocations_by_id == {"C1": 60.0, "C2": 40.0}
    assert raw.objective_values["total_allocated_kg"] == pytest.approx(100.0)
    assert raw.objective_values["total_distance_kg"] == pytest.approx(60.0 * 5.0 + 40.0 * 12.0)

    plan = materialize_and_verify_plan(req, raw, net.reachable_community_ids, check_alpha=False)
    assert plan.strategy == "operator"
    assert {a.community_id: a.quantity_kg for a in plan.allocations} == {"C1": 60.0, "C2": 40.0}


def test_operator_structural_validation_errors() -> None:
    req = _make_request(
        communities=[_comm("C1"), _comm("C2")],
        roads=[_road("R1", "W1", "C1"), _road("R2", "W1", "C2")],
        scenarios=[_scenario("S1", {"C1": 5, "C2": 5})],
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    deadline = monotonic() + 10.0

    # Missing community
    with pytest.raises(OperatorInfeasibleError) as exc_missing:
        validate_and_solve_operator_raw(net, system, [Allocation(community_id="C1", quantity_kg=10.0)], deadline)
    assert any("Missing" in d for d in exc_missing.value.details)

    # Duplicate community
    with pytest.raises(OperatorInfeasibleError) as exc_dup:
        validate_and_solve_operator_raw(
            net,
            system,
            [
                Allocation(community_id="C1", quantity_kg=10.0),
                Allocation(community_id="C1", quantity_kg=20.0),
                Allocation(community_id="C2", quantity_kg=10.0),
            ],
            deadline,
        )
    assert any("Duplicate" in d for d in exc_dup.value.details)

    # Unknown community
    with pytest.raises(OperatorInfeasibleError) as exc_unk:
        validate_and_solve_operator_raw(
            net,
            system,
            [
                Allocation(community_id="C1", quantity_kg=10.0),
                Allocation(community_id="C2", quantity_kg=10.0),
                Allocation(community_id="C_UNKNOWN", quantity_kg=5.0),
            ],
            deadline,
        )
    assert any("Unknown" in d for d in exc_unk.value.details)

    # Negative allocation (using SimpleNamespace to bypass Pydantic ge=0)
    with pytest.raises(OperatorInfeasibleError) as exc_neg:
        validate_and_solve_operator_raw(
            net,
            system,
            [
                SimpleNamespace(community_id="C1", quantity_kg=-1.0),  # type: ignore[list-item]
                Allocation(community_id="C2", quantity_kg=10.0),
            ],
            deadline,
        )
    assert any("Negative" in d for d in exc_neg.value.details)

    # Non-finite allocation (NaN / Inf)
    for bad_val in (float("nan"), float("inf")):
        with pytest.raises(OperatorInfeasibleError) as exc_nf:
            validate_and_solve_operator_raw(
                net,
                system,
                [
                    SimpleNamespace(community_id="C1", quantity_kg=bad_val),  # type: ignore[list-item]
                    Allocation(community_id="C2", quantity_kg=10.0),
                ],
                deadline,
            )
        assert any("Non-finite" in d for d in exc_nf.value.details)


def test_operator_unreachable_storage_and_budget_violations() -> None:
    req = _make_request(
        communities=[
            _comm("C1", current_stock_kg=20.0, storage_capacity_kg=50.0),
            _comm("C2", current_stock_kg=0.0, storage_capacity_kg=100.0),
        ],
        roads=[_road("R1", "W1", "C1", dispatch_capacity_kg=100.0)],
        scenarios=[_scenario("S1", {"C1": 5, "C2": 5})],
        available_stock_kg=40.0,
        dispatch_capacity_kg=40.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    deadline = monotonic() + 10.0

    # Unreachable positive allocation
    with pytest.raises(OperatorInfeasibleError) as exc_unreach:
        validate_and_solve_operator_raw(
            net,
            system,
            [Allocation(community_id="C1", quantity_kg=10.0), Allocation(community_id="C2", quantity_kg=5.0)],
            deadline,
        )
    assert any("Unreachable" in d for d in exc_unreach.value.details)

    # Storage violation (headroom is 30 kg, try 35 kg)
    with pytest.raises(OperatorInfeasibleError) as exc_store:
        validate_and_solve_operator_raw(
            net,
            system,
            [Allocation(community_id="C1", quantity_kg=35.0), Allocation(community_id="C2", quantity_kg=0.0)],
            deadline,
        )
    assert any("storage headroom" in d for d in exc_store.value.details)

    # Global budget violation (budget 40 kg, headroom C1=30 + make C2 reachable with 20 -> 50 > 40)
    req2 = _make_request(
        communities=[
            _comm("C1", storage_capacity_kg=100.0),
            _comm("C2", storage_capacity_kg=100.0),
        ],
        roads=[_road("R1", "W1", "C1", dispatch_capacity_kg=100.0),
               _road("R2", "W1", "C2", dispatch_capacity_kg=100.0)],
        scenarios=[_scenario("S1", {"C1": 5, "C2": 5})],
        available_stock_kg=40.0,
        dispatch_capacity_kg=40.0,
    )
    net2 = build_dispatch_graph(req2)
    sys2 = build_physical_flow_system(net2)
    with pytest.raises(OperatorInfeasibleError) as exc_bud:
        validate_and_solve_operator_raw(
            net2,
            sys2,
            [Allocation(community_id="C1", quantity_kg=25.0), Allocation(community_id="C2", quantity_kg=25.0)],
            deadline,
        )
    assert any("dispatch budget" in d for d in exc_bud.value.details)


def test_operator_physically_unroutable_and_shared_road_capacity() -> None:
    # Shared trunk W1 -> J1 cap=40, J1 -> C1 cap=30, J1 -> C2 cap=30.
    # Total budget=100, storage=100 each, but trunk only carries 40.
    req = _make_request(
        communities=[_comm("C1"), _comm("C2")],
        junction_ids=["J1"],
        roads=[
            _road("R_TRUNK", "W1", "J1", dispatch_capacity_kg=40.0),
            _road("R_C1", "J1", "C1", dispatch_capacity_kg=30.0),
            _road("R_C2", "J1", "C2", dispatch_capacity_kg=30.0),
        ],
        scenarios=[_scenario("S1", {"C1": 10, "C2": 10})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    deadline = monotonic() + 10.0

    # Aggregate 50 <= 100, each <= 30, but 25 + 25 = 50 > trunk 40 -> LP infeasible!
    with pytest.raises(OperatorInfeasibleError) as exc_route:
        validate_and_solve_operator_raw(
            net,
            system,
            [Allocation(community_id="C1", quantity_kg=25.0), Allocation(community_id="C2", quantity_kg=25.0)],
            deadline,
        )
    assert any("unroutable" in d for d in exc_route.value.details)

    # 20 + 20 = 40 <= trunk 40 -> feasible!
    raw = validate_and_solve_operator_raw(
        net,
        system,
        [Allocation(community_id="C1", quantity_kg=20.0), Allocation(community_id="C2", quantity_kg=20.0)],
        deadline,
    )
    assert raw.solver_status == "optimal"
    plan = materialize_and_verify_plan(req, raw, net.reachable_community_ids, check_alpha=False)
    assert plan.allocations[0].quantity_kg == 20.0


def test_operator_deadline_timeout_and_numerical_failure() -> None:
    req = _make_request(
        communities=[_comm("C1")],
        roads=[_road("R1", "W1", "C1")],
        scenarios=[_scenario("S1", {"C1": 5})],
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    allocs = [Allocation(community_id="C1", quantity_kg=10.0)]

    # Expired deadline before LP
    with pytest.raises(SolverTimeoutError):
        validate_and_solve_operator_raw(net, system, allocs, monotonic() - 0.1)

    # HiGHS status == 1 -> SolverTimeoutError
    with patch(
        "tools.engine.baselines._run_highs",
        return_value=OptimizeResult(status=1, success=False, message="Time limit reached"),
    ):
        with pytest.raises(SolverTimeoutError):
            validate_and_solve_operator_raw(net, system, allocs, monotonic() + 10.0)

    # HiGHS status == 4 (numerical difficulties) -> RuntimeError, NOT OperatorInfeasibleError
    with patch(
        "tools.engine.baselines._run_highs",
        return_value=OptimizeResult(status=4, success=False, message="Numerical failure"),
    ):
        with pytest.raises(RuntimeError):
            validate_and_solve_operator_raw(net, system, allocs, monotonic() + 10.0)


# ---------------------------------------------------------------------------
# B, C, D. Population, Equal, and Gap baselines
# ---------------------------------------------------------------------------


def test_population_baseline_proportional_and_caps() -> None:
    req = _make_request(
        communities=[
            _comm("C1", population=300, daily_demand_kg=10.0, storage_capacity_kg=500.0),
            _comm("C2", population=100, daily_demand_kg=10.0, storage_capacity_kg=500.0),
            _comm("C3", population=500, daily_demand_kg=10.0, storage_capacity_kg=500.0),  # unreachable
        ],
        roads=[
            _road("R1", "W1", "C1", dispatch_capacity_kg=500.0),
            _road("R2", "W1", "C2", dispatch_capacity_kg=500.0),
        ],
        scenarios=[_scenario("S1", {"C1": 30, "C2": 30, "C3": 30})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    raws = generate_baseline_raws(net, system, None, monotonic() + 10.0)
    pop_raw = next(r for r in raws if r.strategy == "population")
    assert pop_raw.allocations_by_id["C1"] == pytest.approx(75.0)
    assert pop_raw.allocations_by_id["C2"] == pytest.approx(25.0)
    assert pop_raw.allocations_by_id["C3"] == 0.0


def test_equal_baseline_unequal_storage_and_redistribution() -> None:
    req = _make_request(
        communities=[
            _comm("C1", storage_capacity_kg=20.0),
            _comm("C2", storage_capacity_kg=100.0),
            _comm("C3", storage_capacity_kg=100.0),
        ],
        roads=[
            _road("R1", "W1", "C1", dispatch_capacity_kg=200.0),
            _road("R2", "W1", "C2", dispatch_capacity_kg=200.0),
            _road("R3", "W1", "C3", dispatch_capacity_kg=200.0),
        ],
        scenarios=[_scenario("S1", {"C1": 20, "C2": 20, "C3": 20})],
        available_stock_kg=90.0,
        dispatch_capacity_kg=90.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    raws = generate_baseline_raws(net, system, None, monotonic() + 10.0)
    eq_raw = next(r for r in raws if r.strategy == "equal")
    # Round 1: 30 each -> C1 capped at 20, remaining 70 split between C2, C3 -> 35 each.
    assert eq_raw.allocations_by_id["C1"] == pytest.approx(20.0)
    assert eq_raw.allocations_by_id["C2"] == pytest.approx(35.0)
    assert eq_raw.allocations_by_id["C3"] == pytest.approx(35.0)


def test_gap_baseline_proportional_zero_negative_and_no_fallback() -> None:
    # C1: demand=10*10=100, stock=40 -> gap=60
    # C2: demand=10*10=100, stock=80 -> gap=20
    # C3: demand=10*10=100, stock=120 -> negative gap clamped to 0
    # Budget=40 -> C1 gets 30, C2 gets 10, C3 gets 0.
    req = _make_request(
        communities=[
            _comm("C1", daily_demand_kg=10.0, current_stock_kg=40.0, storage_capacity_kg=200.0),
            _comm("C2", daily_demand_kg=10.0, current_stock_kg=80.0, storage_capacity_kg=200.0),
            _comm("C3", daily_demand_kg=10.0, current_stock_kg=120.0, storage_capacity_kg=200.0),
        ],
        roads=[
            _road("R1", "W1", "C1", dispatch_capacity_kg=200.0),
            _road("R2", "W1", "C2", dispatch_capacity_kg=200.0),
            _road("R3", "W1", "C3", dispatch_capacity_kg=200.0),
        ],
        scenarios=[_scenario("S1", {"C1": 10, "C2": 10, "C3": 10})],
        available_stock_kg=40.0,
        dispatch_capacity_kg=40.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    raws = generate_baseline_raws(net, system, None, monotonic() + 10.0)
    gap_raw = next(r for r in raws if r.strategy == "gap")
    assert gap_raw.allocations_by_id["C1"] == pytest.approx(30.0)
    assert gap_raw.allocations_by_id["C2"] == pytest.approx(10.0)
    assert gap_raw.allocations_by_id["C3"] == pytest.approx(0.0)

    # All zero gaps -> no fallback to population/equal, unused stock preserved with warning
    req_zero_gap = _make_request(
        communities=[
            _comm("C1", daily_demand_kg=10.0, current_stock_kg=100.0, storage_capacity_kg=200.0),
            _comm("C2", daily_demand_kg=10.0, current_stock_kg=100.0, storage_capacity_kg=200.0),
        ],
        roads=[
            _road("R1", "W1", "C1", dispatch_capacity_kg=200.0),
            _road("R2", "W1", "C2", dispatch_capacity_kg=200.0),
        ],
        scenarios=[_scenario("S1", {"C1": 5, "C2": 5})],
        available_stock_kg=50.0,
        dispatch_capacity_kg=50.0,
    )
    net_zg = build_dispatch_graph(req_zero_gap)
    sys_zg = build_physical_flow_system(net_zg)
    raws_zg = generate_baseline_raws(net_zg, sys_zg, None, monotonic() + 10.0)
    gap_zg = next(r for r in raws_zg if r.strategy == "gap")
    assert gap_zg.allocations_by_id == {"C1": 0.0, "C2": 0.0}
    assert gap_zg.raw_edge_flows == {}
    assert any("unused" in w.lower() for w in gap_zg.warnings)


# ---------------------------------------------------------------------------
# E. ADR 013 Iterative Water-Filling unit tests
# ---------------------------------------------------------------------------


def test_water_filling_cases_and_bounds() -> None:
    # 1. Single community
    res1 = iterative_water_filling(
        ("C1",), frozenset({"C1"}), 100.0, {"C1": 5.0}, {"C1": 60.0}
    )
    assert res1 == {"C1": 60.0}

    # 2. Multiple rounds (3 communities, 3 rounds of capping)
    # Budget = 100. Weights = {C1: 1, C2: 1, C3: 2}.
    # Round 1: shares (25, 25, 50). C1 cap=10 (capped), remaining=90.
    # Round 2: active {C2:1, C3:2}, shares (30, 60). C2 cap=20 (capped), remaining=70.
    # Round 3: active {C3:2}, share 70, C3 cap=100 -> C3 gets 70.
    res_multi = iterative_water_filling(
        ("C3", "C1", "C2"),
        frozenset({"C1", "C2", "C3"}),
        100.0,
        {"C1": 1.0, "C2": 1.0, "C3": 2.0},
        {"C1": 10.0, "C2": 20.0, "C3": 100.0},
    )
    assert list(res_multi.keys()) == ["C1", "C2", "C3"]
    assert res_multi["C1"] == pytest.approx(10.0)
    assert res_multi["C2"] == pytest.approx(20.0)
    assert res_multi["C3"] == pytest.approx(70.0)

    # 3. All communities saturated -> unused stock
    res_sat = iterative_water_filling(
        ("C1", "C2"),
        frozenset({"C1", "C2"}),
        100.0,
        {"C1": 1.0, "C2": 1.0},
        {"C1": 15.0, "C2": 25.0},
    )
    assert res_sat == {"C1": 15.0, "C2": 25.0}

    # 4. Zero weights -> 0.0
    res_zw = iterative_water_filling(
        ("C1", "C2"),
        frozenset({"C1", "C2"}),
        100.0,
        {"C1": 0.0, "C2": 0.0},
        {"C1": 50.0, "C2": 50.0},
    )
    assert res_zw == {"C1": 0.0, "C2": 0.0}

    # 5. Floating-point boundary case: exact tie and tiny weights
    res_fp = iterative_water_filling(
        ("C1", "C2"),
        frozenset({"C1", "C2"}),
        0.3,
        {"C1": 1e-12, "C2": 2e-12},
        {"C1": 0.1, "C2": 0.5},
    )
    assert res_fp["C1"] == pytest.approx(0.1)
    assert res_fp["C2"] == pytest.approx(0.2)


# ---------------------------------------------------------------------------
# F. Physical routing & G. Integration with WP06-A
# ---------------------------------------------------------------------------


def test_physical_routing_parallel_roads_bottleneck_closed_and_empty_roads() -> None:
    # Parallel roads between W1 and C1 (R_LONG=20km, R_SHORT=5km) + closed road R_CLOSED
    req = _make_request(
        communities=[
            _comm("C1", storage_capacity_kg=200.0),
            _comm("C2", storage_capacity_kg=200.0),  # disconnected because R_CLOSED is closed
        ],
        roads=[
            _road("R_LONG", "W1", "C1", distance_km=20.0, dispatch_capacity_kg=200.0),
            _road("R_SHORT", "W1", "C1", distance_km=5.0, dispatch_capacity_kg=60.0),
            _road("R_CLOSED", "W1", "C2", distance_km=3.0, dispatch_capacity_kg=200.0, dispatch_open=False),
        ],
        scenarios=[_scenario("S1", {"C1": 20, "C2": 20})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    raws = generate_baseline_raws(net, system, None, monotonic() + 10.0)

    for raw in raws:
        plan = materialize_and_verify_plan(req, raw, net.reachable_community_ids, check_alpha=False)
        alloc_map = {a.community_id: a.quantity_kg for a in plan.allocations}
        assert alloc_map["C1"] == pytest.approx(100.0, abs=1e-6)
        assert alloc_map["C2"] == 0.0
        flow_by_rid = {f.road_id: f.quantity_kg for f in plan.flows}
        assert "R_CLOSED" not in flow_by_rid
        # Shortest road R_SHORT should be saturated at 60.0, remainder ~40.0 on R_LONG
        assert flow_by_rid["R_SHORT"] == pytest.approx(60.0, abs=1e-6)
        assert flow_by_rid["R_LONG"] == pytest.approx(40.0, abs=1e-6)

    # Empty roads -> all allocations 0.0, empty flows, valid materialization
    req_empty = _make_request(
        communities=[_comm("C1")],
        roads=[],
        scenarios=[_scenario("S1", {"C1": 5})],
        available_stock_kg=50.0,
        dispatch_capacity_kg=50.0,
    )
    net_empty = build_dispatch_graph(req_empty)
    sys_empty = build_physical_flow_system(net_empty)
    raws_empty = generate_baseline_raws(net_empty, sys_empty, None, monotonic() + 10.0)
    for raw in raws_empty:
        plan = materialize_and_verify_plan(req_empty, raw, net_empty.reachable_community_ids, check_alpha=False)
        assert plan.allocations[0].quantity_kg == 0.0
        assert plan.flows == []


def test_bottleneck_l1_projection_and_unused_stock_warning() -> None:
    # Budget = 100, C1 & C2 storage=100, road to C1 capped at 30, road to C2 capped at 30.
    req = _make_request(
        communities=[_comm("C1", storage_capacity_kg=100.0), _comm("C2", storage_capacity_kg=100.0)],
        roads=[
            _road("R1", "W1", "C1", dispatch_capacity_kg=30.0),
            _road("R2", "W1", "C2", dispatch_capacity_kg=30.0),
        ],
        scenarios=[_scenario("S1", {"C1": 20, "C2": 20})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    raws = generate_baseline_raws(net, system, None, monotonic() + 10.0)
    for raw in raws:
        plan = materialize_and_verify_plan(req, raw, net.reachable_community_ids, check_alpha=False)
        assert sum(a.quantity_kg for a in plan.allocations) == pytest.approx(60.0)
        assert raw.objective_values["l1_deviation_kg"] == pytest.approx(40.0)
        assert any("unused" in w.lower() for w in raw.warnings)


def test_end_to_end_integration_presolved_operator_and_no_mutation() -> None:
    op_allocs = [
        Allocation(community_id="C1", quantity_kg=20.0),
        Allocation(community_id="C2", quantity_kg=30.0),
    ]
    req = _make_request(
        communities=[
            _comm("C1", population=300, daily_demand_kg=10.0, storage_capacity_kg=200.0),
            _comm("C2", population=100, daily_demand_kg=10.0, storage_capacity_kg=200.0),
        ],
        roads=[
            _road("R1", "W1", "C1", distance_km=5.0, dispatch_capacity_kg=200.0),
            _road("R2", "W1", "C2", distance_km=10.0, dispatch_capacity_kg=200.0),
        ],
        scenarios=[
            _scenario("S1", {"C1": 10, "C2": 10}, weight=0.6),
            _scenario("S2", {"C1": 20, "C2": 15}, weight=0.4),
        ],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
        minimum_coverage_target=0.95,  # Baselines need not satisfy hard alpha
        baseline_allocations=op_allocs,
    )
    req_snapshot = copy.deepcopy(req)
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    deadline = monotonic() + 10.0

    pre_op = validate_and_solve_operator_raw(net, system, op_allocs, deadline)

    # Ensure pre_solved_operator_raw is reused without calling validate_and_solve_operator_raw again
    with patch(
        "tools.engine.baselines.validate_and_solve_operator_raw",
        side_effect=AssertionError("Should not re-solve operator LP"),
    ):
        raws = generate_baseline_raws(
            net=net,
            system=system,
            operator_allocations=op_allocs,
            deadline=deadline,
            pre_solved_operator_raw=pre_op,
        )

    assert [r.strategy for r in raws] == ["operator", "population", "equal", "gap"]
    for raw in raws:
        plan = materialize_and_verify_plan(
            req, raw, net.reachable_community_ids, check_alpha=False
        )
        violations = verify_plan_feasibility(
            req,
            plan,
            net.reachable_community_ids,
            check_alpha=False,
            expected_objectives=raw.objective_values,
        )
        assert violations == []

    # Verify request and operator allocations were not mutated
    assert req == req_snapshot
    assert op_allocs[0].quantity_kg == 20.0
    assert op_allocs[1].quantity_kg == 30.0

    # Invalid raw flow rejected by evaluator
    bad_raw = RawSolution(
        strategy="equal",
        allocations_by_id={"C1": 50.0, "C2": 50.0},
        raw_edge_flows={"R_BAD": ("W1", "C1", 50.0, 0.0)},
        solver_status="optimal",
        objective_values={"total_allocated_kg": 100.0, "total_distance_kg": 250.0},
    )
    with pytest.raises(PlanVerificationError):
        materialize_and_verify_plan(req, bad_raw, net.reachable_community_ids, check_alpha=False)

    # Mismatched pre_solved_operator_raw is rejected
    bad_pre = RawSolution(
        strategy="equal",
        allocations_by_id={"C1": 20.0, "C2": 30.0},
        raw_edge_flows={},
        solver_status="optimal",
        objective_values={},
    )
    with pytest.raises(ValueError, match="strategy"):
        generate_baseline_raws(
            net=net,
            system=system,
            operator_allocations=op_allocs,
            deadline=deadline,
            pre_solved_operator_raw=bad_pre,
        )


def test_shared_deadline_and_zero_eligible_communities() -> None:
    req = _make_request(
        communities=[
            _comm("C1", current_stock_kg=100.0, storage_capacity_kg=100.0),
            _comm("C2", current_stock_kg=100.0, storage_capacity_kg=100.0),
        ],
        roads=[
            _road("R1", "W1", "C1"),
            _road("R2", "W1", "C2"),
        ],
        scenarios=[_scenario("S1", {"C1": 5, "C2": 5})],
        available_stock_kg=50.0,
        dispatch_capacity_kg=50.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    raws = generate_baseline_raws(net, system, None, monotonic() + 10.0)
    for raw in raws:
        assert raw.allocations_by_id == {"C1": 0.0, "C2": 0.0}
        assert raw.raw_edge_flows == {}
        assert any("unused" in w.lower() for w in raw.warnings)

    # Expired deadline when LP is needed raises SolverTimeoutError
    req_lp = _make_request(
        communities=[_comm("C1", storage_capacity_kg=100.0)],
        roads=[_road("R1", "W1", "C1", dispatch_capacity_kg=100.0)],
        scenarios=[_scenario("S1", {"C1": 10})],
        available_stock_kg=50.0,
        dispatch_capacity_kg=50.0,
    )
    net_lp = build_dispatch_graph(req_lp)
    sys_lp = build_physical_flow_system(net_lp)
    with pytest.raises(SolverTimeoutError):
        generate_baseline_raws(net_lp, sys_lp, None, monotonic() - 0.1)


def test_presolved_operator_flow_validation_hardening() -> None:
    op_allocs = [
        Allocation(community_id="C1", quantity_kg=20.0),
        Allocation(community_id="C2", quantity_kg=30.0),
    ]
    req = _make_request(
        communities=[_comm("C1", storage_capacity_kg=100.0), _comm("C2", storage_capacity_kg=100.0)],
        roads=[
            _road("R1", "W1", "C1", dispatch_capacity_kg=100.0),
            _road("R2", "W1", "C2", dispatch_capacity_kg=100.0),
            _road("R_CLOSED", "W1", "C1", dispatch_capacity_kg=100.0, dispatch_open=False),
        ],
        scenarios=[_scenario("S1", {"C1": 10, "C2": 10})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    deadline = monotonic() + 10.0

    def _make_pre(raw_flows: object) -> RawSolution:
        return RawSolution(
            strategy="operator",
            allocations_by_id={"C1": 20.0, "C2": 30.0},
            raw_edge_flows=raw_flows,  # type: ignore[arg-type]
            solver_status="optimal",
            objective_values={"total_allocated_kg": 50.0, "total_distance_kg": 500.0},
        )

    # 1. Fake / unknown road ID and closed road ID
    for bad_rid in ("FAKE_ROAD", "R_CLOSED"):
        with pytest.raises(ValueError, match="unknown or non-open road_id"):
            generate_baseline_raws(
                net, system, op_allocs, deadline, _make_pre({bad_rid: ("W1", "C1", 20.0, 0.0)})
            )

    # 2. Endpoint mismatch (reversed or wrong node)
    with pytest.raises(ValueError, match="endpoint mismatch"):
        generate_baseline_raws(
            net, system, op_allocs, deadline, _make_pre({"R1": ("C1", "W1", 20.0, 0.0)})
        )

    # 3. Negative flow
    for bad_flows in (("W1", "C1", -1.0, 0.0), ("W1", "C1", 20.0, -0.5)):
        with pytest.raises(ValueError, match="negative flow"):
            generate_baseline_raws(
                net, system, op_allocs, deadline, _make_pre({"R1": bad_flows})
            )

    # 4. NaN and Inf flow values
    for bad_val in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(ValueError, match="non-finite flow"):
            generate_baseline_raws(
                net, system, op_allocs, deadline, _make_pre({"R1": ("W1", "C1", bad_val, 0.0)})
            )

    # 5. Malformed flow tuples / container
    for bad_entry in (("W1", "C1", 20.0), ["W1", "C1", 20.0, 0.0]):
        with pytest.raises(ValueError, match="4-tuple"):
            generate_baseline_raws(
                net, system, op_allocs, deadline, _make_pre({"R1": bad_entry})
            )
    with pytest.raises(ValueError, match="must be a dict"):
        generate_baseline_raws(net, system, op_allocs, deadline, _make_pre([]))


def test_baseline_routing_highs_timeout_stage_a_and_stage_b() -> None:
    req = _make_request(
        communities=[_comm("C1", storage_capacity_kg=100.0)],
        roads=[_road("R1", "W1", "C1", dispatch_capacity_kg=100.0)],
        scenarios=[_scenario("S1", {"C1": 10})],
        available_stock_kg=50.0,
        dispatch_capacity_kg=50.0,
    )
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    deadline = monotonic() + 10.0

    # Stage A timeout (HiGHS status == 1)
    with patch(
        "tools.engine.baselines._run_highs",
        return_value=OptimizeResult(status=1, success=False, message="Time limit in Stage A"),
    ):
        with pytest.raises(SolverTimeoutError, match="Stage A"):
            generate_baseline_raws(net, system, None, deadline)

    # Stage B timeout (Stage A optimal, Stage B status == 1)
    # n_vars = n_base_vars (1 comm + 2 open-edge flows = 3) + 2*n_comm (2) = 5
    stage_a_ok = OptimizeResult(
        status=0,
        success=True,
        x=np.array([50.0, 50.0, 0.0, 0.0, 0.0], dtype=np.float64),
    )
    stage_b_timeout = OptimizeResult(status=1, success=False, message="Time limit in Stage B")
    with patch(
        "tools.engine.baselines._run_highs",
        side_effect=[stage_a_ok, stage_b_timeout],
    ):
        with pytest.raises(SolverTimeoutError, match="Stage B"):
            generate_baseline_raws(net, system, None, deadline)
