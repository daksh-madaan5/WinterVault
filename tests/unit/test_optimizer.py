"""Unit and integration tests for WinterVault deterministic optimizer (WP05)."""

from __future__ import annotations

import ast
import math
from pathlib import Path
from types import SimpleNamespace

import pytest

from contracts.python.engine_types import RawSolution, RawSolveOutcome
from contracts.python.models import (
    Community,
    OptimizationRequest,
    Road,
    Scenario,
    Source,
)
from tools.engine import optimizer
from tools.engine.evaluator import materialize_and_verify_plan
from tools.engine.graph import build_dispatch_graph, build_physical_flow_system
from tools.engine.optimizer import solve_max_feasible_coverage, solve_optimal_plan


def _src(kind: str = "operator", ref: str = "test-ref") -> Source:
    return Source(kind=kind, reference=ref, as_of="2026-12-17T00:00:00Z")


def _community(
    cid: str,
    *,
    demand: float = 10.0,
    stock: float = 0.0,
    storage: float = 100.0,
    population: int = 100,
) -> Community:
    return Community(
        id=cid,
        name=f"Community {cid}",
        latitude=33.5,
        longitude=76.8,
        population=population,
        daily_demand_kg=demand,
        current_stock_kg=stock,
        storage_capacity_kg=storage,
        geography_source=_src("historical", "osm"),
        population_source=_src("historical", "census"),
        operational_source=_src("operator", "field"),
    )


def _road(
    rid: str,
    u: str,
    v: str,
    *,
    dist: float = 10.0,
    cap: float = 100.0,
    open_: bool = True,
) -> Road:
    return Road(
        id=rid,
        from_id=u,
        to_id=v,
        distance_km=dist,
        dispatch_capacity_kg=cap,
        dispatch_open=open_,
        geography_source=_src("historical", "osm"),
        operational_source=_src("operator", "road-status"),
    )


def _scenario(
    sid: str,
    weight: float,
    iso_days: dict[str, int],
    post_closed: list[str] | None = None,
) -> Scenario:
    return Scenario(
        id=sid,
        label=f"Scenario {sid}",
        weight=weight,
        isolation_days_by_community=iso_days,
        post_dispatch_closed_road_ids=post_closed or [],
        source=_src("operator", "scenario-op"),
    )


def _request(
    *,
    communities: list[Community],
    roads: list[Road],
    scenarios: list[Scenario],
    junction_ids: list[str] | None = None,
    available_stock_kg: float = 100.0,
    dispatch_capacity_kg: float = 100.0,
    planning_horizon_days: int = 30,
    minimum_coverage_target: float = 0.0,
) -> OptimizationRequest:
    return OptimizationRequest(
        schema_version="0.1",
        warehouse_id="W1",
        warehouse_operational_source=_src("operator", "wh-stock"),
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


def _solve(req: OptimizationRequest, budget_s: float = 10.0) -> RawSolveOutcome:
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)
    return solve_optimal_plan(net, sys, deadline=optimizer.monotonic() + budget_s)


# ---------------------------------------------------------------------------
# A. Basic optimization
# ---------------------------------------------------------------------------


def test_basic_one_community_one_road_known_answer() -> None:
    req = _request(
        communities=[_community("C1", demand=10.0, stock=20.0, storage=100.0)],
        roads=[_road("R1", "W1", "C1", dist=12.0, cap=100.0)],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
        minimum_coverage_target=0.0,
    )
    outcome = _solve(req)
    assert outcome.status == "optimal"
    assert outcome.max_feasible_alpha is None
    assert outcome.raw_solution is not None
    raw = outcome.raw_solution
    assert raw.strategy == "optimized"
    assert raw.solver_status == "optimal"
    assert raw.allocations_by_id["C1"] == pytest.approx(30.0, abs=1e-6)
    assert raw.objective_values["weighted_unmet_kg"] == pytest.approx(0.0, abs=1e-6)
    assert raw.objective_values["total_allocated_kg"] == pytest.approx(30.0, abs=1e-6)
    assert raw.objective_values["total_distance_kg"] == pytest.approx(360.0, abs=1e-5)
    u_id, v_id, f_uv, f_vu = raw.raw_edge_flows["R1"]
    assert (u_id, v_id) == ("W1", "C1")
    assert f_uv == pytest.approx(30.0, abs=1e-6)
    assert f_vu == pytest.approx(0.0, abs=1e-7)


def test_basic_multiple_communities_and_scenarios() -> None:
    req = _request(
        communities=[
            _community("C1", demand=10.0, stock=0.0, storage=200.0),
            _community("C2", demand=20.0, stock=10.0, storage=200.0),
        ],
        roads=[
            _road("R1", "W1", "C1", dist=5.0, cap=200.0),
            _road("R2", "W1", "C2", dist=10.0, cap=200.0),
        ],
        scenarios=[
            _scenario("S1", 0.25, {"C1": 4, "C2": 3}),  # D: C1=40, C2=60
            _scenario("S2", 0.75, {"C1": 8, "C2": 5}),  # D: C1=80, C2=100
        ],
        available_stock_kg=120.0,
        dispatch_capacity_kg=120.0,
    )
    outcome = _solve(req)
    assert outcome.status == "optimal"
    raw = outcome.raw_solution
    assert raw is not None
    # Max demand across scenarios: C1 needs 80, C2 needs 90 (100 - 10). Budget = 120.
    # For x1 <= 40, marginal benefit is 1.0 (both S1 and S2). For x1 in [40, 80], marginal benefit is 0.75.
    # For x2 <= 50, marginal benefit is 1.0. For x2 in [50, 90], marginal benefit is 0.75.
    # So x1 >= 40, x2 >= 50 (total 90), remaining 30 goes to either (both 0.75/kg); Stage 3 prefers shorter R1 (dist=5 < 10) -> x1 = 70, x2 = 50!
    assert raw.allocations_by_id["C1"] == pytest.approx(70.0, abs=1e-6)
    assert raw.allocations_by_id["C2"] == pytest.approx(50.0, abs=1e-6)
    # Weighted unmet: S1: C1=0, C2=0; S2: C1=10, C2=40 -> 0.75 * 50 = 37.5
    assert raw.objective_values["weighted_unmet_kg"] == pytest.approx(37.5, abs=1e-6)
    assert raw.objective_values["total_allocated_kg"] == pytest.approx(120.0, abs=1e-6)
    assert raw.objective_values["total_distance_kg"] == pytest.approx(70.0 * 5.0 + 50.0 * 10.0, abs=1e-5)


# ---------------------------------------------------------------------------
# B. Lexicographic behavior
# ---------------------------------------------------------------------------


def test_lexicographic_stage2_no_surplus_and_zero_objective() -> None:
    # Already stocked >= demand -> Z1* = 0, Stage 2 forces x = 0 (no surplus shipping).
    req = _request(
        communities=[
            _community("C1", demand=10.0, stock=50.0, storage=200.0),
            _community("C2", demand=10.0, stock=0.0, storage=200.0),
        ],
        roads=[
            _road("R1", "W1", "C1", dist=5.0, cap=200.0),
            _road("R2", "W1", "C2", dist=5.0, cap=200.0),
        ],
        scenarios=[_scenario("S1", 1.0, {"C1": 3, "C2": 3})],  # D1=30 (stock=50), D2=30 (stock=0)
        available_stock_kg=200.0,
        dispatch_capacity_kg=200.0,
    )
    outcome = _solve(req)
    assert outcome.status == "optimal"
    raw = outcome.raw_solution
    assert raw is not None
    assert raw.objective_values["weighted_unmet_kg"] == pytest.approx(0.0, abs=1e-6)
    assert raw.allocations_by_id["C1"] == pytest.approx(0.0, abs=1e-6)
    assert raw.allocations_by_id["C2"] == pytest.approx(30.0, abs=1e-6)
    assert raw.objective_values["total_allocated_kg"] == pytest.approx(30.0, abs=1e-6)


def test_lexicographic_stage3_chooses_shortest_cycle_free_path() -> None:
    # Triangle W1-C1 (dist 100), W1-J1 (dist 5), J1-C1 (dist 5) -> shortest path is W1->J1->C1 (dist 10).
    req = _request(
        communities=[_community("C1", demand=10.0, stock=0.0, storage=100.0)],
        junction_ids=["J1"],
        roads=[
            _road("R_DIRECT", "W1", "C1", dist=100.0, cap=100.0),
            _road("R_WJ", "W1", "J1", dist=5.0, cap=100.0),
            _road("R_JC", "J1", "C1", dist=5.0, cap=100.0),
        ],
        scenarios=[_scenario("S1", 1.0, {"C1": 4})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )
    outcome = _solve(req)
    assert outcome.status == "optimal"
    raw = outcome.raw_solution
    assert raw is not None
    assert raw.allocations_by_id["C1"] == pytest.approx(40.0, abs=1e-6)
    assert raw.objective_values["total_distance_kg"] == pytest.approx(400.0, abs=1e-4)
    assert sum(raw.raw_edge_flows["R_DIRECT"][2:]) == pytest.approx(0.0, abs=1e-7)


# ---------------------------------------------------------------------------
# C. Physical limits & edge cases
# ---------------------------------------------------------------------------


def test_physical_limits_zero_budget_storage_cap_and_bottleneck() -> None:
    # Zero budget
    req_zero = _request(
        communities=[_community("C1", demand=10.0, stock=0.0, storage=100.0)],
        roads=[_road("R1", "W1", "C1", dist=5.0, cap=100.0)],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
        available_stock_kg=0.0,
        dispatch_capacity_kg=100.0,
    )
    out_zero = _solve(req_zero)
    assert out_zero.status == "optimal"
    assert out_zero.raw_solution is not None
    assert out_zero.raw_solution.allocations_by_id["C1"] == pytest.approx(0.0, abs=1e-7)
    assert out_zero.raw_solution.objective_values["weighted_unmet_kg"] == pytest.approx(50.0, abs=1e-7)

    # Storage cap binding (headroom = 25) and bottleneck (W1->J1 cap=40)
    req_bn = _request(
        communities=[
            _community("C1", demand=10.0, stock=75.0, storage=100.0),  # headroom 25, req 50
            _community("C2", demand=10.0, stock=0.0, storage=100.0),   # headroom 100, req 50
        ],
        junction_ids=["J1"],
        roads=[
            _road("R_TRUNK", "W1", "J1", dist=5.0, cap=40.0),
            _road("R_C1", "J1", "C1", dist=5.0, cap=50.0),
            _road("R_C2", "J1", "C2", dist=5.0, cap=50.0),
        ],
        scenarios=[_scenario("S1", 1.0, {"C1": 5, "C2": 5})],
        available_stock_kg=200.0,
        dispatch_capacity_kg=200.0,
    )
    out_bn = _solve(req_bn)
    assert out_bn.status == "optimal"
    raw = out_bn.raw_solution
    assert raw is not None
    assert raw.allocations_by_id["C1"] <= 25.0 + 1e-6
    assert raw.allocations_by_id["C1"] + raw.allocations_by_id["C2"] == pytest.approx(40.0, abs=1e-6)


def test_parallel_roads_and_closed_and_post_dispatch_roads() -> None:
    req = _request(
        communities=[_community("C1", demand=10.0, stock=0.0, storage=100.0)],
        roads=[
            _road("R_FAST", "W1", "C1", dist=5.0, cap=30.0, open_=True),
            _road("R_SLOW", "W1", "C1", dist=20.0, cap=50.0, open_=True),
            _road("R_CLOSED", "W1", "C1", dist=1.0, cap=100.0, open_=False),
        ],
        scenarios=[
            # post_dispatch_closed_road_ids must NOT block pre-isolation dispatch
            _scenario("S1", 1.0, {"C1": 5}, post_closed=["R_FAST", "R_SLOW"]),
        ],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )
    outcome = _solve(req)
    assert outcome.status == "optimal"
    raw = outcome.raw_solution
    assert raw is not None
    assert "R_CLOSED" not in raw.raw_edge_flows
    assert raw.allocations_by_id["C1"] == pytest.approx(50.0, abs=1e-6)
    # 30 on R_FAST (dist 5), 20 on R_SLOW (dist 20) -> 30*5 + 20*20 = 550
    assert raw.raw_edge_flows["R_FAST"][2] == pytest.approx(30.0, abs=1e-6)
    assert raw.raw_edge_flows["R_SLOW"][2] == pytest.approx(20.0, abs=1e-6)
    assert raw.objective_values["total_distance_kg"] == pytest.approx(550.0, abs=1e-4)


def test_empty_roads_and_unreachable_communities() -> None:
    req = _request(
        communities=[_community("C1", demand=10.0, stock=20.0, storage=100.0)],
        roads=[],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
        minimum_coverage_target=0.0,
    )
    outcome = _solve(req)
    assert outcome.status == "optimal"
    assert outcome.raw_solution is not None
    assert outcome.raw_solution.allocations_by_id["C1"] == pytest.approx(0.0, abs=1e-9)
    assert outcome.raw_solution.raw_edge_flows == {}
    assert outcome.raw_solution.objective_values["weighted_unmet_kg"] == pytest.approx(30.0, abs=1e-7)


def test_tiny_and_large_scale_adr012() -> None:
    # Tiny scale: 0.01 kg/day
    req_tiny = _request(
        communities=[_community("C1", demand=0.01, stock=0.0, storage=1.0)],
        roads=[_road("R1", "W1", "C1", dist=1.0, cap=1.0)],
        scenarios=[_scenario("S1", 1.0, {"C1": 1})],
        available_stock_kg=1.0,
        dispatch_capacity_kg=1.0,
        minimum_coverage_target=1.0,
    )
    out_tiny = _solve(req_tiny)
    assert out_tiny.status == "optimal"
    assert out_tiny.raw_solution is not None
    assert out_tiny.raw_solution.allocations_by_id["C1"] == pytest.approx(0.01, abs=1e-7)

    # Large scale: 1e7 kg/day * 90 days = 9e8 kg per community, 12 communities = 1.08e10 kg
    comms = [_community(f"C{i:02d}", demand=1e7, stock=0.0, storage=1e9) for i in range(1, 13)]
    roads = [_road(f"R{i:02d}", "W1", f"C{i:02d}", dist=10.0, cap=1e9) for i in range(1, 13)]
    iso = {f"C{i:02d}": 90 for i in range(1, 13)}
    req_large = _request(
        communities=comms,
        roads=roads,
        scenarios=[_scenario("S1", 1.0, iso)],
        available_stock_kg=0.0,
        dispatch_capacity_kg=0.0,
        planning_horizon_days=90,
    )
    out_large = _solve(req_large)
    assert out_large.status == "optimal"
    assert out_large.raw_solution is not None
    assert out_large.raw_solution.objective_values["weighted_unmet_kg"] == pytest.approx(1.08e10, rel=1e-9)


# ---------------------------------------------------------------------------
# D. Fairness & E. Diagnostic
# ---------------------------------------------------------------------------


def test_fairness_infeasible_and_diagnostic_alpha() -> None:
    # Unreachable community with stock=20, demand=10*5=50 -> max_feasible_alpha = 0.4
    req = _request(
        communities=[_community("C1", demand=10.0, stock=20.0, storage=100.0)],
        roads=[],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
        minimum_coverage_target=1.0,
    )
    outcome = _solve(req)
    assert outcome.status == "infeasible"
    assert outcome.raw_solution is None
    assert outcome.max_feasible_alpha == pytest.approx(0.4, abs=1e-7)


def test_diagnostic_alpha_at_zero_one_and_deadline_expired() -> None:
    req_zero = _request(
        communities=[_community("C1", demand=10.0, stock=0.0, storage=100.0)],
        roads=[],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
        minimum_coverage_target=0.5,
    )
    net0 = build_dispatch_graph(req_zero)
    sys0 = build_physical_flow_system(net0)
    assert solve_max_feasible_coverage(net0, sys0, optimizer.monotonic() + 5.0) == pytest.approx(0.0, abs=1e-8)
    # Expired deadline returns None
    assert solve_max_feasible_coverage(net0, sys0, optimizer.monotonic() - 0.1) is None

    # Feasible full coverage -> diagnostic alpha = 1.0
    req_one = _request(
        communities=[_community("C1", demand=10.0, stock=0.0, storage=100.0)],
        roads=[_road("R1", "W1", "C1", dist=5.0, cap=100.0)],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
    )
    net1 = build_dispatch_graph(req_one)
    sys1 = build_physical_flow_system(net1)
    assert solve_max_feasible_coverage(net1, sys1, optimizer.monotonic() + 5.0) == pytest.approx(1.0, abs=1e-8)


def test_diagnostic_solver_failure_returns_none_and_warning(monkeypatch: pytest.MonkeyPatch) -> None:
    req = _request(
        communities=[_community("C1", demand=10.0, stock=0.0, storage=100.0)],
        roads=[],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
        minimum_coverage_target=0.5,
    )
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)

    call_count = 0
    real_linprog = optimizer.linprog

    def _fake_linprog(*args, **kwargs):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return real_linprog(*args, **kwargs)
        return SimpleNamespace(status=4, success=False, message="numerical error", x=None)

    monkeypatch.setattr(optimizer, "linprog", _fake_linprog)
    outcome = solve_optimal_plan(net, sys, deadline=optimizer.monotonic() + 5.0)
    assert outcome.status == "infeasible"
    assert outcome.max_feasible_alpha is None
    assert any("unavailable" in w.lower() for w in outcome.warnings)


# ---------------------------------------------------------------------------
# F. Deadline behavior
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("expire_at_stage", [0, 1, 2, 3])
def test_deadline_enforcement_across_all_stages(
    monkeypatch: pytest.MonkeyPatch, expire_at_stage: int
) -> None:
    req = _request(
        communities=[_community("C1", demand=10.0, stock=0.0, storage=100.0)],
        roads=[_road("R1", "W1", "C1", dist=5.0, cap=100.0)],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
    )
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)

    # Simulate monotonic clock advancing past deadline=100.0 right before target stage.
    # Calls to monotonic(): start_time, before_S1, before_S2, before_S3, end_time.
    times = [0.0, 10.0, 20.0, 30.0, 40.0]
    if expire_at_stage == 0:
        deadline = 5.0  # already expired before Stage 1
    elif expire_at_stage == 1:
        deadline = 15.0  # Stage 1 gets remaining=5.0, then we force HiGHS timeout
    elif expire_at_stage == 2:
        deadline = 15.0  # Stage 1 succeeds at t=10 (rem=5), Stage 2 at t=20 <= 15 -> timeout
    else:
        deadline = 25.0  # Stage 1 & 2 succeed, Stage 3 at t=30 <= 25 -> timeout

    idx = 0

    def _fake_monotonic() -> float:
        nonlocal idx
        val = times[min(idx, len(times) - 1)]
        idx += 1
        return val

    seen_limits: list[float] = []
    real_linprog = optimizer.linprog

    def _fake_linprog(*args, **kwargs):
        seen_limits.append(kwargs["options"]["time_limit"])
        if expire_at_stage == 1:
            return SimpleNamespace(status=1, success=False, message="time limit", x=None)
        return real_linprog(*args, **kwargs)

    monkeypatch.setattr(optimizer, "monotonic", _fake_monotonic)
    monkeypatch.setattr(optimizer, "linprog", _fake_linprog)

    outcome = solve_optimal_plan(net, sys, deadline=deadline)
    assert outcome.status == "timeout"
    assert outcome.raw_solution is None
    expected_calls = {0: 0, 1: 1, 2: 1, 3: 2}[expire_at_stage]
    assert len(seen_limits) == expected_calls
    if expire_at_stage >= 2:
        assert seen_limits[0] == pytest.approx(deadline - 10.0)
    if expire_at_stage == 3:
        assert seen_limits[1] == pytest.approx(deadline - 20.0)


# ---------------------------------------------------------------------------
# G. Solver failures
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "fake_res",
    [
        SimpleNamespace(status=3, success=False, message="unbounded", x=None),
        SimpleNamespace(status=4, success=False, message="numerical", x=None),
        SimpleNamespace(status=0, success=True, message="ok", x=[float("nan"), 0.0, 0.0, 0.0]),
        SimpleNamespace(status=0, success=True, message="ok", x=[1.0]),
    ],
)
def test_solver_failure_mapping(monkeypatch: pytest.MonkeyPatch, fake_res: SimpleNamespace) -> None:
    req = _request(
        communities=[_community("C1", demand=10.0, stock=0.0, storage=100.0)],
        roads=[_road("R1", "W1", "C1", dist=5.0, cap=100.0)],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
    )
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)
    monkeypatch.setattr(optimizer, "linprog", lambda *a, **kw: fake_res)
    outcome = solve_optimal_plan(net, sys, deadline=optimizer.monotonic() + 5.0)
    assert outcome.status == "error"
    assert outcome.raw_solution is None
    assert outcome.warnings


def test_solver_exception_mapping(monkeypatch: pytest.MonkeyPatch) -> None:
    req = _request(
        communities=[_community("C1", demand=10.0, stock=0.0, storage=100.0)],
        roads=[_road("R1", "W1", "C1", dist=5.0, cap=100.0)],
        scenarios=[_scenario("S1", 1.0, {"C1": 5})],
    )
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)

    def _boom(*args, **kwargs):
        raise RuntimeError("HiGHS crashed")

    monkeypatch.setattr(optimizer, "linprog", _boom)
    outcome = solve_optimal_plan(net, sys, deadline=optimizer.monotonic() + 5.0)
    assert outcome.status == "error"
    assert outcome.raw_solution is None
    assert any("RuntimeError" in w for w in outcome.warnings)


# ---------------------------------------------------------------------------
# H. Determinism
# ---------------------------------------------------------------------------


def test_determinism_across_repeated_runs() -> None:
    req = _request(
        communities=[
            _community("C2", demand=15.0, stock=5.0, storage=200.0),
            _community("C1", demand=10.0, stock=0.0, storage=200.0),
        ],
        junction_ids=["J1"],
        roads=[
            _road("R2", "W1", "J1", dist=4.0, cap=100.0),
            _road("R1", "J1", "C1", dist=6.0, cap=80.0),
            _road("R3", "J1", "C2", dist=6.0, cap=80.0),
        ],
        scenarios=[
            _scenario("S2", 0.4, {"C1": 6, "C2": 4}),
            _scenario("S1", 0.6, {"C1": 3, "C2": 8}),
        ],
        available_stock_kg=90.0,
        dispatch_capacity_kg=90.0,
        minimum_coverage_target=0.5,
    )
    out1 = _solve(req)
    out2 = _solve(req)
    assert out1.status == "optimal" and out2.status == "optimal"
    r1, r2 = out1.raw_solution, out2.raw_solution
    assert r1 is not None and r2 is not None
    assert r1.objective_values == r2.objective_values
    assert r1.allocations_by_id == r2.allocations_by_id
    assert r1.raw_edge_flows == r2.raw_edge_flows


# ---------------------------------------------------------------------------
# I. Integration with WP06-A evaluator & import purity
# ---------------------------------------------------------------------------


def test_integration_with_wp06a_evaluator_and_purity() -> None:
    # Verify optimizer.py has zero evaluator/backend/baselines imports
    source_path = Path("tools/engine/optimizer.py")
    tree = ast.parse(source_path.read_text(encoding="utf-8"))
    imported: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported.add(alias.name)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module)
    for forbidden in ("evaluator", "baselines", "backend"):
        assert not any(forbidden in mod for mod in imported), f"Forbidden import found: {imported}"

    # End-to-end WP04 -> WP05 -> WP06-A
    req = _request(
        communities=[
            _community("C1", demand=10.0, stock=10.0, storage=150.0),
            _community("C2", demand=12.0, stock=0.0, storage=150.0),
            _community("C3", demand=5.0, stock=5.0, storage=50.0),  # unreachable
        ],
        junction_ids=["J1"],
        roads=[
            _road("R_WJ", "W1", "J1", dist=10.0, cap=120.0),
            _road("R_JC1", "J1", "C1", dist=5.0, cap=80.0),
            _road("R_JC2", "J1", "C2", dist=8.0, cap=80.0),
            _road("R_CLOSED", "W1", "C3", dist=3.0, cap=50.0, open_=False),
        ],
        scenarios=[
            _scenario("S1", 0.5, {"C1": 5, "C2": 5, "C3": 2}),
            _scenario("S2", 0.5, {"C1": 8, "C2": 6, "C3": 0}),
        ],
        available_stock_kg=100.0,
        dispatch_capacity_kg=100.0,
        minimum_coverage_target=0.5,
    )
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)
    outcome = solve_optimal_plan(net, sys, deadline=optimizer.monotonic() + 10.0)
    assert outcome.status == "optimal"
    assert outcome.raw_solution is not None

    plan = materialize_and_verify_plan(
        req=req,
        raw=outcome.raw_solution,
        reachable_ids=net.reachable_community_ids,
        check_alpha=True,
    )
    assert plan.strategy == "optimized"
    alloc_map = {a.community_id: a.quantity_kg for a in plan.allocations}
    assert alloc_map["C3"] == 0.0
    assert math.isfinite(plan.weighted_unmet_kg)
    assert plan.minimum_coverage_ratio is not None
    assert plan.minimum_coverage_ratio >= 0.5 - 1e-8


def test_zero_demand_in_some_scenario_and_full_coverage_target() -> None:
    req = _request(
        communities=[
            _community("C1", demand=10.0, stock=0.0, storage=200.0),
            _community("C2", demand=15.0, stock=0.0, storage=200.0),
        ],
        roads=[
            _road("R1", "W1", "C1", dist=5.0, cap=200.0),
            _road("R2", "W1", "C2", dist=8.0, cap=200.0),
        ],
        scenarios=[
            _scenario("S1", 0.5, {"C1": 0, "C2": 4}),
            _scenario("S2", 0.5, {"C1": 6, "C2": 0}),
        ],
        available_stock_kg=200.0,
        dispatch_capacity_kg=200.0,
        minimum_coverage_target=1.0,
    )
    outcome = _solve(req)
    assert outcome.status == "optimal"
    assert outcome.raw_solution is not None
    plan = materialize_and_verify_plan(
        req=req,
        raw=outcome.raw_solution,
        reachable_ids={"C1", "C2"},
        check_alpha=True,
    )
    assert plan.minimum_coverage_ratio == pytest.approx(1.0, abs=1e-8)


def test_full_scale_12_communities_80_roads_20_scenarios_performance() -> None:
    comms = [_community(f"C{i:02d}", demand=500.0, stock=100.0, storage=100_000.0) for i in range(12)]
    junctions = [f"J{j:02d}" for j in range(8)]
    nodes = ["W1", *junctions, *[c.id for c in comms]]
    roads: list[Road] = []
    # Connect W1 to all junctions and communities deterministically, up to 80 roads
    for idx in range(80):
        u = nodes[idx % len(nodes)]
        v = nodes[(idx * 7 + 3) % len(nodes)]
        if u == v:
            v = nodes[(idx + 1) % len(nodes)]
        roads.append(_road(f"R{idx:02d}", u, v, dist=float(5 + (idx % 20)), cap=50_000.0))

    scenarios = [
        _scenario(
            f"S{s:02d}",
            1.0 / 20.0,
            {f"C{i:02d}": 5 + ((i + s) % 15) for i in range(12)},
        )
        for s in range(20)
    ]
    req = _request(
        communities=comms,
        junction_ids=junctions,
        roads=roads,
        scenarios=scenarios,
        available_stock_kg=100_000.0,
        dispatch_capacity_kg=100_000.0,
        minimum_coverage_target=0.5,
    )
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)
    outcome = solve_optimal_plan(net, sys, deadline=optimizer.monotonic() + 10.0)
    assert outcome.status == "optimal"
    assert outcome.raw_solution is not None
    assert outcome.raw_solution.runtime_ms < 2000.0
    plan = materialize_and_verify_plan(
        req=req,
        raw=outcome.raw_solution,
        reachable_ids=net.reachable_community_ids,
        check_alpha=True,
    )
    assert plan.minimum_coverage_ratio is not None
    assert plan.minimum_coverage_ratio >= 0.5 - 1e-8
