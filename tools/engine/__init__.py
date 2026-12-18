"""Shared WinterVault deterministic optimization engine entrypoint (WP12-A).

Exports currently implemented engine modules (`validation`, `graph`) and frozen
shared engine boundary types (`contracts.python.engine_types`) without importing
unfinished sibling modules (`optimizer`, `baselines`, `evaluator`).

Zero AWS SDK (`boto3`), network, or disk I/O imports.
"""

from __future__ import annotations

import importlib
import importlib.util
from typing import Any

from contracts.python.engine_types import (
    BaselineStrategy,
    RawSolveOutcome,
    RawSolution,
    SolverStatus,
    Strategy,
)
from tools.engine.validation import (
    SCENARIO_WEIGHT_SUM_TOLERANCE,
    STRICT_UTC_DATETIME_RE,
    ValidationError,
    ValidationResult,
    compute_input_sha256,
    validate_operator_allocations,
    validate_request,
)

# Frozen symbols owned by WP05 / WP06-A / WP06-B, resolved lazily via PEP 562
# only when explicitly accessed and only after the owning module exists.
_PLANNED_LAZY_EXPORTS: dict[str, str] = {
    # WP04 (tools/engine/graph.py)
    "DispatchNetwork": "tools.engine.graph",
    "GraphError": "tools.engine.graph",
    "PhysicalLPSystem": "tools.engine.graph",
    "build_dispatch_graph": "tools.engine.graph",
    "build_physical_flow_system": "tools.engine.graph",
    # WP05 (tools/engine/optimizer.py)
    "solve_optimal_plan": "tools.engine.optimizer",
    "solve_max_feasible_coverage": "tools.engine.optimizer",
    # WP06-B (tools/engine/baselines.py)
    "OperatorInfeasibleError": "tools.engine.baselines",
    "SolverTimeoutError": "tools.engine.baselines",
    "validate_and_solve_operator_raw": "tools.engine.baselines",
    "generate_baseline_raws": "tools.engine.baselines",
    # WP06-A (tools/engine/evaluator.py)
    "PlanVerificationError": "tools.engine.evaluator",
    "materialize_and_verify_plan": "tools.engine.evaluator",
    "verify_plan_feasibility": "tools.engine.evaluator",
    "evaluate_plan": "tools.engine.evaluator",
}

_ENGINE_SUBMODULES: tuple[str, ...] = (
    "validation",
    "graph",
    "optimizer",
    "baselines",
    "evaluator",
)


def get_available_engine_capabilities() -> dict[str, bool]:
    """Return submodule availability under ``tools.engine`` without importing them."""
    return {
        name: importlib.util.find_spec(f"tools.engine.{name}") is not None
        for name in _ENGINE_SUBMODULES
    }


def __getattr__(name: str) -> Any:
    module_path = _PLANNED_LAZY_EXPORTS.get(name)
    if module_path is None:
        raise AttributeError(f"module 'tools.engine' has no attribute {name!r}")
    if importlib.util.find_spec(module_path) is None:
        raise AttributeError(
            f"module 'tools.engine' cannot resolve {name!r}: '{module_path}' is not yet implemented"
        )
    module = importlib.import_module(module_path)
    return getattr(module, name)


__all__ = [
    "BaselineStrategy",
    "DispatchNetwork",
    "GraphError",
    "PhysicalLPSystem",
    "RawSolveOutcome",
    "RawSolution",
    "SCENARIO_WEIGHT_SUM_TOLERANCE",
    "STRICT_UTC_DATETIME_RE",
    "SolverStatus",
    "Strategy",
    "ValidationError",
    "ValidationResult",
    "build_dispatch_graph",
    "build_physical_flow_system",
    "compute_input_sha256",
    "get_available_engine_capabilities",
    "validate_operator_allocations",
    "validate_request",
]
