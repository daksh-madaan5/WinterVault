"""Deterministic three-stage lexicographic LP optimizer and coverage diagnostic (WP05).

Pure, zero-I/O optimization engine using SciPy HiGHS on top of WP04's
PhysicalLPSystem. Does not import evaluator.py or compute serialized Plan metrics.
"""

from __future__ import annotations

import math
from time import monotonic

import numpy as np
import scipy.sparse as sp
from scipy.optimize import OptimizeResult, linprog

from contracts.python.engine_types import RawSolution, RawSolveOutcome, SolverStatus
from tools.engine.graph import DispatchNetwork, PhysicalLPSystem


_ALPHA_CLAMP_TOL = 1e-8


def _eps_lex(z_star: float) -> float:
    """ADR 012 lexicographic objective tolerance in kg."""
    return max(1e-7, min(1e-2, 1e-9 * abs(z_star)))


def _build_optimization_matrices(
    net: DispatchNetwork,
    system: PhysicalLPSystem,
) -> tuple[
    sp.csc_matrix,
    np.ndarray,
    sp.csc_matrix,
    np.ndarray,
    list[tuple[float, float | None]],
    np.ndarray,
    np.ndarray,
    np.ndarray,
]:
    """Assemble sparse CSC matrices and stage objective vectors from PhysicalLPSystem."""
    n_comm = system.n_communities
    n_scen = len(net.scenario_ids)
    n_shortfall = n_comm * n_scen
    n_base = system.n_base_vars
    n_vars = n_base + n_shortfall

    comm_by_id = {c.id: c for c in net.request.communities}
    alpha_target = float(net.request.minimum_coverage_target)

    # Equality constraints: pad A_eq_flow with zeros for shortfall variables u_{is}.
    n_eq_rows = system.A_eq_flow.shape[0]
    A_eq = sp.hstack(
        [system.A_eq_flow, sp.csc_matrix((n_eq_rows, n_shortfall), dtype=np.float64)],
        format="csc",
    )
    b_eq = np.asarray(system.b_eq_flow, dtype=np.float64)

    # Physical inequality constraints padded for shortfall variables.
    n_phys_ub = system.A_ub_phys.shape[0]
    A_ub_phys_padded = sp.hstack(
        [system.A_ub_phys, sp.csc_matrix((n_phys_ub, n_shortfall), dtype=np.float64)],
        format="csc",
    )

    # Shortfall and hard minimum coverage inequality rows.
    ub_rows: list[int] = []
    ub_cols: list[int] = []
    ub_data: list[float] = []
    b_ub_extra: list[float] = []

    row_idx = 0
    for i, cid in enumerate(net.community_ids):
        x_col = system.x_index[cid]
        b_i = float(comm_by_id[cid].current_stock_kg)
        for s in range(n_scen):
            d_is = float(net.requirement_matrix[i, s])
            u_col = n_base + i * n_scen + s

            # Shortfall constraint: u_{is} >= D_{is} - b_i - x_i  <=>  -x_i - u_{is} <= b_i - D_{is}
            ub_rows.extend((row_idx, row_idx))
            ub_cols.extend((x_col, u_col))
            ub_data.extend((-1.0, -1.0))
            b_ub_extra.append(b_i - d_is)
            row_idx += 1

            # Hard minimum coverage constraint for D_{is} > 0:
            # b_i + x_i >= alpha * D_{is}  <=>  -x_i <= b_i - alpha * D_{is}
            if d_is > 0.0 and alpha_target > 0.0:
                ub_rows.append(row_idx)
                ub_cols.append(x_col)
                ub_data.append(-1.0)
                b_ub_extra.append(b_i - alpha_target * d_is)
                row_idx += 1

    A_ub_extra = sp.csc_matrix(
        (np.asarray(ub_data, dtype=np.float64), (ub_rows, ub_cols)),
        shape=(row_idx, n_vars),
        dtype=np.float64,
    )
    A_ub = sp.vstack([A_ub_phys_padded, A_ub_extra], format="csc")
    A_ub.sum_duplicates()
    A_ub.sort_indices()
    b_ub = np.concatenate([np.asarray(system.b_ub_phys, dtype=np.float64), np.asarray(b_ub_extra, dtype=np.float64)])

    bounds: list[tuple[float, float | None]] = list(system.base_bounds) + [
        (0.0, None) for _ in range(n_shortfall)
    ]

    # Stage 1 objective: minimize sum_s p_s * sum_i u_{is}
    c1 = np.zeros(n_vars, dtype=np.float64)
    for s, scenario in enumerate(net.request.scenarios):
        p_s = float(scenario.weight)
        for i in range(n_comm):
            c1[n_base + i * n_scen + s] = p_s

    # Stage 2 objective: minimize sum_i x_i
    c2 = np.zeros(n_vars, dtype=np.float64)
    for cid in net.community_ids:
        c2[system.x_index[cid]] = 1.0

    # Stage 3 objective: minimize sum_e distance_e * (f_uv,e + f_vu,e)
    c3 = np.zeros(n_vars, dtype=np.float64)
    for e_idx, rid in enumerate(net.open_edge_ids):
        dist = float(system.edge_distances[e_idx])
        c3[system.flow_fwd_index[rid]] = dist
        c3[system.flow_rev_index[rid]] = dist

    return A_eq, b_eq, A_ub, b_ub, bounds, c1, c2, c3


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


def solve_max_feasible_coverage(
    net: DispatchNetwork,
    system: PhysicalLPSystem,
    deadline: float,
) -> float | None:
    """Solve bounded diagnostic LP maximizing minimum coverage alpha in [0, 1]."""
    remaining = deadline - monotonic()
    if remaining <= 0.0:
        return None

    n_base = system.n_base_vars
    n_vars = n_base + 1  # Append scalar alpha at index n_base
    alpha_col = n_base

    n_eq_rows = system.A_eq_flow.shape[0]
    A_eq = sp.hstack(
        [system.A_eq_flow, sp.csc_matrix((n_eq_rows, 1), dtype=np.float64)],
        format="csc",
    )
    b_eq = np.asarray(system.b_eq_flow, dtype=np.float64)

    n_phys_ub = system.A_ub_phys.shape[0]
    A_ub_phys_padded = sp.hstack(
        [system.A_ub_phys, sp.csc_matrix((n_phys_ub, 1), dtype=np.float64)],
        format="csc",
    )

    comm_by_id = {c.id: c for c in net.request.communities}
    n_scen = len(net.scenario_ids)

    ub_rows: list[int] = []
    ub_cols: list[int] = []
    ub_data: list[float] = []
    b_ub_extra: list[float] = []
    row_idx = 0

    for i, cid in enumerate(net.community_ids):
        x_col = system.x_index[cid]
        b_i = float(comm_by_id[cid].current_stock_kg)
        for s in range(n_scen):
            d_is = float(net.requirement_matrix[i, s])
            if d_is > 0.0:
                # b_i + x_i >= alpha * D_{is}  <=>  -x_i + D_{is} * alpha <= b_i
                ub_rows.extend((row_idx, row_idx))
                ub_cols.extend((x_col, alpha_col))
                ub_data.extend((-1.0, d_is))
                b_ub_extra.append(b_i)
                row_idx += 1

    if row_idx > 0:
        A_ub_cov = sp.csc_matrix(
            (np.asarray(ub_data, dtype=np.float64), (ub_rows, ub_cols)),
            shape=(row_idx, n_vars),
            dtype=np.float64,
        )
        A_ub = sp.vstack([A_ub_phys_padded, A_ub_cov], format="csc")
        A_ub.sum_duplicates()
        A_ub.sort_indices()
        b_ub = np.concatenate(
            [np.asarray(system.b_ub_phys, dtype=np.float64), np.asarray(b_ub_extra, dtype=np.float64)]
        )
    else:
        A_ub = A_ub_phys_padded
        b_ub = np.asarray(system.b_ub_phys, dtype=np.float64)

    bounds: list[tuple[float, float | None]] = list(system.base_bounds) + [(0.0, 1.0)]
    c = np.zeros(n_vars, dtype=np.float64)
    c[alpha_col] = -1.0

    try:
        res = _run_highs(
            c=c,
            A_ub=A_ub,
            b_ub=b_ub,
            A_eq=A_eq,
            b_eq=b_eq,
            bounds=bounds,
            time_limit=remaining,
        )
    except Exception:
        return None

    status, _ = _classify_highs_result(res, n_vars, "Coverage diagnostic")
    if status != "optimal":
        return None

    alpha_val = float(res.x[alpha_col])
    if not math.isfinite(alpha_val):
        return None
    if 1.0 < alpha_val <= 1.0 + _ALPHA_CLAMP_TOL:
        return 1.0
    if -_ALPHA_CLAMP_TOL <= alpha_val < 0.0:
        return 0.0
    if alpha_val < 0.0 or alpha_val > 1.0:
        return None
    return alpha_val


def _append_objective_cap(
    A_ub: sp.csc_matrix,
    b_ub: np.ndarray,
    c_obj: np.ndarray,
    rhs_limit: float,
) -> tuple[sp.csc_matrix, np.ndarray]:
    """Append a single scalar objective upper-bound row (c_obj @ v <= rhs_limit)."""
    cap_row = sp.csc_matrix(c_obj.reshape(1, -1), dtype=np.float64)
    A_next = sp.vstack([A_ub, cap_row], format="csc")
    A_next.sum_duplicates()
    A_next.sort_indices()
    b_next = np.append(b_ub, float(rhs_limit))
    return A_next, b_next


def solve_optimal_plan(
    net: DispatchNetwork,
    system: PhysicalLPSystem,
    deadline: float,
) -> RawSolveOutcome:
    """Run three-stage lexicographic optimization under a single shared monotonic deadline."""
    start_time = monotonic()
    warnings: list[str] = []

    A_eq, b_eq, A_ub_1, b_ub_1, bounds, c1, c2, c3 = _build_optimization_matrices(net, system)
    n_vars = c1.shape[0]

    # --- Stage 1: Minimize weighted unmet demand Z1 ---
    remaining = deadline - monotonic()
    if remaining <= 0.0:
        warnings.append("Shared solver deadline expired before Stage 1 (weighted unmet demand)")
        return RawSolveOutcome(
            status="timeout",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )

    try:
        res1 = _run_highs(c1, A_ub_1, b_ub_1, A_eq, b_eq, bounds, remaining)
    except Exception as exc:
        warnings.append(f"Stage 1 solver raised unexpected error: {type(exc).__name__}: {exc}")
        return RawSolveOutcome(
            status="error",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )

    status1, msg1 = _classify_highs_result(res1, n_vars, "Stage 1")
    if status1 == "timeout":
        warnings.append(msg1 or "Stage 1 exceeded shared solver deadline")
        return RawSolveOutcome(
            status="timeout",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )
    if status1 == "infeasible":
        warnings.append(
            "Hard minimum_coverage_target is physically infeasible across the scenario set"
        )
        max_alpha = solve_max_feasible_coverage(net, system, deadline)
        if max_alpha is None:
            warnings.append(
                "Maximum feasible minimum coverage diagnostic unavailable (deadline expired or diagnostic solver failed)"
            )
        return RawSolveOutcome(
            status="infeasible",
            raw_solution=None,
            max_feasible_alpha=max_alpha,
            warnings=warnings,
        )
    if status1 != "optimal":
        warnings.append(msg1 or "Stage 1 solver error")
        return RawSolveOutcome(
            status="error",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )

    x1 = np.asarray(res1.x, dtype=np.float64)
    z1_star = max(0.0, float(np.dot(c1, x1)))
    if not math.isfinite(z1_star):
        warnings.append("Stage 1 produced non-finite objective Z1*")
        return RawSolveOutcome(status="error", raw_solution=None, max_feasible_alpha=None, warnings=warnings)

    # --- Stage 2: Minimize total allocated kg Z2 subject to Z1 <= Z1* + eps_lex(Z1*) ---
    A_ub_2, b_ub_2 = _append_objective_cap(A_ub_1, b_ub_1, c1, z1_star + _eps_lex(z1_star))

    remaining = deadline - monotonic()
    if remaining <= 0.0:
        warnings.append("Shared solver deadline expired before Stage 2 (total allocation)")
        return RawSolveOutcome(
            status="timeout",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )

    try:
        res2 = _run_highs(c2, A_ub_2, b_ub_2, A_eq, b_eq, bounds, remaining)
    except Exception as exc:
        warnings.append(f"Stage 2 solver raised unexpected error: {type(exc).__name__}: {exc}")
        return RawSolveOutcome(
            status="error",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )

    status2, msg2 = _classify_highs_result(res2, n_vars, "Stage 2")
    if status2 == "timeout":
        warnings.append(msg2 or "Stage 2 exceeded shared solver deadline")
        return RawSolveOutcome(
            status="timeout",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )
    if status2 != "optimal":
        # Stage 2 cannot be legitimately infeasible if Stage 1 succeeded; classify as error.
        warnings.append(msg2 or "Stage 2 solver error")
        return RawSolveOutcome(
            status="error",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )

    x2 = np.asarray(res2.x, dtype=np.float64)
    z2_star = max(0.0, float(np.dot(c2, x2)))
    if not math.isfinite(z2_star):
        warnings.append("Stage 2 produced non-finite objective Z2*")
        return RawSolveOutcome(status="error", raw_solution=None, max_feasible_alpha=None, warnings=warnings)

    # --- Stage 3: Minimize transport distance Z3 subject to Z1 and Z2 caps ---
    A_ub_3, b_ub_3 = _append_objective_cap(A_ub_2, b_ub_2, c2, z2_star + _eps_lex(z2_star))

    remaining = deadline - monotonic()
    if remaining <= 0.0:
        warnings.append("Shared solver deadline expired before Stage 3 (minimum transport distance)")
        return RawSolveOutcome(
            status="timeout",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )

    try:
        res3 = _run_highs(c3, A_ub_3, b_ub_3, A_eq, b_eq, bounds, remaining)
    except Exception as exc:
        warnings.append(f"Stage 3 solver raised unexpected error: {type(exc).__name__}: {exc}")
        return RawSolveOutcome(
            status="error",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )

    status3, msg3 = _classify_highs_result(res3, n_vars, "Stage 3")
    if status3 == "timeout":
        warnings.append(msg3 or "Stage 3 exceeded shared solver deadline")
        return RawSolveOutcome(
            status="timeout",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )
    if status3 != "optimal":
        warnings.append(msg3 or "Stage 3 solver error")
        return RawSolveOutcome(
            status="error",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=warnings,
        )

    x3 = np.asarray(res3.x, dtype=np.float64)
    z1_final = max(0.0, float(np.dot(c1, x3)))
    z2_final = max(0.0, float(np.dot(c2, x3)))
    z3_final = max(0.0, float(np.dot(c3, x3)))

    if not (math.isfinite(z1_final) and math.isfinite(z2_final) and math.isfinite(z3_final)):
        warnings.append("Stage 3 produced non-finite objective values")
        return RawSolveOutcome(status="error", raw_solution=None, max_feasible_alpha=None, warnings=warnings)

    allocations_by_id: dict[str, float] = {
        cid: float(x3[system.x_index[cid]]) for cid in net.community_ids
    }
    raw_edge_flows: dict[str, tuple[str, str, float, float]] = {}
    for rid in net.open_edge_ids:
        u_id, v_id = system.flow_endpoints[rid]
        f_uv = float(x3[system.flow_fwd_index[rid]])
        f_vu = float(x3[system.flow_rev_index[rid]])
        raw_edge_flows[rid] = (u_id, v_id, f_uv, f_vu)

    runtime_ms = max(0.0, (monotonic() - start_time) * 1000.0)
    raw_solution = RawSolution(
        strategy="optimized",
        allocations_by_id=allocations_by_id,
        raw_edge_flows=raw_edge_flows,
        solver_status="optimal",
        objective_values={
            "weighted_unmet_kg": z1_final,
            "total_allocated_kg": z2_final,
            "total_distance_kg": z3_final,
        },
        warnings=list(warnings),
        runtime_ms=runtime_ms,
    )

    return RawSolveOutcome(
        status="optimal",
        raw_solution=raw_solution,
        max_feasible_alpha=None,
        warnings=warnings,
    )
