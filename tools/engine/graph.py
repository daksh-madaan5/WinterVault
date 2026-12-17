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
    raise NotImplementedError("Physical LP constraint builder implemented in next WP04 step")
