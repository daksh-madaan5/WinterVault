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

    assert callable(build_physical_flow_system)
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

    assert net.community_ids == ("COM_KARSHA",)
    assert net.edge_ids == ()
    assert net.open_edge_ids == ()
    assert net.reachable_community_ids == frozenset()
    assert net.unreachable_community_ids == frozenset({"COM_KARSHA"})
    assert net.graph.has_node("WH_PADUM")
    assert net.graph.has_node("COM_KARSHA")


def test_closed_and_zero_capacity_roads_excluded_from_reachability() -> None:
    base = _load_request_dict("valid_minimal_request.json")
    # Closed road with positive capacity
    closed_payload = copy.deepcopy(base)
    closed_payload["roads"][0]["dispatch_open"] = False
    net_closed = build_dispatch_graph(validate_request(closed_payload).data)
    assert net_closed.open_edge_ids == ()
    assert net_closed.reachable_community_ids == frozenset()
    assert net_closed.unreachable_community_ids == frozenset({"COM_KARSHA"})

    # Open road with zero capacity
    zero_cap_payload = copy.deepcopy(base)
    zero_cap_payload["roads"][0]["dispatch_open"] = True
    zero_cap_payload["roads"][0]["dispatch_capacity_kg"] = 0.0
    net_zero = build_dispatch_graph(validate_request(zero_cap_payload).data)
    assert net_zero.open_edge_ids == ()
    assert net_zero.reachable_community_ids == frozenset()
    assert net_zero.unreachable_community_ids == frozenset({"COM_KARSHA"})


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
    assert build_dispatch_graph(req_zero_stock).dispatch_budget_kg == pytest.approx(0.0)


def test_zero_isolation_days_and_post_dispatch_closure_context_independence() -> None:
    req_zero = _load_validated_request("valid_partial_zero_demand_request.json")
    net_zero = build_dispatch_graph(req_zero)
    assert net_zero.community_ids == ("COM_ACTIVE", "COM_NO_ISOLATION")
    assert net_zero.requirement_matrix[0, 0] == pytest.approx(50.0)
    assert net_zero.requirement_matrix[1, 0] == pytest.approx(0.0)

    # Changing post_dispatch_closed_road_ids or weather_snapshot_id must NOT change graph/reachability/matrix
    raw = _load_request_dict("valid_minimal_request.json")
    raw_no_closures = copy.deepcopy(raw)
    raw_no_closures["scenarios"][0]["post_dispatch_closed_road_ids"] = []
    raw_no_closures["weather_snapshot_id"] = "openmeteo-20261217T1200Z"

    net_a = build_dispatch_graph(validate_request(raw).data)
    net_b = build_dispatch_graph(validate_request(raw_no_closures).data)

    assert net_a.open_edge_ids == net_b.open_edge_ids == ("RD_PADUM_KARSHA",)
    assert net_a.reachable_community_ids == net_b.reachable_community_ids
    np.testing.assert_array_equal(net_a.requirement_matrix, net_b.requirement_matrix)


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
