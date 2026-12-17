"""Reproducible scientific benchmarking and 300-scenario holdout evaluation (WP12-B).

Uses only production WinterVault modules (WP02 seed, WP03 contracts/validation,
WP04 graph/LP, WP05 optimizer, WP06-A evaluator, WP06-B baselines) without
reimplementing any optimization or baseline logic.
"""

from __future__ import annotations

import copy
import csv
import json
import math
import platform
import random
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from time import monotonic
from typing import Any

import numpy as np
import scipy

from contracts.python import (
    Allocation,
    OptimizationRequest,
    Plan,
    Scenario,
    Source,
)
from contracts.python.engine_types import RawSolution, Strategy
from contracts.python.schema_utils import get_schema_validator
from tools.data.seed import build_default_optimization_request
from tools.engine.baselines import (
    OperatorInfeasibleError,
    SolverTimeoutError,
    generate_baseline_raws,
    validate_and_solve_operator_raw,
)
from tools.engine.evaluator import (
    EPS_RATIO,
    PlanVerificationError,
    evaluate_plan,
    materialize_and_verify_plan,
)
from tools.engine.graph import build_dispatch_graph, build_physical_flow_system
from tools.engine.optimizer import solve_optimal_plan
from tools.engine.validation import compute_input_sha256, validate_request


HOLDOUT_SEED = 20261217
HOLDOUT_COUNT = 300
DEFAULT_SOLVER_BUDGET_S = 10.0
DEFAULT_WARM_RUNS = 20

REPO_ROOT = Path(__file__).resolve().parents[2]
BENCHMARK_OUT_DIR = REPO_ROOT / "management" / "benchmarks"


@dataclass(frozen=True)
class StrategyBenchmarkMetrics:
    """Consistent, finite metrics for a single strategy on a scenario set."""

    strategy: str
    solver_status: str
    evaluator_verified: bool
    scenario_count: int
    total_weighted_demand_kg: float
    total_allocated_kg: float
    unused_dispatch_budget_kg: float
    unused_warehouse_stock_kg: float
    weighted_unmet_kg: float
    mean_unmet_kg: float
    worst_unmet_kg: float
    weighted_fulfilled_ratio: float | None
    minimum_coverage_ratio: float | None
    fairness_violations_count: int
    positive_demand_pairs_count: int
    total_distance_kg_km: float
    warnings: list[str]


@dataclass(frozen=True)
class LatencyStats:
    """Summary statistics for monotonic runtime measurements in milliseconds."""

    sample_count: int
    cold_ms: float
    min_ms: float
    median_ms: float
    mean_ms: float
    p95_ms: float
    max_ms: float


def _assert_finite(name: str, value: float | None) -> None:
    if value is None:
        return
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(float(value)):
        raise ValueError(f"Non-finite metric {name}: {value!r}")


def _percentile(sorted_vals: list[float], p: float) -> float:
    if not sorted_vals:
        raise ValueError("Cannot compute percentile of empty list")
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    idx = (len(sorted_vals) - 1) * (p / 100.0)
    lo = int(math.floor(idx))
    hi = int(math.ceil(idx))
    if lo == hi:
        return sorted_vals[lo]
    frac = idx - lo
    return sorted_vals[lo] * (1.0 - frac) + sorted_vals[hi] * frac


def summarize_latencies(cold_ms: float, warm_samples_ms: list[float]) -> LatencyStats:
    """Compute finite summary statistics from monotonic millisecond samples."""
    _assert_finite("cold_ms", cold_ms)
    if not warm_samples_ms:
        raise ValueError("warm_samples_ms must be non-empty")
    for idx, val in enumerate(warm_samples_ms):
        _assert_finite(f"warm_samples_ms[{idx}]", val)
    ordered = sorted(float(v) for v in warm_samples_ms)
    return LatencyStats(
        sample_count=len(ordered),
        cold_ms=float(cold_ms),
        min_ms=ordered[0],
        median_ms=_percentile(ordered, 50.0),
        mean_ms=sum(ordered) / len(ordered),
        p95_ms=_percentile(ordered, 95.0),
        max_ms=ordered[-1],
    )


def generate_zanskar_holdout_scenarios(
    req: OptimizationRequest,
    *,
    count: int = HOLDOUT_COUNT,
    seed: int = HOLDOUT_SEED,
) -> list[Scenario]:
    """Deterministically generate `count` distinct, schema-valid Zanskar holdout scenarios.

    All generated scenarios are explicitly labeled `kind="synthetic"` and are NOT
    real-world calibrated closure probabilities. They span four winter isolation
    regimes (mild/zero-edge, moderate, extended, severe) up to `req.planning_horizon_days`.
    """
    if count <= 0:
        raise ValueError(f"count must be positive, got {count}")

    rng = random.Random(seed)
    cids = sorted(c.id for c in req.communities)
    road_ids = sorted(r.id for r in req.roads)
    horizon = int(req.planning_horizon_days)

    # Regime allocation summing to count (scaled proportionally if count != 300)
    n_mild = max(1, round(count * 0.25))
    n_mod = max(1, round(count * 0.30))
    n_ext = max(1, round(count * 0.25))
    n_sev = count - (n_mild + n_mod + n_ext)
    if n_sev < 0:
        n_ext += n_sev
        n_sev = 0

    regime_specs: list[tuple[str, int, int, int, float]] = [
        ("mild", n_mild, 0, min(18, horizon), 1.0),
        ("moderate", n_mod, min(12, horizon), min(26, horizon), 1.4),
        ("extended", n_ext, min(20, horizon), min(36, horizon), 1.1),
        ("severe", n_sev, min(26, horizon), horizon, 0.7),
    ]

    seen_vectors: set[tuple[int, ...]] = set()
    # Also exclude exact training scenario isolation vectors so holdout is strictly held-out.
    for train_scn in req.scenarios:
        seen_vectors.add(tuple(int(train_scn.isolation_days_by_community[cid]) for cid in cids))

    raw_items: list[tuple[str, str, float, dict[str, int], list[str]]] = []
    idx = 0
    for regime_name, regime_count, lo_days, hi_days, base_weight in regime_specs:
        for _ in range(regime_count):
            idx += 1
            attempts = 0
            while True:
                attempts += 1
                if attempts > 1000:
                    raise RuntimeError(
                        f"Unable to sample distinct scenario in regime {regime_name!r} after 1000 attempts"
                    )
                iso_map: dict[str, int] = {}
                corridor_shock = rng.randint(-2, 4)
                for cid in cids:
                    extra = corridor_shock if cid in ("COM_ZANGLA", "COM_STONGDE_KUMIK") else 0
                    val = rng.randint(lo_days, hi_days) + extra
                    iso_map[cid] = max(0, min(horizon, val))

                # Ensure not all-zero demand in any single scenario
                if sum(iso_map.values()) == 0:
                    iso_map[cids[rng.randrange(len(cids))]] = max(1, min(horizon, 5))

                vec = tuple(iso_map[cid] for cid in cids)
                if vec not in seen_vectors:
                    seen_vectors.add(vec)
                    break

            # Contextual post-dispatch road closures (never affect dispatch feasibility)
            n_closed = rng.randint(0, min(len(road_ids), 6))
            closed_roads = sorted(rng.sample(road_ids, k=n_closed)) if n_closed > 0 else []
            raw_weight = base_weight * rng.uniform(0.75, 1.25)
            scn_id = f"SCN_HOLDOUT_{idx:03d}"
            label = f"Synthetic Zanskar holdout ({regime_name}) #{idx:03d}"
            raw_items.append((scn_id, label, raw_weight, iso_map, closed_roads))

    total_w = sum(item[2] for item in raw_items)
    norm_weights = [item[2] / total_w for item in raw_items]
    # Correct residual floating-point drift on the last item so sum == 1.0 within 1e-12
    drift = 1.0 - sum(norm_weights[:-1])
    norm_weights[-1] = drift

    scenario_validator = get_schema_validator("Scenario")
    scenarios: list[Scenario] = []
    for (scn_id, label, _, iso_map, closed_roads), w in zip(raw_items, norm_weights):
        payload = {
            "id": scn_id,
            "label": label,
            "weight": float(w),
            "isolation_days_by_community": iso_map,
            "post_dispatch_closed_road_ids": closed_roads,
            "source": {
                "kind": "synthetic",
                "reference": f"WP12-B deterministic holdout generator (seed={seed}, not real-world calibrated)",
                "as_of": "2026-12-17T12:00:00Z",
            },
        }
        errors = list(scenario_validator.iter_errors(payload))
        if errors:
            raise ValueError(f"Generated holdout scenario {scn_id} failed canonical schema: {errors[0].message}")
        scenarios.append(Scenario.model_validate(payload))

    return scenarios


def build_representative_operator_allocations(req: OptimizationRequest) -> list[Allocation]:
    """Construct a physically feasible operator baseline allocation for Zanskar.

    Models a simple regional supply-officer heuristic: allocate the dispatch budget
    proportionally to daily demand, rounded to 100 kg increments and capped by each
    community's remaining storage headroom.
    """
    budget = min(float(req.available_stock_kg), float(req.dispatch_capacity_kg))
    sorted_comms = sorted(req.communities, key=lambda c: c.id)
    total_daily = sum(float(c.daily_demand_kg) for c in sorted_comms)
    allocs: list[Allocation] = []
    remaining = budget
    for idx, comm in enumerate(sorted_comms):
        headroom = max(0.0, float(comm.storage_capacity_kg) - float(comm.current_stock_kg))
        if idx == len(sorted_comms) - 1:
            qty = min(headroom, remaining)
        else:
            share = budget * (float(comm.daily_demand_kg) / total_daily) if total_daily > 0 else 0.0
            qty = min(headroom, remaining, math.floor(share / 100.0) * 100.0)
        qty = max(0.0, float(qty))
        remaining = max(0.0, remaining - qty)
        allocs.append(Allocation(community_id=comm.id, quantity_kg=qty))
    return allocs


def compute_strategy_metrics(
    req: OptimizationRequest,
    plan: Plan,
    scenarios: list[Scenario],
    *,
    solver_status: str = "optimal",
    evaluator_verified: bool = True,
    warnings: list[str] | None = None,
) -> StrategyBenchmarkMetrics:
    """Compute consistent, finite benchmark metrics from an evaluator-verified Plan."""
    road_dist_by_id = {r.id: float(r.distance_km) for r in req.roads}
    comm_by_id = {c.id: c for c in req.communities}
    alloc_by_id = {a.community_id: float(a.quantity_kg) for a in plan.allocations}

    dispatch_budget = min(float(req.available_stock_kg), float(req.dispatch_capacity_kg))
    total_allocated = sum(alloc_by_id.values())
    unused_dispatch_budget = dispatch_budget - total_allocated
    unused_warehouse_stock = float(req.available_stock_kg) - total_allocated

    total_distance_kg_km = sum(
        float(f.quantity_kg) * road_dist_by_id[f.road_id] for f in plan.flows
    )

    total_weighted_demand = 0.0
    total_weighted_fulfilled = 0.0
    unweighted_unmet_sum = 0.0
    fairness_violations = 0
    positive_demand_pairs = 0

    scenario_by_id = {s.id: s for s in scenarios}
    for outcome in plan.outcomes:
        scn = scenario_by_id[outcome.scenario_id]
        w = float(scn.weight)
        unweighted_unmet_sum += float(outcome.total_unmet_kg)
        for co in outcome.communities:
            req_kg = float(co.requirement_kg)
            total_weighted_demand += w * req_kg
            fulfilled = max(0.0, req_kg - float(co.unmet_kg))
            total_weighted_fulfilled += w * fulfilled
            if req_kg > 0.0:
                positive_demand_pairs += 1
                if co.coverage_ratio is None or float(co.coverage_ratio) < float(req.minimum_coverage_target) - EPS_RATIO:
                    fairness_violations += 1

    weighted_fulfilled_ratio = (
        total_weighted_fulfilled / total_weighted_demand if total_weighted_demand > 0.0 else None
    )
    mean_unmet_kg = unweighted_unmet_sum / len(plan.outcomes)

    metrics = StrategyBenchmarkMetrics(
        strategy=plan.strategy,
        solver_status=solver_status,
        evaluator_verified=evaluator_verified,
        scenario_count=len(scenarios),
        total_weighted_demand_kg=total_weighted_demand,
        total_allocated_kg=total_allocated,
        unused_dispatch_budget_kg=unused_dispatch_budget,
        unused_warehouse_stock_kg=unused_warehouse_stock,
        weighted_unmet_kg=float(plan.weighted_unmet_kg),
        mean_unmet_kg=mean_unmet_kg,
        worst_unmet_kg=float(plan.worst_unmet_kg),
        weighted_fulfilled_ratio=weighted_fulfilled_ratio,
        minimum_coverage_ratio=(
            float(plan.minimum_coverage_ratio) if plan.minimum_coverage_ratio is not None else None
        ),
        fairness_violations_count=fairness_violations,
        positive_demand_pairs_count=positive_demand_pairs,
        total_distance_kg_km=total_distance_kg_km,
        warnings=list(warnings or []),
    )

    for field_name in (
        "total_weighted_demand_kg",
        "total_allocated_kg",
        "unused_dispatch_budget_kg",
        "unused_warehouse_stock_kg",
        "weighted_unmet_kg",
        "mean_unmet_kg",
        "worst_unmet_kg",
        "weighted_fulfilled_ratio",
        "minimum_coverage_ratio",
        "total_distance_kg_km",
    ):
        _assert_finite(field_name, getattr(metrics, field_name))

    # Sanity check unused stock vs non-negativity within ADR 012 tolerance
    if comm_by_id and unused_dispatch_budget < -1e-3:
        raise ValueError(f"Negative unused_dispatch_budget_kg: {unused_dispatch_budget}")

    return metrics


def solve_and_verify_all_strategies(
    req: OptimizationRequest,
    *,
    operator_allocations: list[Allocation] | None = None,
    budget_s: float = DEFAULT_SOLVER_BUDGET_S,
) -> tuple[dict[str, Plan], dict[str, list[str]], dict[str, float]]:
    """Run production graph + optimizer + baselines + evaluator on `req` without mutating `req`."""
    snapshot_before = copy.deepcopy(req.model_dump())

    t0 = monotonic()
    deadline = t0 + budget_s
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    t_graph = monotonic()

    op_raw: RawSolution | None = None
    if operator_allocations is not None:
        op_raw = validate_and_solve_operator_raw(net, system, operator_allocations, deadline)
    t_op = monotonic()

    outcome = solve_optimal_plan(net, system, deadline)
    t_opt = monotonic()
    if outcome.status != "optimal" or outcome.raw_solution is None:
        raise RuntimeError(
            f"Expected optimal solve for benchmark request, got status={outcome.status!r} "
            f"(max_feasible_alpha={outcome.max_feasible_alpha}, warnings={outcome.warnings})"
        )

    baseline_raws = generate_baseline_raws(
        net=net,
        system=system,
        operator_allocations=operator_allocations,
        deadline=deadline,
        pre_solved_operator_raw=op_raw,
    )
    t_base = monotonic()

    plans: dict[str, Plan] = {}
    warnings_by_strategy: dict[str, list[str]] = {}

    opt_plan = materialize_and_verify_plan(
        req=req,
        raw=outcome.raw_solution,
        reachable_ids=net.reachable_community_ids,
        check_alpha=True,
    )
    plans["optimized"] = opt_plan
    warnings_by_strategy["optimized"] = list(outcome.raw_solution.warnings)

    for raw in baseline_raws:
        plan = materialize_and_verify_plan(
            req=req,
            raw=raw,
            reachable_ids=net.reachable_community_ids,
            check_alpha=False,
        )
        plans[raw.strategy] = plan
        warnings_by_strategy[raw.strategy] = list(raw.warnings)
    t_eval = monotonic()

    if req.model_dump() != snapshot_before:
        raise AssertionError("OptimizationRequest was mutated during solve_and_verify_all_strategies")

    timings_ms = {
        "graph_ms": (t_graph - t0) * 1000.0,
        "operator_lp_ms": (t_op - t_graph) * 1000.0,
        "optimizer_ms": (t_opt - t_op) * 1000.0,
        "baselines_ms": (t_base - t_opt) * 1000.0,
        "evaluator_ms": (t_eval - t_base) * 1000.0,
        "total_engine_ms": (t_eval - t0) * 1000.0,
    }
    return plans, warnings_by_strategy, timings_ms


def run_stress_edge_cases(base_req: OptimizationRequest) -> list[dict[str, Any]]:
    """Run representative edge/stress cases (unreachable, tight bottleneck, infeasible, timeout)."""
    cases: list[dict[str, Any]] = []

    # 1. Unreachable community (close RD_PADUM_SANI; RD_SANI_KARSHA_WINTER is already closed)
    raw_unreach = copy.deepcopy(base_req.model_dump())
    raw_unreach["minimum_coverage_target"] = 0.0
    for road in raw_unreach["roads"]:
        if road["id"] == "RD_PADUM_SANI":
            road["dispatch_open"] = False
    req_unreach = validate_request(raw_unreach).data
    plans_u, _, _ = solve_and_verify_all_strategies(req_unreach, operator_allocations=None)
    sani_allocs = {
        strat: next(a.quantity_kg for a in p.allocations if a.community_id == "COM_SANI")
        for strat, p in plans_u.items()
    }
    cases.append(
        {
            "case": "unreachable_community_sani",
            "status": "optimal",
            "unreachable_community": "COM_SANI",
            "sani_allocations_kg": sani_allocs,
            "all_exact_zero": all(v == 0.0 for v in sani_allocs.values()),
            "optimized_weighted_unmet_kg": plans_u["optimized"].weighted_unmet_kg,
        }
    )

    # 2. Tight bottleneck (dispatch_capacity_kg = 20000, alpha = 0.35)
    raw_tight = copy.deepcopy(base_req.model_dump())
    raw_tight["dispatch_capacity_kg"] = 20000.0
    raw_tight["minimum_coverage_target"] = 0.35
    req_tight = validate_request(raw_tight).data
    plans_t, _, _ = solve_and_verify_all_strategies(req_tight, operator_allocations=None)
    cases.append(
        {
            "case": "tight_dispatch_bottleneck_20t",
            "status": "optimal",
            "dispatch_budget_kg": 20000.0,
            "alpha_target": 0.35,
            "optimized_allocated_kg": sum(a.quantity_kg for a in plans_t["optimized"].allocations),
            "optimized_weighted_unmet_kg": plans_t["optimized"].weighted_unmet_kg,
            "optimized_min_coverage": plans_t["optimized"].minimum_coverage_ratio,
        }
    )

    # 3. Infeasible hard coverage target (alpha = 0.95)
    raw_inf = copy.deepcopy(base_req.model_dump())
    raw_inf["minimum_coverage_target"] = 0.95
    req_inf = validate_request(raw_inf).data
    net_inf = build_dispatch_graph(req_inf)
    sys_inf = build_physical_flow_system(net_inf)
    out_inf = solve_optimal_plan(net_inf, sys_inf, monotonic() + DEFAULT_SOLVER_BUDGET_S)
    cases.append(
        {
            "case": "infeasible_alpha_0_95",
            "status": out_inf.status,
            "plan_is_none": out_inf.raw_solution is None,
            "max_feasible_alpha": out_inf.max_feasible_alpha,
            "warnings": out_inf.warnings,
        }
    )

    # 4. Expired deadline timeout handling
    net_to = build_dispatch_graph(base_req)
    sys_to = build_physical_flow_system(net_to)
    expired = monotonic() - 1.0
    out_to = solve_optimal_plan(net_to, sys_to, expired)
    baseline_timeout_caught = False
    try:
        generate_baseline_raws(net_to, sys_to, None, expired)
    except SolverTimeoutError:
        baseline_timeout_caught = True
    cases.append(
        {
            "case": "expired_deadline_timeout",
            "optimizer_status": out_to.status,
            "plan_is_none": out_to.raw_solution is None,
            "baseline_timeout_raised": baseline_timeout_caught,
        }
    )

    return cases


def run_full_benchmark(
    *,
    holdout_count: int = HOLDOUT_COUNT,
    holdout_seed: int = HOLDOUT_SEED,
    warm_runs: int = DEFAULT_WARM_RUNS,
) -> dict[str, Any]:
    """Execute the complete WP12-B reproducible benchmark and return structured results."""
    base_req = build_default_optimization_request()
    input_sha256 = compute_input_sha256(base_req)
    op_allocs = build_representative_operator_allocations(base_req)
    holdout_scenarios = generate_zanskar_holdout_scenarios(
        base_req, count=holdout_count, seed=holdout_seed
    )

    # Cold-start run
    cold_plans, warnings_by_strategy, cold_timings = solve_and_verify_all_strategies(
        base_req, operator_allocations=op_allocs
    )

    # Warm runs (performance measured separately from correctness/holdout)
    warm_total_ms: list[float] = []
    warm_opt_ms: list[float] = []
    warm_base_ms: list[float] = []
    for _ in range(warm_runs):
        _, _, t_map = solve_and_verify_all_strategies(base_req, operator_allocations=op_allocs)
        warm_total_ms.append(t_map["total_engine_ms"])
        warm_opt_ms.append(t_map["optimizer_ms"])
        warm_base_ms.append(t_map["baselines_ms"])

    # Training metrics (3 canonical Zanskar scenarios)
    training_metrics: list[dict[str, Any]] = []
    for strat in ("optimized", "population", "equal", "gap", "operator"):
        m = compute_strategy_metrics(
            base_req,
            cold_plans[strat],
            list(base_req.scenarios),
            warnings=warnings_by_strategy.get(strat, []),
        )
        training_metrics.append(asdict(m))

    # Offline holdout evaluation (300 scenarios, zero reoptimization)
    holdout_eval_t0 = monotonic()
    holdout_metrics: list[dict[str, Any]] = []
    for strat in ("optimized", "population", "equal", "gap", "operator"):
        frozen_plan = cold_plans[strat]
        eval_plan = evaluate_plan(
            req=base_req,
            strategy=frozen_plan.strategy,
            allocations=frozen_plan.allocations,
            flows=frozen_plan.flows,
            scenarios=holdout_scenarios,
        )
        m = compute_strategy_metrics(
            base_req,
            eval_plan,
            holdout_scenarios,
            warnings=warnings_by_strategy.get(strat, []),
        )
        holdout_metrics.append(asdict(m))
    holdout_eval_ms = (monotonic() - holdout_eval_t0) * 1000.0

    stress_cases = run_stress_edge_cases(base_req)

    return {
        "metadata": {
            "benchmark": "WP12-B",
            "schema_version": base_req.schema_version,
            "input_sha256": input_sha256,
            "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "python_version": platform.python_version(),
            "scipy_version": scipy.__version__,
            "numpy_version": np.__version__,
            "solver": "scipy.optimize.linprog(method='highs')",
            "holdout_count": len(holdout_scenarios),
            "holdout_seed": holdout_seed,
            "synthetic_disclaimer": (
                "All operational parameters, training scenarios, and 300 holdout scenarios "
                "are synthetic planning inputs; they are not real-world calibrated closure probabilities."
            ),
        },
        "runtime_stats": {
            "total_engine_5_strategies": asdict(
                summarize_latencies(cold_timings["total_engine_ms"], warm_total_ms)
            ),
            "optimizer_3_stage": asdict(
                summarize_latencies(cold_timings["optimizer_ms"], warm_opt_ms)
            ),
            "baselines_l1_3_strategies": asdict(
                summarize_latencies(cold_timings["baselines_ms"], warm_base_ms)
            ),
            "holdout_300_eval_5_strategies_ms": holdout_eval_ms,
        },
        "training_metrics": training_metrics,
        "holdout_metrics": holdout_metrics,
        "stress_cases": stress_cases,
    }


def write_benchmark_artifacts(results: dict[str, Any], out_dir: Path = BENCHMARK_OUT_DIR) -> tuple[Path, Path, Path]:
    """Write machine-readable JSON, CSV summary, and Markdown report to `out_dir`."""
    out_dir.mkdir(parents=True, exist_ok=True)
    json_path = out_dir / "wp12b_benchmark_results.json"
    csv_path = out_dir / "wp12b_holdout_comparison.csv"
    md_path = out_dir / "WP12B_BENCHMARK_REPORT.md"

    json_path.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")

    # CSV comparison table
    fieldnames = [
        "dataset",
        "strategy",
        "solver_status",
        "evaluator_verified",
        "scenario_count",
        "total_weighted_demand_kg",
        "total_allocated_kg",
        "unused_dispatch_budget_kg",
        "weighted_unmet_kg",
        "mean_unmet_kg",
        "worst_unmet_kg",
        "weighted_fulfilled_ratio",
        "minimum_coverage_ratio",
        "fairness_violations_count",
        "positive_demand_pairs_count",
        "total_distance_kg_km",
    ]
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        for dataset_name, rows in (
            ("zanskar_train_3", results["training_metrics"]),
            ("zanskar_holdout_300", results["holdout_metrics"]),
        ):
            for row in rows:
                out_row = {"dataset": dataset_name}
                for key in fieldnames[1:]:
                    out_row[key] = row[key]
                writer.writerow(out_row)

    meta = results["metadata"]
    rt_tot = results["runtime_stats"]["total_engine_5_strategies"]
    rt_opt = results["runtime_stats"]["optimizer_3_stage"]
    rt_base = results["runtime_stats"]["baselines_l1_3_strategies"]

    def _fmt_ratio(val: float | None) -> str:
        return "null" if val is None else f"{val:.4f}"

    lines = [
        "# WinterVault — WP12-B Scientific Benchmark Report",
        "",
        f"- **Generated (UTC):** `{meta['generated_at_utc']}`",
        f"- **Schema Version:** `{meta['schema_version']}`",
        f"- **Canonical Input SHA-256:** `{meta['input_sha256']}`",
        f"- **Environment:** Python `{meta['python_version']}`, SciPy `{meta['scipy_version']}`, NumPy `{meta['numpy_version']}`",
        f"- **Solver:** `{meta['solver']}`",
        f"- **Holdout Dataset:** `{meta['holdout_count']}` distinct synthetic scenarios (`seed={meta['holdout_seed']}`)",
        "",
        "> **Provenance Note:** " + meta["synthetic_disclaimer"],
        "",
        "## 1. Benchmark Methodology",
        "",
        "All five strategies (`optimized`, `population`, `equal`, `gap`, `operator`) are solved once on the identical canonical Zanskar `OptimizationRequest` (`3` training scenarios, `WH_PADUM` depot, `38,000 kg` dispatch budget, `alpha=0.60`) using production `WP04`–`WP06` modules (`graph.py`, `optimizer.py`, `baselines.py`, `evaluator.py`). Every generated `RawSolution` is materialized and independently verified via `materialize_and_verify_plan` (`check_alpha=True` for `optimized`, `check_alpha=False` for baselines). Frozen allocations and flows are then evaluated offline—with **zero reoptimization**—across `300` held-out scenarios using `evaluate_plan`.",
        "",
        "## 2. Scenario Generation Methodology",
        "",
        f"Holdout scenarios (`SCN_HOLDOUT_001`..`SCN_HOLDOUT_{meta['holdout_count']:03d}`) are deterministically generated with `random.Random({meta['holdout_seed']})` and validated against the canonical `Scenario` JSON Schema (`GEMINI.md` `0.1`). Every scenario has a distinct `isolation_days_by_community` vector (non-overlapping with training scenarios) across four synthetic winter severity strata: mild/zero-edge (`0–18` days), moderate (`12–26` days), extended (`20–36` days), and severe (`26–45` days), with normalized positive planning weights summing to `1.0`.",
        "",
        "## 3. Strategy Comparison (Training: 3 Scenarios)",
        "",
        "| Strategy | Allocated (kg) | Unused Budget (kg) | Weighted Unmet (kg) | Worst Unmet (kg) | Min Coverage | Fairness Violations | Distance (kg-km) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in results["training_metrics"]:
        lines.append(
            f"| `{r['strategy']}` | {r['total_allocated_kg']:.1f} | {r['unused_dispatch_budget_kg']:.1f} | "
            f"{r['weighted_unmet_kg']:.2f} | {r['worst_unmet_kg']:.2f} | {_fmt_ratio(r['minimum_coverage_ratio'])} | "
            f"{r['fairness_violations_count']}/{r['positive_demand_pairs_count']} | {r['total_distance_kg_km']:.1f} |"
        )

    lines.extend([
        "",
        "## 4. Aggregate Metrics (Holdout: 300 Scenarios, Zero Reoptimization)",
        "",
        "| Strategy | Weighted Demand (kg) | Weighted Unmet (kg) | Mean Unmet (kg) | Worst Unmet (kg) | Weighted Fulfilled | Min Coverage | Fairness Violations |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ])
    for r in results["holdout_metrics"]:
        lines.append(
            f"| `{r['strategy']}` | {r['total_weighted_demand_kg']:.2f} | {r['weighted_unmet_kg']:.2f} | "
            f"{r['mean_unmet_kg']:.2f} | {r['worst_unmet_kg']:.2f} | {_fmt_ratio(r['weighted_fulfilled_ratio'])} | "
            f"{_fmt_ratio(r['minimum_coverage_ratio'])} | {r['fairness_violations_count']}/{r['positive_demand_pairs_count']} |"
        )

    lines.extend([
        "",
        "## 5. Runtime Statistics (Monotonic Timing)",
        "",
        f"Measured separately from holdout evaluation (`n={rt_tot['sample_count']}` warm runs after 1 cold-start run):",
        "",
        "| Component | Cold (ms) | Min (ms) | Median (ms) | Mean (ms) | P95 (ms) | Max (ms) |",
        "|---|---:|---:|---:|---:|---:|---:|",
        f"| Full 5-strategy engine + evaluator | {rt_tot['cold_ms']:.2f} | {rt_tot['min_ms']:.2f} | {rt_tot['median_ms']:.2f} | {rt_tot['mean_ms']:.2f} | {rt_tot['p95_ms']:.2f} | {rt_tot['max_ms']:.2f} |",
        f"| Optimizer (3-stage LP) | {rt_opt['cold_ms']:.2f} | {rt_opt['min_ms']:.2f} | {rt_opt['median_ms']:.2f} | {rt_opt['mean_ms']:.2f} | {rt_opt['p95_ms']:.2f} | {rt_opt['max_ms']:.2f} |",
        f"| System Baselines (3x 2-stage L1 LP) | {rt_base['cold_ms']:.2f} | {rt_base['min_ms']:.2f} | {rt_base['median_ms']:.2f} | {rt_base['mean_ms']:.2f} | {rt_base['p95_ms']:.2f} | {rt_base['max_ms']:.2f} |",
        "",
        f"Offline `evaluate_plan` across all 5 strategies x 300 scenarios (`1,500` scenario evaluations): `{results['runtime_stats']['holdout_300_eval_5_strategies_ms']:.2f} ms`.",
        "",
        "## 6. Failure and Infeasibility Analysis",
        "",
    ])
    for c in results["stress_cases"]:
        lines.append(f"- **`{c['case']}`:** `{json.dumps(c)}`")

    lines.extend([
        "",
        "## 7. Known Limitations",
        "",
        "- All operational capacities, stocks, and 300 holdout scenarios are synthetic planning data; results measure solver and policy behavior under the model, not real-world empirical accuracy.",
        "- Baseline strategies (`population`, `equal`, `gap`, `operator`) do not enforce the hard equity target (`alpha=0.60`) and may exhibit fairness violations on both training and holdout scenarios.",
        "- Unused dispatch budget in `gap` occurs by design under ADR 013 when a community's ceiling `min(K_i - b_i, g_i)` caps its allocation below its proportional share.",
        "",
        "## 8. Reproduction Instructions",
        "",
        "```powershell",
        "$env:PYTHONPATH = \".\"",
        "python -m pytest -c NUL -p no:cacheprovider -v tests/integration/test_benchmark.py",
        "python -m tests.integration.benchmark_runner",
        "```",
        "",
    ])
    md_path.write_text("\n".join(lines), encoding="utf-8")
    return json_path, csv_path, md_path


if __name__ == "__main__":
    res = run_full_benchmark()
    j_path, c_path, m_path = write_benchmark_artifacts(res)
    print(f"Wrote benchmark artifacts:\n- {j_path}\n- {c_path}\n- {m_path}")
