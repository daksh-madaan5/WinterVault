"""Shared internal optimization engine boundary types (WP03 / WP04).

Defined per architecture/OPTIMIZATION_ENGINE.md and architecture/DATA_CONTRACTS.md.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal


Strategy = Literal["optimized", "operator", "population", "equal", "gap"]
BaselineStrategy = Literal["operator", "population", "equal", "gap"]
SolverStatus = Literal["optimal", "infeasible", "timeout", "error"]


@dataclass(frozen=True, slots=True)
class RawSolution:
    """Raw solver output emitted by optimizer.py and baselines.py before Plan materialization."""

    strategy: Strategy
    allocations_by_id: dict[str, float]
    raw_edge_flows: dict[str, tuple[str, str, float, float]]
    solver_status: SolverStatus
    objective_values: dict[str, float]
    warnings: list[str] = field(default_factory=list)
    runtime_ms: float = 0.0


@dataclass(frozen=True, slots=True)
class RawSolveOutcome:
    """Top-level outcome returned by solve_optimal_plan()."""

    status: SolverStatus
    raw_solution: RawSolution | None
    max_feasible_alpha: float | None
    warnings: list[str] = field(default_factory=list)
