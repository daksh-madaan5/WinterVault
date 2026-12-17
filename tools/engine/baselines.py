"""Deterministic iterative water-filling baselines and operator feasibility (WP06-B).

Pure, zero-I/O baseline generation and operator allocation physical-flow
verification using SciPy HiGHS on top of WP04's PhysicalLPSystem.
Does not import evaluator.py or compute serialized Plan metrics.
"""

from __future__ import annotations

import math
from time import monotonic
from typing import Literal

import numpy as np
import scipy.sparse as sp
from scipy.optimize import OptimizeResult, linprog

from contracts.python import Allocation
from contracts.python.engine_types import RawSolution, SolverStatus
from tools.engine.graph import DispatchNetwork, PhysicalLPSystem


_SYSTEM_BASELINES: tuple[Literal["population", "equal", "gap"], ...] = (
    "population",
    "equal",
    "gap",
)


class OperatorInfeasibleError(Exception):
    """Raised when operator-supplied allocations violate validation or physical feasibility."""

    def __init__(self, details: list[str] | str) -> None:
        if isinstance(details, str):
            self.details = [details]
        else:
            self.details = list(details)
        preview = "; ".join(self.details[:5])
        suffix = f": {preview}" if preview else ""
        super().__init__(
            f"Operator allocations are physically infeasible ({len(self.details)} issue(s)){suffix}"
        )


class SolverTimeoutError(Exception):
    """Raised when the shared monotonic solver deadline is exceeded."""


def _eps_lex(z_star: float) -> float:
    """ADR 012 lexicographic objective tolerance in kg."""
    return max(1e-7, min(1e-2, 1e-9 * abs(z_star)))


def _is_finite_number(value: object) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(float(value))
    )


def _run_highs(
    c: np.ndarray,
    A_ub: sp.csc_matrix,
    b_ub: np.ndarray,
    A_eq: sp.csc_matrix,
    b_eq: np.ndarray,
    bounds: list[tuple[float, float | None]],
    time_limit: float,
) -> OptimizeResult:
    """Invoke SciPy HiGHS LP solver with sparse CSC matrices and explicit time limit."""
    return linprog(
        c=c,
        A_ub=A_ub,
        b_ub=b_ub,
        A_eq=A_eq,
        b_eq=b_eq,
        bounds=bounds,
        method="highs",
        options={"time_limit": float(time_limit)},
    )


def _classify_highs_result(
    res: OptimizeResult,
    expected_n_vars: int,
    stage_name: str,
) -> tuple[SolverStatus, str | None]:
    """Map HiGHS OptimizeResult to internal SolverStatus and optional diagnostic message."""
    status_code = getattr(res, "status", None)
    message = str(getattr(res, "message", "") or "").strip()

    if status_code == 1:
        return "timeout", f"{stage_name} exceeded solver time or iteration limit ({message})"
    if status_code == 2:
        return "infeasible", f"{stage_name} is primal infeasible ({message})"
    if status_code == 3:
        return "error", f"{stage_name} reported unbounded LP ({message})"
    if status_code == 4:
        return "error", f"{stage_name} encountered numerical difficulties ({message})"
    if status_code != 0 or not bool(getattr(res, "success", False)):
        return "error", f"{stage_name} failed with HiGHS status={status_code!r} ({message})"

    x = getattr(res, "x", None)
    if x is None:
        return "error", f"{stage_name} returned optimal status without primal vector"
    x_arr = np.asarray(x, dtype=np.float64)
    if x_arr.ndim != 1 or x_arr.shape[0] != expected_n_vars or not np.all(np.isfinite(x_arr)):
        return "error", f"{stage_name} returned non-finite or malformed primal vector"

    return "optimal", None


def _extract_raw_edge_flows(
    net: DispatchNetwork,
    system: PhysicalLPSystem,
    x_vec: np.ndarray,
) -> dict[str, tuple[str, str, float, float]]:
    """Extract raw bidirectional flows for all open edges in deterministic order."""
    raw_edge_flows: dict[str, tuple[str, str, float, float]] = {}
    for rid in net.open_edge_ids:
        u_id, v_id = system.flow_endpoints[rid]
        f_uv = float(x_vec[system.flow_fwd_index[rid]])
        f_vu = float(x_vec[system.flow_rev_index[rid]])
        raw_edge_flows[rid] = (u_id, v_id, f_uv, f_vu)
    return raw_edge_flows


def _validate_operator_allocations(
    net: DispatchNetwork,
    allocations: list[Allocation],
) -> dict[str, float]:
    """Validate operator allocations structurally and against local/global physical caps."""
    errors: list[str] = []
    expected_cids = set(net.community_ids)
    comm_by_id = {c.id: c for c in net.request.communities}

    alloc_by_id: dict[str, float] = {}
    for idx, alloc in enumerate(allocations):
        cid = getattr(alloc, "community_id", None)
        qty_raw = getattr(alloc, "quantity_kg", None)
        if not isinstance(cid, str) or not cid:
            errors.append(f"Allocation at index {idx} has invalid community_id {cid!r}")
            continue
        if cid not in expected_cids:
            errors.append(f"Unknown community_id {cid!r} in operator allocations")
            continue
        if cid in alloc_by_id:
            errors.append(f"Duplicate community_id {cid!r} in operator allocations")
            continue
        if not _is_finite_number(qty_raw):
            errors.append(f"Non-finite quantity_kg for community {cid!r}: {qty_raw!r}")
            continue
        qty = float(qty_raw)
        if qty < 0.0:
            errors.append(f"Negative quantity_kg for community {cid!r}: {qty}")
            continue
        alloc_by_id[cid] = 0.0 if qty == 0.0 else qty

    for missing_cid in sorted(expected_cids - set(alloc_by_id.keys())):
        if not any(f"community {missing_cid!r}" in e for e in errors):
            errors.append(f"Missing allocation for community {missing_cid!r}")

    if errors:
        raise OperatorInfeasibleError(errors)

    for cid in net.community_ids:
        qty = alloc_by_id[cid]
        if cid in net.unreachable_community_ids and qty > 0.0:
            errors.append(
                f"Unreachable community {cid!r} cannot receive positive allocation ({qty} kg)"
            )
            continue
        comm = comm_by_id[cid]
        headroom = max(0.0, float(comm.storage_capacity_kg) - float(comm.current_stock_kg))
        if qty > headroom:
            errors.append(
                f"Community {cid!r} allocation ({qty} kg) exceeds available storage headroom ({headroom} kg)"
            )

    total_allocated = sum(alloc_by_id.values())
    budget = float(net.dispatch_budget_kg)
    if total_allocated > budget + 1e-12 * max(1.0, budget):
        errors.append(
            f"Total operator allocation ({total_allocated} kg) exceeds dispatch budget ({budget} kg)"
        )

    if errors:
        raise OperatorInfeasibleError(errors)

    return alloc_by_id


def validate_and_solve_operator_raw(
    net: DispatchNetwork,
    system: PhysicalLPSystem,
    allocations: list[Allocation],
    deadline: float,
) -> RawSolution:
    """Validate operator allocations and solve minimum-distance physical flow feasibility LP."""
    start_time = monotonic()
    alloc_by_id = _validate_operator_allocations(net, allocations)

    remaining = deadline - monotonic()
    if remaining <= 0.0:
        raise SolverTimeoutError("Shared solver deadline expired before operator feasibility LP")

    op_bounds = list(system.base_bounds)
    for cid in net.community_ids:
        qty = alloc_by_id[cid]
        op_bounds[system.x_index[cid]] = (qty, qty)

    c_dist = np.zeros(system.n_base_vars, dtype=np.float64)
    for e_idx, rid in enumerate(net.open_edge_ids):
        dist = float(system.edge_distances[e_idx])
        c_dist[system.flow_fwd_index[rid]] = dist
        c_dist[system.flow_rev_index[rid]] = dist

    res = _run_highs(
        c=c_dist,
        A_ub=system.A_ub_phys,
        b_ub=system.b_ub_phys,
        A_eq=system.A_eq_flow,
        b_eq=system.b_eq_flow,
        bounds=op_bounds,
        time_limit=remaining,
    )

    status, msg = _classify_highs_result(res, system.n_base_vars, "Operator feasibility LP")
    if status == "timeout":
        raise SolverTimeoutError(msg or "Operator feasibility LP exceeded shared deadline")
    if status == "infeasible":
        raise OperatorInfeasibleError(
            [
                "Operator allocations are physically unroutable under road capacities and flow conservation"
            ]
        )
    if status != "optimal":
        raise RuntimeError(msg or "Operator feasibility LP failed with solver error")

    x_vec = np.asarray(res.x, dtype=np.float64)
    total_allocated = max(0.0, sum(alloc_by_id.values()))
    total_distance = max(0.0, float(np.dot(c_dist, x_vec)))
    if not (math.isfinite(total_allocated) and math.isfinite(total_distance)):
        raise RuntimeError("Operator feasibility LP produced non-finite objective values")

    warnings: list[str] = []
    unused_budget = float(net.dispatch_budget_kg) - total_allocated
    if unused_budget > 1e-6:
        warnings.append(
            f"Operator plan leaves {unused_budget:.2f} kg of {net.dispatch_budget_kg:.2f} kg dispatch budget unused."
        )

    runtime_ms = max(0.0, (monotonic() - start_time) * 1000.0)
    return RawSolution(
        strategy="operator",
        allocations_by_id=dict(alloc_by_id),
        raw_edge_flows=_extract_raw_edge_flows(net, system, x_vec),
        solver_status="optimal",
        objective_values={
            "total_allocated_kg": total_allocated,
            "total_distance_kg": total_distance,
        },
        warnings=warnings,
        runtime_ms=runtime_ms,
    )


def _compute_strategy_weights_and_ceilings(
    net: DispatchNetwork,
    strategy: Literal["population", "equal", "gap"],
) -> tuple[dict[str, float], dict[str, float]]:
    """Compute per-community non-negative weights w_i and ceilings ceil_i."""
    comm_by_id = {c.id: c for c in net.request.communities}
    weights_by_id: dict[str, float] = {}
    ceil_by_id: dict[str, float] = {}
    scenario_weights = np.asarray([float(s.weight) for s in net.request.scenarios], dtype=np.float64)

    for i, cid in enumerate(net.community_ids):
        if cid not in net.reachable_community_ids:
            weights_by_id[cid] = 0.0
            ceil_by_id[cid] = 0.0
            continue

        comm = comm_by_id[cid]
        b_i = float(comm.current_stock_kg)
        k_i = float(comm.storage_capacity_kg)
        storage_headroom = max(0.0, k_i - b_i)
        d_row = net.requirement_matrix[i, :]

        if strategy == "population":
            max_need = float(np.max(np.maximum(0.0, d_row - b_i)))
            weights_by_id[cid] = float(comm.population)
            ceil_by_id[cid] = min(storage_headroom, max_need)
        elif strategy == "equal":
            max_need = float(np.max(np.maximum(0.0, d_row - b_i)))
            weights_by_id[cid] = 1.0
            ceil_by_id[cid] = min(storage_headroom, max_need)
        elif strategy == "gap":
            weighted_req = float(np.dot(scenario_weights, d_row))
            g_i = max(0.0, weighted_req - b_i)
            weights_by_id[cid] = g_i
            ceil_by_id[cid] = min(storage_headroom, g_i)
        else:
            raise ValueError(f"Unsupported baseline strategy: {strategy!r}")

    return weights_by_id, ceil_by_id


def iterative_water_filling(
    community_ids: tuple[str, ...],
    reachable_ids: frozenset[str],
    budget_kg: float,
    weights_by_id: dict[str, float],
    ceil_by_id: dict[str, float],
) -> dict[str, float]:
    """ADR 013 deterministic iterative water-filling in sorted community ID order."""
    sorted_ids = tuple(sorted(community_ids))
    targets: dict[str, float] = {cid: 0.0 for cid in sorted_ids}
    remaining = max(0.0, float(budget_kg))
    if remaining <= 0.0:
        return targets

    eligible: list[str] = [
        cid
        for cid in sorted_ids
        if cid in reachable_ids
        and ceil_by_id.get(cid, 0.0) > 0.0
        and weights_by_id.get(cid, 0.0) > 0.0
    ]
    if not eligible:
        return targets

    max_rounds = len(sorted_ids)
    for _ in range(max_rounds):
        if remaining <= 0.0 or not eligible:
            break

        total_weight = sum(weights_by_id[cid] for cid in eligible)
        if total_weight <= 0.0:
            break

        deltas: dict[str, float] = {}
        headrooms: dict[str, float] = {}
        capped: list[str] = []

        for cid in eligible:
            headroom = max(0.0, ceil_by_id[cid] - targets[cid])
            delta = remaining * (weights_by_id[cid] / total_weight)
            deltas[cid] = delta
            headrooms[cid] = headroom
            if delta >= headroom:
                capped.append(cid)

        if capped:
            capped_set = set(capped)
            sum_capped = 0.0
            for cid in capped:
                sum_capped += headrooms[cid]
                targets[cid] = ceil_by_id[cid]
            remaining = max(0.0, remaining - sum_capped)
            eligible = [cid for cid in eligible if cid not in capped_set]
        else:
            for cid in eligible:
                targets[cid] = min(ceil_by_id[cid], targets[cid] + deltas[cid])
            remaining = 0.0
            break

    return targets


def _solve_l1_projection_and_flows(
    net: DispatchNetwork,
    system: PhysicalLPSystem,
    strategy: Literal["population", "equal", "gap"],
    targets: dict[str, float],
    ceil_by_id: dict[str, float],
    deadline: float,
) -> RawSolution:
    """Project water-filling targets via two-stage L1 + minimum-distance LP."""
    start_time = monotonic()
    target_sum = sum(targets.values())
    warnings: list[str] = []

    if target_sum <= 0.0:
        if net.dispatch_budget_kg > 1e-6:
            warnings.append(
                f"Baseline '{strategy}' allocated 0.00 kg (no eligible reachable community with positive weight and capacity); "
                f"{net.dispatch_budget_kg:.2f} kg dispatch budget unused."
            )
        runtime_ms = max(0.0, (monotonic() - start_time) * 1000.0)
        return RawSolution(
            strategy=strategy,
            allocations_by_id={cid: 0.0 for cid in net.community_ids},
            raw_edge_flows={},
            solver_status="optimal",
            objective_values={
                "total_allocated_kg": 0.0,
                "total_distance_kg": 0.0,
                "l1_deviation_kg": 0.0,
            },
            warnings=warnings,
            runtime_ms=runtime_ms,
        )

    n_comm = system.n_communities
    n_base = system.n_base_vars
    n_dev = 2 * n_comm
    n_vars = n_base + n_dev

    # Equality constraints:
    #   1) Flow conservation (padded for d_i^+, d_i^-)
    #   2) x_i - d_i^+ + d_i^- = t_i for each community i
    n_flow_eq = system.A_eq_flow.shape[0]
    A_eq_flow_padded = sp.hstack(
        [system.A_eq_flow, sp.csc_matrix((n_flow_eq, n_dev), dtype=np.float64)],
        format="csc",
    )

    dev_rows: list[int] = []
    dev_cols: list[int] = []
    dev_data: list[float] = []
    b_eq_dev = np.empty(n_comm, dtype=np.float64)

    for i, cid in enumerate(net.community_ids):
        x_col = system.x_index[cid]
        d_pos_col = n_base + 2 * i
        d_neg_col = d_pos_col + 1
        dev_rows.extend((i, i, i))
        dev_cols.extend((x_col, d_pos_col, d_neg_col))
        dev_data.extend((1.0, -1.0, 1.0))
        b_eq_dev[i] = float(targets[cid])

    A_eq_dev = sp.csc_matrix(
        (np.asarray(dev_data, dtype=np.float64), (dev_rows, dev_cols)),
        shape=(n_comm, n_vars),
        dtype=np.float64,
    )
    A_eq = sp.vstack([A_eq_flow_padded, A_eq_dev], format="csc")
    A_eq.sum_duplicates()
    A_eq.sort_indices()
    b_eq = np.concatenate([np.asarray(system.b_eq_flow, dtype=np.float64), b_eq_dev])

    # Inequality constraints: physical constraints padded for d_i^+, d_i^-
    n_phys_ub = system.A_ub_phys.shape[0]
    A_ub_a = sp.hstack(
        [system.A_ub_phys, sp.csc_matrix((n_phys_ub, n_dev), dtype=np.float64)],
        format="csc",
    )
    b_ub_a = np.asarray(system.b_ub_phys, dtype=np.float64)

    bounds: list[tuple[float, float | None]] = list(system.base_bounds) + [
        (0.0, None) for _ in range(n_dev)
    ]
    for cid in net.community_ids:
        bounds[system.x_index[cid]] = (0.0, float(ceil_by_id[cid]))

    # Stage A: minimize L1 deviation sum_i (d_i^+ + d_i^-)
    c_a = np.zeros(n_vars, dtype=np.float64)
    c_a[n_base:] = 1.0

    remaining = deadline - monotonic()
    if remaining <= 0.0:
        raise SolverTimeoutError(f"Shared solver deadline expired before {strategy} baseline Stage A")

    res_a = _run_highs(c_a, A_ub_a, b_ub_a, A_eq, b_eq, bounds, remaining)
    status_a, msg_a = _classify_highs_result(res_a, n_vars, f"Baseline {strategy} Stage A")
    if status_a == "timeout":
        raise SolverTimeoutError(msg_a or f"Baseline {strategy} Stage A exceeded shared deadline")
    if status_a != "optimal":
        raise RuntimeError(msg_a or f"Baseline {strategy} Stage A failed")

    x_a = np.asarray(res_a.x, dtype=np.float64)
    z_a_star = max(0.0, float(np.dot(c_a, x_a)))
    if not math.isfinite(z_a_star):
        raise RuntimeError(f"Baseline {strategy} Stage A produced non-finite objective")

    # Stage B: minimize transport distance subject to L1 deviation <= Z_A* + eps_lex(Z_A*)
    cap_row = sp.csc_matrix(c_a.reshape(1, -1), dtype=np.float64)
    A_ub_b = sp.vstack([A_ub_a, cap_row], format="csc")
    A_ub_b.sum_duplicates()
    A_ub_b.sort_indices()
    b_ub_b = np.append(b_ub_a, z_a_star + _eps_lex(z_a_star))

    c_b = np.zeros(n_vars, dtype=np.float64)
    for e_idx, rid in enumerate(net.open_edge_ids):
        dist = float(system.edge_distances[e_idx])
        c_b[system.flow_fwd_index[rid]] = dist
        c_b[system.flow_rev_index[rid]] = dist

    remaining = deadline - monotonic()
    if remaining <= 0.0:
        raise SolverTimeoutError(f"Shared solver deadline expired before {strategy} baseline Stage B")

    res_b = _run_highs(c_b, A_ub_b, b_ub_b, A_eq, b_eq, bounds, remaining)
    status_b, msg_b = _classify_highs_result(res_b, n_vars, f"Baseline {strategy} Stage B")
    if status_b == "timeout":
        raise SolverTimeoutError(msg_b or f"Baseline {strategy} Stage B exceeded shared deadline")
    if status_b != "optimal":
        raise RuntimeError(msg_b or f"Baseline {strategy} Stage B failed")

    x_b = np.asarray(res_b.x, dtype=np.float64)
    allocations_by_id: dict[str, float] = {}
    for cid in net.community_ids:
        if cid in net.unreachable_community_ids or ceil_by_id[cid] <= 0.0:
            allocations_by_id[cid] = 0.0
        else:
            allocations_by_id[cid] = float(x_b[system.x_index[cid]])

    total_allocated = max(0.0, sum(allocations_by_id.values()))
    total_distance = max(0.0, float(np.dot(c_b, x_b)))
    l1_deviation = max(0.0, float(np.dot(c_a, x_b)))
    if not (
        math.isfinite(total_allocated)
        and math.isfinite(total_distance)
        and math.isfinite(l1_deviation)
    ):
        raise RuntimeError(f"Baseline {strategy} Stage B produced non-finite objective")

    unused_budget = float(net.dispatch_budget_kg) - total_allocated
    if unused_budget > 1e-6:
        warnings.append(
            f"Baseline '{strategy}' left {unused_budget:.2f} kg of {net.dispatch_budget_kg:.2f} kg dispatch budget unused "
            f"due to per-community ceilings, unreachable communities, or road capacity constraints."
        )

    runtime_ms = max(0.0, (monotonic() - start_time) * 1000.0)
    return RawSolution(
        strategy=strategy,
        allocations_by_id=allocations_by_id,
        raw_edge_flows=_extract_raw_edge_flows(net, system, x_b),
        solver_status="optimal",
        objective_values={
            "total_allocated_kg": total_allocated,
            "total_distance_kg": total_distance,
            "l1_deviation_kg": l1_deviation,
        },
        warnings=warnings,
        runtime_ms=runtime_ms,
    )


def _validate_pre_solved_operator_raw(
    net: DispatchNetwork,
    system: PhysicalLPSystem,
    operator_allocations: list[Allocation],
    pre_solved: RawSolution,
) -> None:
    """Verify that pre_solved_operator_raw matches request communities, strategy, quantities, and flows."""
    if not isinstance(pre_solved, RawSolution):
        raise ValueError("pre_solved_operator_raw must be a RawSolution")
    if pre_solved.strategy != "operator":
        raise ValueError(
            f"pre_solved_operator_raw strategy must be 'operator', got {pre_solved.strategy!r}"
        )
    if pre_solved.solver_status != "optimal":
        raise ValueError(
            f"pre_solved_operator_raw solver_status must be 'optimal', got {pre_solved.solver_status!r}"
        )

    expected_cids = set(net.community_ids)
    if set(pre_solved.allocations_by_id.keys()) != expected_cids:
        raise ValueError("pre_solved_operator_raw community IDs do not match request community_ids")

    op_map: dict[str, float] = {}
    for alloc in operator_allocations:
        if alloc.community_id in op_map or alloc.community_id not in expected_cids:
            raise ValueError("operator_allocations does not match request community_ids")
        op_map[alloc.community_id] = float(alloc.quantity_kg)

    if set(op_map.keys()) != expected_cids:
        raise ValueError("operator_allocations missing one or more request community_ids")

    for cid in net.community_ids:
        if abs(float(pre_solved.allocations_by_id[cid]) - op_map[cid]) > 1e-12:
            raise ValueError(
                f"pre_solved_operator_raw allocation mismatch for community {cid!r}"
            )

    if not isinstance(pre_solved.raw_edge_flows, dict):
        raise ValueError("pre_solved_operator_raw.raw_edge_flows must be a dict")

    open_edge_set = set(net.open_edge_ids)
    for rid, entry in pre_solved.raw_edge_flows.items():
        if rid not in open_edge_set:
            raise ValueError(
                f"pre_solved_operator_raw contains unknown or non-open road_id {rid!r}"
            )
        if not isinstance(entry, tuple) or len(entry) != 4:
            raise ValueError(
                f"pre_solved_operator_raw flow entry for road {rid!r} must be a 4-tuple"
            )
        u_id, v_id, f_uv, f_vu = entry
        expected_endpoints = system.flow_endpoints[rid]
        if (u_id, v_id) != expected_endpoints:
            raise ValueError(
                f"pre_solved_operator_raw endpoint mismatch for road {rid!r}: "
                f"got {(u_id, v_id)!r}, expected {expected_endpoints!r}"
            )
        if not _is_finite_number(f_uv) or not _is_finite_number(f_vu):
            raise ValueError(
                f"pre_solved_operator_raw contains non-finite flow on road {rid!r}: ({f_uv!r}, {f_vu!r})"
            )
        if float(f_uv) < 0.0 or float(f_vu) < 0.0:
            raise ValueError(
                f"pre_solved_operator_raw contains negative flow on road {rid!r}: ({f_uv}, {f_vu})"
            )


def generate_baseline_raws(
    net: DispatchNetwork,
    system: PhysicalLPSystem,
    operator_allocations: list[Allocation] | None,
    deadline: float,
    pre_solved_operator_raw: RawSolution | None = None,
) -> list[RawSolution]:
    """Generate baseline RawSolutions in canonical order: [operator,] population, equal, gap."""
    results: list[RawSolution] = []

    if operator_allocations is not None:
        if pre_solved_operator_raw is not None:
            _validate_pre_solved_operator_raw(
                net, system, operator_allocations, pre_solved_operator_raw
            )
            results.append(pre_solved_operator_raw)
        else:
            results.append(
                validate_and_solve_operator_raw(
                    net=net,
                    system=system,
                    allocations=operator_allocations,
                    deadline=deadline,
                )
            )

    for strategy in _SYSTEM_BASELINES:
        weights_by_id, ceil_by_id = _compute_strategy_weights_and_ceilings(net, strategy)
        targets = iterative_water_filling(
            community_ids=net.community_ids,
            reachable_ids=net.reachable_community_ids,
            budget_kg=net.dispatch_budget_kg,
            weights_by_id=weights_by_id,
            ceil_by_id=ceil_by_id,
        )
        raw = _solve_l1_projection_and_flows(
            net=net,
            system=system,
            strategy=strategy,
            targets=targets,
            ceil_by_id=ceil_by_id,
            deadline=deadline,
        )
        results.append(raw)

    return results
