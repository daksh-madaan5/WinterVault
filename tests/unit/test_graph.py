"""Unit tests for WP04 dispatch graph and physical LP constraint engine."""

from __future__ import annotations

import copy
import json
from dataclasses import fields
from pathlib import Path
from typing import Any

import networkx as nx
import numpy as np
import pytest
import scipy.optimize as opt
import scipy.sparse as sp

from contracts.python.models import OptimizationRequest
from tools.engine.graph import (
    DispatchNetwork,
    GraphError,
    PhysicalLPSystem,
    build_dispatch_graph,
    build_physical_flow_system,
)
from tools.engine.validation import validate_request


REPO_ROOT = Path(__file__).resolve().parents[2]
FIXTURES_DIR = REPO_ROOT / "contracts" / "fixtures"


def _load_request_dict(filename: str) -> dict[str, Any]:
    return json.loads((FIXTURES_DIR / filename).read_text(encoding="utf-8"))


def _load_validated_request(filename: str) -> OptimizationRequest:
    return validate_request(_load_request_dict(filename)).data


def _make_request(overrides: dict[str, Any] | None = None) -> OptimizationRequest:
    payload = _load_request_dict("valid_minimal_request.json")
    if overrides:
        payload.update(overrides)
    return OptimizationRequest.model_validate(payload)


def _solve_max_delivery_lp(
    system: PhysicalLPSystem,
    extra_bounds: dict[int, tuple[float, float | None]] | None = None,
    distance_penalty: float = 1e-6,
) -> opt.OptimizeResult:
    """Small SciPy HiGHS LP helper to test physical constraint feasibility/capacities.

    Maximizes total delivered allocations (minus tiny distance tie-break) subject ONLY to
    PhysicalLPSystem constraints. Not the production optimizer.
    """
    c = np.zeros(system.n_base_vars, dtype=np.float64)
    for idx in system.x_index.values():
        c[idx] = -1.0
    for e_idx, rid in enumerate(system.network.open_edge_ids):
        dist = float(system.edge_distances[e_idx])
        c[system.flow_fwd_index[rid]] = distance_penalty * dist
        c[system.flow_rev_index[rid]] = distance_penalty * dist

    bounds = list(system.base_bounds)
    if extra_bounds:
        for var_idx, bnd in extra_bounds.items():
            bounds[var_idx] = bnd

    return opt.linprog(
        c=c,
        A_ub=system.A_ub_phys,
        b_ub=system.b_ub_phys,
        A_eq=system.A_eq_flow,
        b_eq=system.b_eq_flow,
        bounds=bounds,
        method="highs",
    )


def _assert_physical_feasibility(system: PhysicalLPSystem, var: np.ndarray, tol: float = 1e-6) -> None:
    eq_residual = system.A_eq_flow @ var - system.b_eq_flow
    assert np.all(np.abs(eq_residual) <= tol), f"Flow conservation violated: {eq_residual}"

    ub_residual = system.A_ub_phys @ var - system.b_ub_phys
    assert np.all(ub_residual <= tol), f"Physical inequality violated: {ub_residual}"

    for idx, (lb, ub) in enumerate(system.base_bounds):
        assert var[idx] >= lb - tol
        if ub is not None:
            assert var[idx] <= ub + tol


# ---------------------------------------------------------------------------
# 1. Frozen interface contracts
# ---------------------------------------------------------------------------


def test_frozen_dataclass_fields_and_immutability() -> None:
    dispatch_fields = [f.name for f in fields(DispatchNetwork)]
    assert dispatch_fields == [
        "request",
        "warehouse_id",
        "community_ids",
        "junction_ids",
        "node_ids",
        "edge_ids",
        "open_edge_ids",
        "scenario_ids",
        "graph",
        "reachable_community_ids",
        "unreachable_community_ids",
        "requirement_matrix",
        "dispatch_budget_kg",
    ]

    lp_fields = [f.name for f in fields(PhysicalLPSystem)]
    assert lp_fields == [
        "network",
        "n_communities",
        "n_open_edges",
        "n_base_vars",
        "x_index",
        "flow_fwd_index",
        "flow_rev_index",
        "flow_endpoints",
        "edge_distances",
        "A_eq_flow",
        "b_eq_flow",
        "A_ub_phys",
        "b_ub_phys",
        "base_bounds",
    ]

    net = build_dispatch_graph(_load_validated_request("valid_minimal_request.json"))
    with pytest.raises(Exception):
        net.warehouse_id = "OTHER"  # type: ignore[misc]

    system = build_physical_flow_system(net)
    with pytest.raises(Exception):
        system.n_base_vars = 999  # type: ignore[misc]

    assert issubclass(GraphError, Exception)


# ---------------------------------------------------------------------------
# 2. Dispatch graph construction & reachability
# ---------------------------------------------------------------------------


def test_single_reachable_community_and_budget() -> None:
    req = _load_validated_request("valid_minimal_request.json")
    net = build_dispatch_graph(req)

    assert net.warehouse_id == "WH_PADUM"
    assert net.community_ids == ("COM_KARSHA",)
    assert net.junction_ids == ()
    assert net.node_ids == ("COM_KARSHA", "WH_PADUM")
    assert net.edge_ids == ("RD_PADUM_KARSHA",)
    assert net.open_edge_ids == ("RD_PADUM_KARSHA",)
    assert net.scenario_ids == ("SCN_MODERATE",)
    assert isinstance(net.graph, nx.MultiGraph)
    assert net.graph.number_of_nodes() == 2
    assert net.graph.number_of_edges() == 1
    assert net.reachable_community_ids == frozenset({"COM_KARSHA"})
    assert net.unreachable_community_ids == frozenset()
    assert net.requirement_matrix.dtype == np.float64
    assert net.requirement_matrix.shape == (1, 1)
    assert net.requirement_matrix[0, 0] == pytest.approx(50.0, abs=0.0)
    assert net.dispatch_budget_kg == pytest.approx(100.0, abs=0.0)


def test_representative_fixture_sorting_parallel_edges_and_scenario_order() -> None:
    req = _load_validated_request("valid_representative_request.json")
    net = build_dispatch_graph(req)

    # Community IDs sorted ascending (JSON had KARSHA, ZANGLA, STONGDE)
    assert net.community_ids == ("COM_KARSHA", "COM_STONGDE", "COM_ZANGLA")
    assert net.junction_ids == ("JNC_TUNGRI",)
    assert net.node_ids == (
        "COM_KARSHA",
        "COM_STONGDE",
        "COM_ZANGLA",
        "JNC_TUNGRI",
        "WH_PADUM",
    )
    # Scenario ordering preserved from request (not sorted alphabetically)
    assert net.scenario_ids == ("SCN_NORMAL_WINTER", "SCN_SEVERE_BLIZZARD")

    # Parallel edges between WH_PADUM and JNC_TUNGRI preserved with unique road IDs
    parallel = net.graph.get_edge_data("WH_PADUM", "JNC_TUNGRI")
    assert parallel is not None
    assert set(parallel.keys()) == {"RD_PADUM_TUNGRI_MAIN", "RD_PADUM_TUNGRI_BYPASS"}

    # Closed road is in edge_ids and graph, but excluded from open_edge_ids
    assert "RD_STONGDE_ZANGLA_WINTER" in net.edge_ids
    assert "RD_STONGDE_ZANGLA_WINTER" not in net.open_edge_ids
    assert net.edge_ids == tuple(sorted(r.id for r in req.roads))
    assert net.open_edge_ids == (
        "RD_KARSHA_ZANGLA",
        "RD_PADUM_STONGDE_DIRECT",
        "RD_PADUM_TUNGRI_BYPASS",
        "RD_PADUM_TUNGRI_MAIN",
        "RD_TUNGRI_KARSHA",
    )

    assert net.reachable_community_ids == frozenset(
        {"COM_KARSHA", "COM_STONGDE", "COM_ZANGLA"}
    )
    assert net.unreachable_community_ids == frozenset()
    assert net.dispatch_budget_kg == pytest.approx(10000.0, abs=0.0)

    # Requirement matrix rows follow sorted community_ids, cols follow request scenario order
    expected_req = np.array(
        [
            [200.0 * 15, 200.0 * 25],  # COM_KARSHA
            [100.0 * 15, 100.0 * 20],  # COM_STONGDE
            [150.0 * 15, 150.0 * 25],  # COM_ZANGLA
        ],
        dtype=np.float64,
    )
    np.testing.assert_allclose(net.requirement_matrix, expected_req, rtol=0.0, atol=0.0)


def test_disconnected_community_and_empty_roads() -> None:
    req = _load_validated_request("infeasible_request.json")
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)

    assert net.community_ids == ("COM_KARSHA",)
    assert net.edge_ids == ()
    assert net.open_edge_ids == ()
    assert net.reachable_community_ids == frozenset()
    assert net.unreachable_community_ids == frozenset({"COM_KARSHA"})
    assert net.graph.has_node("WH_PADUM")
    assert net.graph.has_node("COM_KARSHA")

    assert sys.n_communities == 1
    assert sys.n_open_edges == 0
    assert sys.n_base_vars == 1
    assert sys.base_bounds == [(0.0, 0.0)]
    assert sys.edge_distances.shape == (0,)
    assert sys.edge_distances.dtype == np.float64

    res = _solve_max_delivery_lp(sys)
    assert res.success
    assert res.x[sys.x_index["COM_KARSHA"]] == 0.0


def test_mixed_reachable_and_unreachable_communities() -> None:
    raw = _load_request_dict("valid_partial_zero_demand_request.json")
    # Close road to COM_NO_ISOLATION (leaving COM_ACTIVE reachable and COM_NO_ISOLATION disconnected)
    raw["roads"][1]["dispatch_open"] = False
    net = build_dispatch_graph(validate_request(raw).data)
    sys = build_physical_flow_system(net)

    assert net.reachable_community_ids == frozenset({"COM_ACTIVE"})
    assert net.unreachable_community_ids == frozenset({"COM_NO_ISOLATION"})
    assert net.edge_ids == ("RD_PADUM_ACTIVE", "RD_PADUM_NO_ISOLATION")
    assert net.open_edge_ids == ("RD_PADUM_ACTIVE",)
    assert sys.n_communities == 2
    assert sys.n_open_edges == 1
    assert sys.base_bounds[sys.x_index["COM_ACTIVE"]] == (0.0, 90.0)
    assert sys.base_bounds[sys.x_index["COM_NO_ISOLATION"]] == (0.0, 0.0)

    res = _solve_max_delivery_lp(sys)
    assert res.success
    _assert_physical_feasibility(sys, res.x)
    assert res.x[sys.x_index["COM_ACTIVE"]] == pytest.approx(90.0, abs=1e-7)
    assert res.x[sys.x_index["COM_NO_ISOLATION"]] == 0.0


def test_closed_and_zero_capacity_roads_excluded_from_reachability_and_lp() -> None:
    base = _load_request_dict("valid_minimal_request.json")

    # Closed road with positive capacity
    closed_payload = copy.deepcopy(base)
    closed_payload["roads"][0]["dispatch_open"] = False
    net_closed = build_dispatch_graph(validate_request(closed_payload).data)
    sys_closed = build_physical_flow_system(net_closed)
    assert net_closed.open_edge_ids == ()
    assert net_closed.reachable_community_ids == frozenset()
    assert net_closed.unreachable_community_ids == frozenset({"COM_KARSHA"})
    assert sys_closed.n_open_edges == 0
    assert sys_closed.flow_fwd_index == {}
    assert sys_closed.flow_rev_index == {}
    assert sys_closed.flow_endpoints == {}
    assert sys_closed.base_bounds == [(0.0, 0.0)]

    # Open road with zero capacity
    zero_cap_payload = copy.deepcopy(base)
    zero_cap_payload["roads"][0]["dispatch_open"] = True
    zero_cap_payload["roads"][0]["dispatch_capacity_kg"] = 0.0
    net_zero = build_dispatch_graph(validate_request(zero_cap_payload).data)
    sys_zero = build_physical_flow_system(net_zero)
    assert net_zero.open_edge_ids == ()
    assert net_zero.reachable_community_ids == frozenset()
    assert net_zero.unreachable_community_ids == frozenset({"COM_KARSHA"})
    assert sys_zero.n_open_edges == 0
    assert sys_zero.base_bounds == [(0.0, 0.0)]


def test_dispatch_budget_takes_min_of_stock_and_capacity_without_day_scaling() -> None:
    req_stock_bound = _make_request(
        {
            "available_stock_kg": 40.0,
            "dispatch_capacity_kg": 100.0,
            "dispatch_window_days": 5,
        }
    )
    assert build_dispatch_graph(req_stock_bound).dispatch_budget_kg == pytest.approx(40.0)

    req_cap_bound = _make_request(
        {
            "available_stock_kg": 120.0,
            "dispatch_capacity_kg": 55.0,
            "dispatch_window_days": 7,
        }
    )
    assert build_dispatch_graph(req_cap_bound).dispatch_budget_kg == pytest.approx(55.0)

    req_zero_stock = _make_request({"available_stock_kg": 0.0, "dispatch_capacity_kg": 100.0})
    net_zero_stock = build_dispatch_graph(req_zero_stock)
    sys_zero_stock = build_physical_flow_system(net_zero_stock)
    assert net_zero_stock.dispatch_budget_kg == pytest.approx(0.0)
    res = _solve_max_delivery_lp(sys_zero_stock)
    assert res.success
    assert res.x[sys_zero_stock.x_index["COM_KARSHA"]] == pytest.approx(0.0, abs=1e-9)


def test_zero_isolation_days_and_post_dispatch_closure_context_independence() -> None:
    req_zero = _load_validated_request("valid_partial_zero_demand_request.json")
    net_zero = build_dispatch_graph(req_zero)
    assert net_zero.community_ids == ("COM_ACTIVE", "COM_NO_ISOLATION")
    assert net_zero.requirement_matrix[0, 0] == pytest.approx(50.0)
    assert net_zero.requirement_matrix[1, 0] == pytest.approx(0.0)

    # Changing post_dispatch_closed_road_ids or weather_snapshot_id must NOT change graph/LP
    raw = _load_request_dict("valid_minimal_request.json")
    raw_no_closures = copy.deepcopy(raw)
    raw_no_closures["scenarios"][0]["post_dispatch_closed_road_ids"] = []
    raw_no_closures["weather_snapshot_id"] = "openmeteo-20261217T1200Z"

    net_a = build_dispatch_graph(validate_request(raw).data)
    net_b = build_dispatch_graph(validate_request(raw_no_closures).data)
    sys_a = build_physical_flow_system(net_a)
    sys_b = build_physical_flow_system(net_b)

    assert net_a.open_edge_ids == net_b.open_edge_ids == ("RD_PADUM_KARSHA",)
    assert net_a.reachable_community_ids == net_b.reachable_community_ids
    np.testing.assert_array_equal(net_a.requirement_matrix, net_b.requirement_matrix)
    np.testing.assert_array_equal(sys_a.A_eq_flow.toarray(), sys_b.A_eq_flow.toarray())
    np.testing.assert_array_equal(sys_a.A_ub_phys.toarray(), sys_b.A_ub_phys.toarray())
    np.testing.assert_array_equal(sys_a.b_ub_phys, sys_b.b_ub_phys)


# ---------------------------------------------------------------------------
# 3. Physical LP system: deterministic indexing, dimensions, sparse types
# ---------------------------------------------------------------------------


def test_deterministic_variable_indexing_matrix_dimensions_and_sparse_types() -> None:
    req = _load_validated_request("valid_representative_request.json")
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)

    assert sys.network is net
    assert sys.n_communities == 3
    assert sys.n_open_edges == 5
    assert sys.n_base_vars == 3 + 2 * 5

    # Community indices sorted ascending
    assert sys.x_index == {
        "COM_KARSHA": 0,
        "COM_STONGDE": 1,
        "COM_ZANGLA": 2,
    }
    # Edge indices sorted ascending by open_edge_ids
    assert list(sys.flow_fwd_index.keys()) == list(net.open_edge_ids)
    assert list(sys.flow_rev_index.keys()) == list(net.open_edge_ids)
    assert list(sys.flow_endpoints.keys()) == list(net.open_edge_ids)

    all_var_indices = (
        list(sys.x_index.values())
        + list(sys.flow_fwd_index.values())
        + list(sys.flow_rev_index.values())
    )
    assert sorted(all_var_indices) == list(range(sys.n_base_vars))

    # Edge distances match open_edge_ids order
    expected_dists = np.array([18.0, 12.0, 14.0, 8.0, 6.0], dtype=np.float64)
    assert sys.edge_distances.dtype == np.float64
    assert sys.edge_distances.shape == (5,)
    np.testing.assert_allclose(sys.edge_distances, expected_dists, rtol=0.0, atol=0.0)

    # Sparse CSC types and exact shapes
    assert isinstance(sys.A_eq_flow, sp.csc_matrix)
    assert isinstance(sys.A_ub_phys, sp.csc_matrix)
    assert sys.A_eq_flow.dtype == np.float64
    assert sys.A_ub_phys.dtype == np.float64
    assert sys.A_eq_flow.shape == (len(net.node_ids), sys.n_base_vars)
    assert sys.b_eq_flow.shape == (len(net.node_ids),)
    assert sys.b_eq_flow.dtype == np.float64
    np.testing.assert_array_equal(sys.b_eq_flow, np.zeros(5, dtype=np.float64))

    assert sys.A_ub_phys.shape == (1 + 3 + 5, sys.n_base_vars)
    assert sys.b_ub_phys.shape == (9,)
    assert sys.b_ub_phys.dtype == np.float64
    assert len(sys.base_bounds) == sys.n_base_vars

    # Determinism across repeated calls and reordered input lists
    raw = _load_request_dict("valid_representative_request.json")
    raw_shuffled = copy.deepcopy(raw)
    raw_shuffled["communities"] = list(reversed(raw_shuffled["communities"]))
    raw_shuffled["roads"] = list(reversed(raw_shuffled["roads"]))
    sys_shuffled = build_physical_flow_system(
        build_dispatch_graph(validate_request(raw_shuffled).data)
    )
    assert sys_shuffled.x_index == sys.x_index
    assert sys_shuffled.flow_fwd_index == sys.flow_fwd_index
    assert sys_shuffled.flow_rev_index == sys.flow_rev_index
    assert sys_shuffled.flow_endpoints == sys.flow_endpoints
    assert sys_shuffled.base_bounds == sys.base_bounds
    np.testing.assert_array_equal(sys_shuffled.A_eq_flow.toarray(), sys.A_eq_flow.toarray())
    np.testing.assert_array_equal(sys_shuffled.A_ub_phys.toarray(), sys.A_ub_phys.toarray())
    np.testing.assert_array_equal(sys_shuffled.b_ub_phys, sys.b_ub_phys)


# ---------------------------------------------------------------------------
# 4. Physical constraints verified via SciPy HiGHS feasibility LPs
# ---------------------------------------------------------------------------


def test_shared_bottleneck_fixture_flow_conservation() -> None:
    req = _load_validated_request("known_answer_bottleneck_request.json")
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)

    res = _solve_max_delivery_lp(sys)
    assert res.success
    _assert_physical_feasibility(sys, res.x)

    x1 = res.x[sys.x_index["COM_1"]]
    x2 = res.x[sys.x_index["COM_2"]]
    # WH_PADUM -> JNC_1 bottleneck is 40 kg, branches are 30 kg each
    assert x1 + x2 == pytest.approx(40.0, abs=1e-7)
    assert x1 <= 30.0 + 1e-7
    assert x2 <= 30.0 + 1e-7

    # Junction JNC_1 flow balance is 0
    f_wh_j1 = res.x[sys.flow_fwd_index["RD_WH_J1"]] - res.x[sys.flow_rev_index["RD_WH_J1"]]
    f_j1_c1 = res.x[sys.flow_fwd_index["RD_J1_C1"]] - res.x[sys.flow_rev_index["RD_J1_C1"]]
    f_j1_c2 = res.x[sys.flow_fwd_index["RD_J1_C2"]] - res.x[sys.flow_rev_index["RD_J1_C2"]]
    assert f_wh_j1 == pytest.approx(40.0, abs=1e-7)
    assert f_wh_j1 - f_j1_c1 - f_j1_c2 == pytest.approx(0.0, abs=1e-7)


def test_alternate_paths_and_parallel_edges_routing() -> None:
    # Close main corridor in representative fixture -> bypass + alternate path remain open
    raw = _load_request_dict("valid_representative_request.json")
    for road in raw["roads"]:
        if road["id"] == "RD_PADUM_TUNGRI_MAIN":
            road["dispatch_open"] = False
    net = build_dispatch_graph(validate_request(raw).data)
    sys = build_physical_flow_system(net)

    assert "RD_PADUM_TUNGRI_MAIN" not in sys.flow_fwd_index
    assert "RD_PADUM_TUNGRI_BYPASS" in sys.flow_fwd_index
    assert net.reachable_community_ids == frozenset({"COM_KARSHA", "COM_STONGDE", "COM_ZANGLA"})

    res = _solve_max_delivery_lp(sys)
    assert res.success
    _assert_physical_feasibility(sys, res.x)

    # Bypass capacity 5000 kg -> max to KARSHA + ZANGLA via TUNGRI is 5000 kg,
    # plus 4000 kg direct to STONGDE => total max deliverable 9000 kg
    total_x = sum(res.x[sys.x_index[cid]] for cid in net.community_ids)
    assert total_x == pytest.approx(9000.0, abs=1e-5)

    # With BOTH parallel edges open (main 8 km cap 6000, bypass 14 km cap 5000),
    # min-distance flow prefers main (8 km) over bypass (14 km) when sending <= 6000 kg
    net_both = build_dispatch_graph(_load_validated_request("valid_representative_request.json"))
    sys_both = build_physical_flow_system(net_both)
    # Fix total delivery to KARSHA = 5000, others = 0 and solve min-distance
    c_dist = np.zeros(sys_both.n_base_vars, dtype=np.float64)
    for e_idx, rid in enumerate(net_both.open_edge_ids):
        c_dist[sys_both.flow_fwd_index[rid]] = sys_both.edge_distances[e_idx]
        c_dist[sys_both.flow_rev_index[rid]] = sys_both.edge_distances[e_idx]
    bounds = list(sys_both.base_bounds)
    bounds[sys_both.x_index["COM_KARSHA"]] = (5000.0, 5000.0)
    bounds[sys_both.x_index["COM_STONGDE"]] = (0.0, 0.0)
    bounds[sys_both.x_index["COM_ZANGLA"]] = (0.0, 0.0)
    res_min_dist = opt.linprog(
        c=c_dist,
        A_ub=sys_both.A_ub_phys,
        b_ub=sys_both.b_ub_phys,
        A_eq=sys_both.A_eq_flow,
        b_eq=sys_both.b_eq_flow,
        bounds=bounds,
        method="highs",
    )
    assert res_min_dist.success
    assert res_min_dist.x[sys_both.flow_fwd_index["RD_PADUM_TUNGRI_MAIN"]] == pytest.approx(
        5000.0, abs=1e-6
    )
    assert res_min_dist.x[sys_both.flow_fwd_index["RD_PADUM_TUNGRI_BYPASS"]] == pytest.approx(
        0.0, abs=1e-6
    )


def test_community_transshipment_when_transit_storage_is_already_full() -> None:
    # WH_PADUM -> COM_1 (storage 100, current_stock 100 => full!) -> COM_2 (storage 100, stock 0)
    raw = _load_request_dict("known_answer_bottleneck_request.json")
    raw["junction_ids"] = []
    raw["communities"][0]["current_stock_kg"] = 50.0
    raw["communities"][0]["storage_capacity_kg"] = 50.0  # COM_1 is 100% full (headroom = 0)
    raw["communities"][1]["current_stock_kg"] = 0.0
    raw["communities"][1]["storage_capacity_kg"] = 80.0
    raw["roads"] = [
        {
            **raw["roads"][0],
            "id": "RD_WH_C1",
            "from_id": "WH_PADUM",
            "to_id": "COM_1",
            "dispatch_capacity_kg": 60.0,
        },
        {
            **raw["roads"][1],
            "id": "RD_C1_C2",
            "from_id": "COM_1",
            "to_id": "COM_2",
            "dispatch_capacity_kg": 60.0,
        },
    ]

    net = build_dispatch_graph(validate_request(raw).data)
    sys = build_physical_flow_system(net)

    assert sys.base_bounds[sys.x_index["COM_1"]] == (0.0, 0.0)
    assert sys.base_bounds[sys.x_index["COM_2"]] == (0.0, 80.0)

    res = _solve_max_delivery_lp(sys)
    assert res.success
    _assert_physical_feasibility(sys, res.x)

    assert res.x[sys.x_index["COM_1"]] == pytest.approx(0.0, abs=1e-9)
    assert res.x[sys.x_index["COM_2"]] == pytest.approx(60.0, abs=1e-7)
    assert res.x[sys.flow_fwd_index["RD_WH_C1"]] == pytest.approx(60.0, abs=1e-7)
    assert res.x[sys.flow_fwd_index["RD_C1_C2"]] == pytest.approx(60.0, abs=1e-7)


def test_bidirectional_shared_capacity_constraint() -> None:
    # Two roads to COM_2: WH -> COM_1 (cap 100), COM_1 <-> COM_2 (shared cap 50, declared COM_2 -> COM_1!)
    # Forward flow must still traverse COM_1 -> COM_2 via reverse variable, and
    # trying to push simultaneous opposing flows f_uv + f_vu > 50 must be infeasible.
    raw = _load_request_dict("known_answer_bottleneck_request.json")
    raw["junction_ids"] = []
    raw["roads"] = [
        {
            **raw["roads"][0],
            "id": "RD_WH_C1",
            "from_id": "WH_PADUM",
            "to_id": "COM_1",
            "dispatch_capacity_kg": 100.0,
        },
        {
            **raw["roads"][1],
            "id": "RD_C2_C1_SHARED",
            "from_id": "COM_2",
            "to_id": "COM_1",
            "dispatch_capacity_kg": 50.0,
        },
    ]

    net = build_dispatch_graph(validate_request(raw).data)
    sys = build_physical_flow_system(net)

    assert sys.flow_endpoints["RD_C2_C1_SHARED"] == ("COM_2", "COM_1")

    res = _solve_max_delivery_lp(sys)
    assert res.success
    _assert_physical_feasibility(sys, res.x)
    # COM_2 gets 50 kg via reverse variable (COM_1 -> COM_2), COM_1 gets remaining 50 kg
    assert res.x[sys.x_index["COM_2"]] == pytest.approx(50.0, abs=1e-7)
    assert res.x[sys.x_index["COM_1"]] == pytest.approx(50.0, abs=1e-7)
    assert res.x[sys.flow_rev_index["RD_C2_C1_SHARED"]] == pytest.approx(50.0, abs=1e-7)
    assert res.x[sys.flow_fwd_index["RD_C2_C1_SHARED"]] == pytest.approx(0.0, abs=1e-7)

    # Forcing both f_uv >= 30 and f_vu >= 30 (sum = 60 > 50) must be infeasible
    infeasible_res = _solve_max_delivery_lp(
        sys,
        extra_bounds={
            sys.flow_fwd_index["RD_C2_C1_SHARED"]: (30.0, 50.0),
            sys.flow_rev_index["RD_C2_C1_SHARED"]: (30.0, 50.0),
        },
    )
    assert not infeasible_res.success
    assert infeasible_res.status == 2  # HiGHS primal infeasible


def test_tiny_and_large_scale_fixtures() -> None:
    req_tiny = _load_validated_request("valid_tiny_scale_request.json")
    net_tiny = build_dispatch_graph(req_tiny)
    sys_tiny = build_physical_flow_system(net_tiny)
    assert net_tiny.dispatch_budget_kg == pytest.approx(0.05, abs=0.0)
    assert net_tiny.requirement_matrix[0, 0] == pytest.approx(0.01, abs=0.0)
    res_tiny = _solve_max_delivery_lp(sys_tiny)
    assert res_tiny.success
    _assert_physical_feasibility(sys_tiny, res_tiny.x, tol=1e-9)
    assert res_tiny.x[sys_tiny.x_index["COM_TINY"]] == pytest.approx(0.05, abs=1e-9)

    req_large = _load_validated_request("valid_large_scale_request.json")
    net_large = build_dispatch_graph(req_large)
    sys_large = build_physical_flow_system(net_large)
    assert net_large.requirement_matrix.shape == (12, 1)
    assert np.all(net_large.requirement_matrix == 900_000_000.0)
    assert sys_large.n_communities == 12
    assert sys_large.A_eq_flow.shape == (len(net_large.node_ids), sys_large.n_base_vars)
    res_large = _solve_max_delivery_lp(sys_large)
    assert res_large.success
    _assert_physical_feasibility(sys_large, res_large.x, tol=1e-3)
    total_large = sum(res_large.x[sys_large.x_index[cid]] for cid in net_large.community_ids)
    assert total_large == pytest.approx(net_large.dispatch_budget_kg, rel=1e-9)


def test_all_valid_wp03_fixtures_build_and_solve_cleanly() -> None:
    manifest = json.loads((FIXTURES_DIR / "manifest.json").read_text(encoding="utf-8"))
    for entry in manifest["fixtures"]:
        if entry["kind"] == "OptimizationRequest" and entry["expected_semantic_valid"]:
            req = _load_validated_request(entry["file"])
            net = build_dispatch_graph(req)
            sys = build_physical_flow_system(net)
            res = _solve_max_delivery_lp(sys)
            assert res.success, f"Physical LP failed on {entry['file']}: {res.message}"
            _assert_physical_feasibility(sys, res.x, tol=1e-3)


def test_corrupt_internal_inputs_raise_graph_error() -> None:
    # Unvalidated OptimizationRequest with stock > storage
    bad_stock = _load_request_dict("valid_minimal_request.json")
    bad_stock["communities"][0]["current_stock_kg"] = 200.0
    bad_stock["communities"][0]["storage_capacity_kg"] = 100.0
    req_bad = OptimizationRequest.model_validate(bad_stock)
    with pytest.raises(GraphError):
        build_dispatch_graph(req_bad)

    # Self-loop in unvalidated request
    bad_loop = _load_request_dict("valid_minimal_request.json")
    bad_loop["roads"][0]["to_id"] = bad_loop["roads"][0]["from_id"]
    req_loop = OptimizationRequest.model_validate(bad_loop)
    with pytest.raises(GraphError):
        build_dispatch_graph(req_loop)

    # Corrupt DispatchNetwork passed to build_physical_flow_system
    valid_net = build_dispatch_graph(_load_validated_request("valid_minimal_request.json"))
    corrupt_net = DispatchNetwork(
        request=valid_net.request,
        warehouse_id=valid_net.warehouse_id,
        community_ids=valid_net.community_ids,
        junction_ids=valid_net.junction_ids,
        node_ids=valid_net.node_ids,
        edge_ids=valid_net.edge_ids,
        open_edge_ids=("UNKNOWN_ROAD",),
        scenario_ids=valid_net.scenario_ids,
        graph=valid_net.graph,
        reachable_community_ids=valid_net.reachable_community_ids,
        unreachable_community_ids=valid_net.unreachable_community_ids,
        requirement_matrix=valid_net.requirement_matrix,
        dispatch_budget_kg=valid_net.dispatch_budget_kg,
    )
    with pytest.raises(GraphError):
        build_physical_flow_system(corrupt_net)
