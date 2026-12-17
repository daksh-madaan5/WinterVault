"""Deterministic dispatch graph and physical LP constraint engine (WP04).

Frozen module interface per architecture/OPTIMIZATION_ENGINE.md:
  - GraphError
  - DispatchNetwork
  - PhysicalLPSystem
  - build_dispatch_graph(req: OptimizationRequest) -> DispatchNetwork
  - build_physical_flow_system(net: DispatchNetwork) -> PhysicalLPSystem

Pure, deterministic, zero network or disk I/O. Does not implement shortage
objectives, fairness constraints, baseline algorithms, or Plan evaluation.
"""

from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass

import networkx as nx
import numpy as np
import scipy.sparse as sp

from contracts.python.models import Community, OptimizationRequest, Road


class GraphError(Exception):
    """Raised when dispatch graph or physical LP system inputs are internally corrupt."""


@dataclass(frozen=True, slots=True)
class DispatchNetwork:
    """Deterministic dispatch graph, reachability sets, and scenario demand matrix."""

    request: OptimizationRequest
    warehouse_id: str
    community_ids: tuple[str, ...]
    junction_ids: tuple[str, ...]
    node_ids: tuple[str, ...]
    edge_ids: tuple[str, ...]
    open_edge_ids: tuple[str, ...]
    scenario_ids: tuple[str, ...]
    graph: nx.MultiGraph
    reachable_community_ids: frozenset[str]
    unreachable_community_ids: frozenset[str]
    requirement_matrix: np.ndarray
    dispatch_budget_kg: float


@dataclass(frozen=True, slots=True)
class PhysicalLPSystem:
    """Deterministic sparse CSC linear-program physical constraint system."""

    network: DispatchNetwork
    n_communities: int
    n_open_edges: int
    n_base_vars: int
    x_index: dict[str, int]
    flow_fwd_index: dict[str, int]
    flow_rev_index: dict[str, int]
    flow_endpoints: dict[str, tuple[str, str]]
    edge_distances: np.ndarray
    A_eq_flow: sp.csc_matrix
    b_eq_flow: np.ndarray
    A_ub_phys: sp.csc_matrix
    b_ub_phys: np.ndarray
    base_bounds: list[tuple[float, float | None]]


def _require_finite_float(value: float, name: str) -> float:
    f = float(value)
    if not math.isfinite(f):
        raise GraphError(f"{name} must be finite, got {value!r}")
    return f


def _validate_graph_inputs(
    req: OptimizationRequest,
) -> tuple[
    dict[str, Community],
    tuple[str, ...],
    tuple[str, ...],
    tuple[str, ...],
    dict[str, Road],
    tuple[str, ...],
    tuple[str, ...],
    tuple[str, ...],
]:
    if not isinstance(req, OptimizationRequest):
        raise GraphError(f"Expected OptimizationRequest, got {type(req).__name__}")

    warehouse_id = req.warehouse_id
    if not warehouse_id:
        raise GraphError("warehouse_id must be non-empty")

    _require_finite_float(req.available_stock_kg, "available_stock_kg")
    _require_finite_float(req.dispatch_capacity_kg, "dispatch_capacity_kg")
    if req.available_stock_kg < 0.0:
        raise GraphError(f"available_stock_kg must be >= 0, got {req.available_stock_kg}")
    if req.dispatch_capacity_kg < 0.0:
        raise GraphError(f"dispatch_capacity_kg must be >= 0, got {req.dispatch_capacity_kg}")

    communities_by_id: dict[str, Community] = {}
    for community in req.communities:
        cid = community.id
        if cid in communities_by_id:
            raise GraphError(f"Duplicate community id: {cid!r}")
        if cid == warehouse_id:
            raise GraphError(f"Community id {cid!r} collides with warehouse_id")
        demand = _require_finite_float(community.daily_demand_kg, f"communities[{cid}].daily_demand_kg")
        stock = _require_finite_float(community.current_stock_kg, f"communities[{cid}].current_stock_kg")
        storage = _require_finite_float(
            community.storage_capacity_kg, f"communities[{cid}].storage_capacity_kg"
        )
        if demand <= 0.0:
            raise GraphError(f"Community {cid!r} daily_demand_kg must be > 0, got {demand}")
        if stock < 0.0 or storage < 0.0:
            raise GraphError(f"Community {cid!r} stock/storage must be >= 0")
        if stock > storage:
            raise GraphError(
                f"Community {cid!r} current_stock_kg ({stock}) exceeds storage_capacity_kg ({storage})"
            )
        communities_by_id[cid] = community

    if not communities_by_id:
        raise GraphError("OptimizationRequest must contain at least one community")

    junction_set: set[str] = set()
    for jid in req.junction_ids:
        if jid in junction_set:
            raise GraphError(f"Duplicate junction id: {jid!r}")
        if jid == warehouse_id:
            raise GraphError(f"Junction id {jid!r} collides with warehouse_id")
        if jid in communities_by_id:
            raise GraphError(f"Junction id {jid!r} collides with community id")
        junction_set.add(jid)

    community_ids = tuple(sorted(communities_by_id.keys()))
    junction_ids = tuple(sorted(junction_set))
    node_ids = tuple(sorted((warehouse_id, *community_ids, *junction_ids)))
    node_set = set(node_ids)

    roads_by_id: dict[str, Road] = {}
    for road in req.roads:
        rid = road.id
        if rid in roads_by_id:
            raise GraphError(f"Duplicate road id: {rid!r}")
        if road.from_id not in node_set:
            raise GraphError(f"Road {rid!r} from_id {road.from_id!r} is not a known node")
        if road.to_id not in node_set:
            raise GraphError(f"Road {rid!r} to_id {road.to_id!r} is not a known node")
        if road.from_id == road.to_id:
            raise GraphError(f"Road {rid!r} cannot be a self-loop on {road.from_id!r}")
        dist = _require_finite_float(road.distance_km, f"roads[{rid}].distance_km")
        cap = _require_finite_float(road.dispatch_capacity_kg, f"roads[{rid}].dispatch_capacity_kg")
        if dist <= 0.0:
            raise GraphError(f"Road {rid!r} distance_km must be > 0, got {dist}")
        if cap < 0.0:
            raise GraphError(f"Road {rid!r} dispatch_capacity_kg must be >= 0, got {cap}")
        roads_by_id[rid] = road

    edge_ids = tuple(sorted(roads_by_id.keys()))
    open_edge_ids = tuple(
        rid
        for rid in edge_ids
        if roads_by_id[rid].dispatch_open and float(roads_by_id[rid].dispatch_capacity_kg) > 0.0
    )

    scenario_ids_list: list[str] = []
    seen_scenarios: set[str] = set()
    community_set = set(community_ids)
    for scenario in req.scenarios:
        sid = scenario.id
        if sid in seen_scenarios:
            raise GraphError(f"Duplicate scenario id: {sid!r}")
        seen_scenarios.add(sid)
        scenario_ids_list.append(sid)

        iso_keys = set(scenario.isolation_days_by_community.keys())
        if iso_keys != community_set:
            raise GraphError(
                f"Scenario {sid!r} isolation_days_by_community keys do not match communities"
            )
        for cid, days in scenario.isolation_days_by_community.items():
            if days < 0 or days > req.planning_horizon_days:
                raise GraphError(
                    f"Scenario {sid!r} community {cid!r} isolation_days ({days}) out of [0, {req.planning_horizon_days}]"
                )

    if not scenario_ids_list:
        raise GraphError("OptimizationRequest must contain at least one scenario")

    return (
        communities_by_id,
        community_ids,
        junction_ids,
        node_ids,
        roads_by_id,
        edge_ids,
        open_edge_ids,
        tuple(scenario_ids_list),
    )


def build_dispatch_graph(req: OptimizationRequest) -> DispatchNetwork:
    """Build deterministic undirected MultiGraph, reachability sets, and demand matrix."""
    (
        communities_by_id,
        community_ids,
        junction_ids,
        node_ids,
        roads_by_id,
        edge_ids,
        open_edge_ids,
        scenario_ids,
    ) = _validate_graph_inputs(req)

    graph = nx.MultiGraph()
    graph.add_node(req.warehouse_id, node_type="warehouse")
    for cid in community_ids:
        graph.add_node(cid, node_type="community", community=communities_by_id[cid])
    for jid in junction_ids:
        graph.add_node(jid, node_type="junction")

    for rid in edge_ids:
        road = roads_by_id[rid]
        graph.add_edge(
            road.from_id,
            road.to_id,
            key=rid,
            road_id=rid,
            from_id=road.from_id,
            to_id=road.to_id,
            distance_km=float(road.distance_km),
            dispatch_capacity_kg=float(road.dispatch_capacity_kg),
            dispatch_open=bool(road.dispatch_open),
        )

    # Reachability from warehouse uses only open roads with positive capacity.
    # Weather and scenario post_dispatch_closed_road_ids are contextual only.
    visited: set[str] = {req.warehouse_id}
    queue: deque[str] = deque([req.warehouse_id])
    while queue:
        u = queue.popleft()
        for v, key_dict in graph[u].items():
            if v in visited:
                continue
            if any(
                bool(attrs["dispatch_open"]) and float(attrs["dispatch_capacity_kg"]) > 0.0
                for attrs in key_dict.values()
            ):
                visited.add(v)
                queue.append(v)

    reachable_community_ids = frozenset(cid for cid in community_ids if cid in visited)
    unreachable_community_ids = frozenset(cid for cid in community_ids if cid not in visited)

    n_comm = len(community_ids)
    n_scen = len(scenario_ids)
    requirement_matrix = np.zeros((n_comm, n_scen), dtype=np.float64)
    for i, cid in enumerate(community_ids):
        daily_demand = float(communities_by_id[cid].daily_demand_kg)
        for s_idx, scenario in enumerate(req.scenarios):
            days = float(scenario.isolation_days_by_community[cid])
            requirement_matrix[i, s_idx] = daily_demand * days

    dispatch_budget_kg = float(min(req.available_stock_kg, req.dispatch_capacity_kg))

    return DispatchNetwork(
        request=req,
        warehouse_id=req.warehouse_id,
        community_ids=community_ids,
        junction_ids=junction_ids,
        node_ids=node_ids,
        edge_ids=edge_ids,
        open_edge_ids=open_edge_ids,
        scenario_ids=scenario_ids,
        graph=graph,
        reachable_community_ids=reachable_community_ids,
        unreachable_community_ids=unreachable_community_ids,
        requirement_matrix=requirement_matrix,
        dispatch_budget_kg=dispatch_budget_kg,
    )


def build_physical_flow_system(net: DispatchNetwork) -> PhysicalLPSystem:
    """Build deterministic sparse CSC flow-conservation and physical constraint matrices."""
    if not isinstance(net, DispatchNetwork):
        raise GraphError(f"Expected DispatchNetwork, got {type(net).__name__}")

    if net.community_ids != tuple(sorted(set(net.community_ids))) or not net.community_ids:
        raise GraphError("DispatchNetwork.community_ids must be non-empty, unique, and sorted")
    if net.junction_ids != tuple(sorted(set(net.junction_ids))):
        raise GraphError("DispatchNetwork.junction_ids must be unique and sorted")
    if net.open_edge_ids != tuple(sorted(set(net.open_edge_ids))):
        raise GraphError("DispatchNetwork.open_edge_ids must be unique and sorted")

    expected_nodes = tuple(sorted((net.warehouse_id, *net.community_ids, *net.junction_ids)))
    if net.node_ids != expected_nodes:
        raise GraphError("DispatchNetwork.node_ids is inconsistent with warehouse/community/junction IDs")

    community_set = set(net.community_ids)
    if (
        set(net.reachable_community_ids) | set(net.unreachable_community_ids) != community_set
        or set(net.reachable_community_ids) & set(net.unreachable_community_ids)
    ):
        raise GraphError("Reachable and unreachable community sets must partition community_ids")

    dispatch_budget = _require_finite_float(net.dispatch_budget_kg, "dispatch_budget_kg")
    if dispatch_budget < 0.0:
        raise GraphError(f"dispatch_budget_kg must be >= 0, got {dispatch_budget}")

    communities_by_id = {c.id: c for c in net.request.communities}
    if set(communities_by_id.keys()) != community_set:
        raise GraphError("DispatchNetwork.request.communities does not match community_ids")

    headroom_by_cid: dict[str, float] = {}
    for cid in net.community_ids:
        comm = communities_by_id[cid]
        stock = _require_finite_float(comm.current_stock_kg, f"communities[{cid}].current_stock_kg")
        storage = _require_finite_float(comm.storage_capacity_kg, f"communities[{cid}].storage_capacity_kg")
        if stock < 0.0 or storage < 0.0 or stock > storage:
            raise GraphError(
                f"Community {cid!r} has invalid stock/storage ({stock} / {storage})"
            )
        headroom_by_cid[cid] = storage - stock

    roads_by_id = {r.id: r for r in net.request.roads}
    node_set = set(net.node_ids)
    for rid in net.open_edge_ids:
        road = roads_by_id.get(rid)
        if road is None:
            raise GraphError(f"Open edge {rid!r} missing from request.roads")
        if not road.dispatch_open:
            raise GraphError(f"Open edge {rid!r} has dispatch_open=False")
        cap = _require_finite_float(road.dispatch_capacity_kg, f"roads[{rid}].dispatch_capacity_kg")
        dist = _require_finite_float(road.distance_km, f"roads[{rid}].distance_km")
        if cap <= 0.0 or dist <= 0.0:
            raise GraphError(f"Open edge {rid!r} must have positive capacity and distance")
        if road.from_id not in node_set or road.to_id not in node_set or road.from_id == road.to_id:
            raise GraphError(f"Open edge {rid!r} has invalid endpoints ({road.from_id!r}, {road.to_id!r})")

    n_communities = len(net.community_ids)
    n_open_edges = len(net.open_edge_ids)
    n_base_vars = n_communities + 2 * n_open_edges

    x_index: dict[str, int] = {cid: idx for idx, cid in enumerate(net.community_ids)}
    flow_fwd_index: dict[str, int] = {}
    flow_rev_index: dict[str, int] = {}
    flow_endpoints: dict[str, tuple[str, str]] = {}
    edge_distances = np.empty(n_open_edges, dtype=np.float64)

    for e_idx, rid in enumerate(net.open_edge_ids):
        road = roads_by_id[rid]
        fwd_idx = n_communities + 2 * e_idx
        rev_idx = fwd_idx + 1
        flow_fwd_index[rid] = fwd_idx
        flow_rev_index[rid] = rev_idx
        flow_endpoints[rid] = (road.from_id, road.to_id)
        edge_distances[e_idx] = float(road.distance_km)

    # Flow conservation equality constraints (A_eq_flow @ var == b_eq_flow):
    #   warehouse:    inflow(w) - outflow(w) + sum_i x_i = 0
    #   community i:  inflow(i) - outflow(i) - x_i       = 0
    #   junction j:   inflow(j) - outflow(j)             = 0
    n_nodes = len(net.node_ids)
    node_row = {nid: row_idx for row_idx, nid in enumerate(net.node_ids)}
    w_row = node_row[net.warehouse_id]

    eq_rows: list[int] = []
    eq_cols: list[int] = []
    eq_data: list[float] = []

    for cid in net.community_ids:
        col = x_index[cid]
        eq_rows.append(w_row)
        eq_cols.append(col)
        eq_data.append(1.0)

        eq_rows.append(node_row[cid])
        eq_cols.append(col)
        eq_data.append(-1.0)

    for rid in net.open_edge_ids:
        u_id, v_id = flow_endpoints[rid]
        u_row = node_row[u_id]
        v_row = node_row[v_id]
        fwd_col = flow_fwd_index[rid]
        rev_col = flow_rev_index[rid]

        # Forward flow u -> v: leaves u (-1), enters v (+1)
        eq_rows.extend((u_row, v_row))
        eq_cols.extend((fwd_col, fwd_col))
        eq_data.extend((-1.0, 1.0))

        # Reverse flow v -> u: enters u (+1), leaves v (-1)
        eq_rows.extend((u_row, v_row))
        eq_cols.extend((rev_col, rev_col))
        eq_data.extend((1.0, -1.0))

    A_eq_flow = sp.csc_matrix(
        (np.asarray(eq_data, dtype=np.float64), (eq_rows, eq_cols)),
        shape=(n_nodes, n_base_vars),
        dtype=np.float64,
    )
    A_eq_flow.sum_duplicates()
    A_eq_flow.sort_indices()
    b_eq_flow = np.zeros(n_nodes, dtype=np.float64)

    # Physical inequality constraints (A_ub_phys @ var <= b_ub_phys):
    #   Row 0: global dispatch budget: sum_i x_i <= B
    #   Rows 1..C: community storage cap: x_i <= K_i - b_i
    #   Rows 1+C..1+C+E-1: shared bidirectional road cap: f_uv,e + f_vu,e <= C_e
    ub_rows: list[int] = []
    ub_cols: list[int] = []
    ub_data: list[float] = []
    b_ub_list: list[float] = []

    # Row 0: global dispatch budget
    for cid in net.community_ids:
        ub_rows.append(0)
        ub_cols.append(x_index[cid])
        ub_data.append(1.0)
    b_ub_list.append(dispatch_budget)

    # Rows 1..C: community storage headroom
    for c_idx, cid in enumerate(net.community_ids):
        row = 1 + c_idx
        ub_rows.append(row)
        ub_cols.append(x_index[cid])
        ub_data.append(1.0)
        b_ub_list.append(headroom_by_cid[cid])

    # Rows 1+C..1+C+E-1: shared bidirectional road capacities
    edge_row_offset = 1 + n_communities
    for e_idx, rid in enumerate(net.open_edge_ids):
        row = edge_row_offset + e_idx
        ub_rows.extend((row, row))
        ub_cols.extend((flow_fwd_index[rid], flow_rev_index[rid]))
        ub_data.extend((1.0, 1.0))
        b_ub_list.append(float(roads_by_id[rid].dispatch_capacity_kg))

    n_ub_rows = 1 + n_communities + n_open_edges
    A_ub_phys = sp.csc_matrix(
        (np.asarray(ub_data, dtype=np.float64), (ub_rows, ub_cols)),
        shape=(n_ub_rows, n_base_vars),
        dtype=np.float64,
    )
    A_ub_phys.sum_duplicates()
    A_ub_phys.sort_indices()
    b_ub_phys = np.asarray(b_ub_list, dtype=np.float64)

    # Variable bounds:
    #   Unreachable community allocations fixed to (0.0, 0.0)
    #   Reachable community allocations bounded by [0.0, K_i - b_i]
    #   Directed edge flows bounded by [0.0, C_e]
    base_bounds: list[tuple[float, float | None]] = []
    for cid in net.community_ids:
        if cid in net.unreachable_community_ids:
            base_bounds.append((0.0, 0.0))
        else:
            base_bounds.append((0.0, headroom_by_cid[cid]))

    for rid in net.open_edge_ids:
        cap = float(roads_by_id[rid].dispatch_capacity_kg)
        base_bounds.append((0.0, cap))
        base_bounds.append((0.0, cap))

    return PhysicalLPSystem(
        network=net,
        n_communities=n_communities,
        n_open_edges=n_open_edges,
        n_base_vars=n_base_vars,
        x_index=x_index,
        flow_fwd_index=flow_fwd_index,
        flow_rev_index=flow_rev_index,
        flow_endpoints=flow_endpoints,
        edge_distances=edge_distances,
        A_eq_flow=A_eq_flow,
        b_eq_flow=b_eq_flow,
        A_ub_phys=A_ub_phys,
        b_ub_phys=b_ub_phys,
        base_bounds=base_bounds,
    )
