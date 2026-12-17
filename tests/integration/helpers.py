"""Reusable integration test helpers for WinterVault (WP12-A).

Shared across WP12-A (E2E), WP12-B (benchmark/holdout), and WP12-C (backend
integration). Never imports unfinished engine/backend modules at import time.
"""

from __future__ import annotations

import copy
import importlib
import importlib.util
import json
import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import scipy.optimize as opt
from jsonschema import Draft202012Validator

from contracts.python.models import (
    ApiErrorEnvelope,
    ApiSuccessEnvelope,
    NetworkSeed,
    OptimizationRequest,
    OptimizationResult,
    Plan,
    Scenario,
    WeatherHourlyPoint,
    WeatherLocation,
    WeatherResource,
)
from contracts.python.schema_utils import get_schema_validator, load_canonical_schema
from tools.data.seed import (
    build_default_optimization_request,
    load_scenario_templates,
    load_seed_network,
)
from tools.data.weather import default_zanskar_geopoints
from tools.engine import (
    DispatchNetwork,
    PhysicalLPSystem,
    ValidationResult,
    build_dispatch_graph,
    build_physical_flow_system,
    compute_input_sha256,
    validate_request,
)


REPO_ROOT = Path(__file__).resolve().parents[2]
CONTRACTS_FIXTURES_DIR = REPO_ROOT / "contracts" / "fixtures"
DATASETS_DIR = REPO_ROOT / "datasets"

FLOW_OMISSION_THRESHOLD_KG = 1e-7
RATIO_TOLERANCE = 1e-8

PIPELINE_MODULES: tuple[str, ...] = (
    "tools.data.seed",
    "tools.data.weather",
    "tools.engine.validation",
    "tools.engine.graph",
    "tools.engine.optimizer",
    "tools.engine.baselines",
    "tools.engine.evaluator",
    "backend.config",
    "backend.router",
    "backend.handler",
)


def compute_adr012_eps_lex(z_star: float) -> float:
    """Return ADR 012 lexicographic tolerance in kg for objective value z_star."""
    return max(1e-7, min(1e-2, 1e-9 * abs(float(z_star))))


def compute_adr012_eps_feas(scale: float) -> float:
    """Return ADR 012 per-constraint physical feasibility tolerance in kg."""
    return max(1e-6, min(1e-3, 1e-9 * abs(float(scale))))


def probe_available_modules() -> dict[str, bool]:
    """Check module availability via importlib.util.find_spec without importing."""
    availability: dict[str, bool] = {}
    for mod in PIPELINE_MODULES:
        try:
            availability[mod] = importlib.util.find_spec(mod) is not None
        except ModuleNotFoundError:
            availability[mod] = False
    return availability


def require_module(module_path: str) -> Any:
    """Import and return an integration-target module, raising RuntimeError if absent."""
    try:
        spec = importlib.util.find_spec(module_path)
    except ModuleNotFoundError:
        spec = None
    if spec is None:
        raise RuntimeError(f"Required module '{module_path}' is not yet implemented")
    return importlib.import_module(module_path)


def _reject_non_finite_json(token: str) -> Any:
    raise ValueError(f"Non-finite JSON constant is not allowed: {token!r}")


def load_contract_fixture(filename: str) -> Any:
    """Load a JSON fixture from contracts/fixtures/, rejecting NaN/Infinity."""
    path = CONTRACTS_FIXTURES_DIR / filename
    raw_text = path.read_text(encoding="utf-8")
    return json.loads(raw_text, parse_constant=_reject_non_finite_json)


def load_fixture_manifest() -> list[dict[str, Any]]:
    """Load the WP03 fixture manifest list."""
    manifest = load_contract_fixture("manifest.json")
    return list(manifest["fixtures"])


def load_validated_request_fixture(filename: str) -> ValidationResult[OptimizationRequest]:
    """Load and semantically validate a contract OptimizationRequest fixture."""
    payload = load_contract_fixture(filename)
    return validate_request(payload)


def load_zanskar_seed_bundle() -> tuple[NetworkSeed, list[Scenario]]:
    """Load the canonical WP02 Zanskar NetworkSeed and Scenario[] templates."""
    return load_seed_network(), load_scenario_templates()


def build_zanskar_request(
    *,
    minimum_coverage_target: float | None = None,
    available_stock_kg: float | None = None,
    dispatch_capacity_kg: float | None = None,
    baseline_allocations: list[dict[str, Any]] | None = None,
    weather_snapshot_id: str | None = None,
    closed_road_ids: list[str] | None = None,
) -> ValidationResult[OptimizationRequest]:
    """Build and validate a Zanskar OptimizationRequest with optional overrides."""
    req = build_default_optimization_request(weather_snapshot_id=weather_snapshot_id)
    raw = req.model_dump()
    if minimum_coverage_target is not None:
        raw["minimum_coverage_target"] = minimum_coverage_target
    if available_stock_kg is not None:
        raw["available_stock_kg"] = available_stock_kg
    if dispatch_capacity_kg is not None:
        raw["dispatch_capacity_kg"] = dispatch_capacity_kg
    if baseline_allocations is not None:
        raw["baseline_allocations"] = copy.deepcopy(baseline_allocations)
    if closed_road_ids is not None:
        closed_set = set(closed_road_ids)
        for road in raw["roads"]:
            if road["id"] in closed_set:
                road["dispatch_open"] = False
    return validate_request(raw)


def prepare_graph_and_lp(req: OptimizationRequest) -> tuple[DispatchNetwork, PhysicalLPSystem]:
    """Construct WP04 DispatchNetwork and PhysicalLPSystem from a validated request."""
    net = build_dispatch_graph(req)
    system = build_physical_flow_system(net)
    return net, system


def compute_min_allocations_for_alpha(net: DispatchNetwork, alpha: float) -> dict[str, float]:
    """Compute per-community minimum required deliveries x_i for hard target alpha."""
    if not (0.0 <= alpha <= 1.0):
        raise ValueError(f"alpha must be in [0, 1], got {alpha}")
    communities_by_id = {c.id: c for c in net.request.communities}
    min_allocs: dict[str, float] = {}
    for row_idx, cid in enumerate(net.community_ids):
        stock_kg = float(communities_by_id[cid].current_stock_kg)
        required_x = 0.0
        for col_idx in range(len(net.scenario_ids)):
            req_kg = float(net.requirement_matrix[row_idx, col_idx])
            if req_kg > 0.0:
                needed = max(0.0, alpha * req_kg - stock_kg)
                if needed > required_x:
                    required_x = needed
        min_allocs[cid] = required_x
    return min_allocs


@dataclass(frozen=True, slots=True)
class PhysicalProbeResult:
    """Result of a SciPy HiGHS physical LP feasibility probe on PhysicalLPSystem."""

    success: bool
    status: int
    message: str
    allocations_by_id: dict[str, float]
    raw_edge_flows: dict[str, tuple[str, str, float, float]]
    total_allocated_kg: float
    total_distance_kg: float
    raw_vector: np.ndarray | None


def assert_physical_vector_feasible(
    system: PhysicalLPSystem,
    var: np.ndarray,
    *,
    tol: float | None = None,
) -> None:
    """Verify a raw base decision vector satisfies WP04 flow conservation, caps, and bounds."""
    assert var.shape == (system.n_base_vars,)
    assert np.all(np.isfinite(var)), "Decision vector contains non-finite entries"

    net = system.network
    eq_residual = system.A_eq_flow @ var - system.b_eq_flow
    for idx, res_val in enumerate(eq_residual):
        node_id = net.node_ids[idx]
        # Scale by largest incident flow/allocation magnitude at the node
        row = system.A_eq_flow.getrow(idx)
        abs_terms = np.abs(row.data * var[row.indices]) if row.nnz > 0 else np.array([0.0])
        scale = float(np.max(abs_terms))
        node_tol = tol if tol is not None else compute_adr012_eps_feas(scale)
        assert abs(float(res_val)) <= node_tol, (
            f"Node {node_id} flow conservation violated: residual={res_val}, tol={node_tol}"
        )

    ub_residual = system.A_ub_phys @ var - system.b_ub_phys
    for idx, res_val in enumerate(ub_residual):
        rhs = float(system.b_ub_phys[idx])
        ub_tol = tol if tol is not None else compute_adr012_eps_feas(rhs)
        assert float(res_val) <= ub_tol, (
            f"Physical inequality row {idx} violated: residual={res_val}, rhs={rhs}, tol={ub_tol}"
        )

    for idx, (lb, ub) in enumerate(system.base_bounds):
        val = float(var[idx])
        bnd_scale = max(abs(lb), abs(ub) if ub is not None else 0.0, 1.0)
        bnd_tol = tol if tol is not None else compute_adr012_eps_feas(bnd_scale)
        assert val >= lb - bnd_tol, f"Var {idx} below lower bound: {val} < {lb}"
        if ub is not None:
            assert val <= ub + bnd_tol, f"Var {idx} above upper bound: {val} > {ub}"

    for cid in net.unreachable_community_ids:
        val = float(var[system.x_index[cid]])
        assert abs(val) <= 1e-9, f"Unreachable community {cid} received nonzero flow: {val}"


def solve_physical_feasibility_probe(
    system: PhysicalLPSystem,
    *,
    min_allocations: dict[str, float] | None = None,
    fixed_allocations: dict[str, float] | None = None,
    objective_mode: str = "min_distance",
    distance_penalty: float = 1e-6,
) -> PhysicalProbeResult:
    """Solve a diagnostic HiGHS LP over PhysicalLPSystem only (for integration verification)."""
    if min_allocations is not None and fixed_allocations is not None:
        raise ValueError("Provide at most one of min_allocations or fixed_allocations")

    net = system.network
    c = np.zeros(system.n_base_vars, dtype=np.float64)
    if objective_mode == "min_distance":
        for e_idx, rid in enumerate(net.open_edge_ids):
            dist = float(system.edge_distances[e_idx])
            c[system.flow_fwd_index[rid]] = dist
            c[system.flow_rev_index[rid]] = dist
    elif objective_mode == "max_delivery_min_distance":
        for idx in system.x_index.values():
            c[idx] = -1.0
        for e_idx, rid in enumerate(net.open_edge_ids):
            dist = float(system.edge_distances[e_idx])
            c[system.flow_fwd_index[rid]] = distance_penalty * dist
            c[system.flow_rev_index[rid]] = distance_penalty * dist
    else:
        raise ValueError(f"Unsupported objective_mode: {objective_mode!r}")

    bounds = list(system.base_bounds)
    if min_allocations is not None:
        for cid, min_val in min_allocations.items():
            idx = system.x_index[cid]
            lo, hi = bounds[idx]
            bounds[idx] = (max(lo, float(min_val)), hi)
    if fixed_allocations is not None:
        for cid, fixed_val in fixed_allocations.items():
            idx = system.x_index[cid]
            lo, hi = bounds[idx]
            target = float(fixed_val)
            bounds[idx] = (target, target)

    res = opt.linprog(
        c=c,
        A_ub=system.A_ub_phys,
        b_ub=system.b_ub_phys,
        A_eq=system.A_eq_flow,
        b_eq=system.b_eq_flow,
        bounds=bounds,
        method="highs",
    )

    if not res.success or res.x is None:
        return PhysicalProbeResult(
            success=False,
            status=int(res.status),
            message=str(res.message),
            allocations_by_id={},
            raw_edge_flows={},
            total_allocated_kg=0.0,
            total_distance_kg=0.0,
            raw_vector=None,
        )

    vec = np.asarray(res.x, dtype=np.float64)
    allocs: dict[str, float] = {}
    for cid in net.community_ids:
        val = float(vec[system.x_index[cid]])
        if cid in net.unreachable_community_ids:
            val = 0.0
        elif -1e-9 <= val < 0.0:
            val = 0.0
        allocs[cid] = val

    edge_flows: dict[str, tuple[str, str, float, float]] = {}
    total_dist = 0.0
    for e_idx, rid in enumerate(net.open_edge_ids):
        u_id, v_id = system.flow_endpoints[rid]
        f_uv = float(vec[system.flow_fwd_index[rid]])
        f_vu = float(vec[system.flow_rev_index[rid]])
        edge_flows[rid] = (u_id, v_id, f_uv, f_vu)
        total_dist += float(system.edge_distances[e_idx]) * (f_uv + f_vu)

    return PhysicalProbeResult(
        success=True,
        status=int(res.status),
        message=str(res.message),
        allocations_by_id=allocs,
        raw_edge_flows=edge_flows,
        total_allocated_kg=sum(allocs.values()),
        total_distance_kg=total_dist,
        raw_vector=vec,
    )


def assert_schema_valid(payload: dict[str, Any], *, def_name: str | None = None) -> None:
    """Validate payload against the canonical Draft 2020-12 JSON Schema 0.1."""
    if def_name is None:
        validator = get_schema_validator()
    else:
        schema = copy.deepcopy(load_canonical_schema())
        schema["$ref"] = f"#/$defs/{def_name}"
        schema.pop("oneOf", None)
        validator = Draft202012Validator(schema)
    errors = sorted(validator.iter_errors(payload), key=lambda e: list(e.path))
    if errors:
        formatted = "; ".join(
            f"{'/'.join(str(p) for p in err.path) or '/'}: {err.message}"
            for err in errors[:5]
        )
        raise AssertionError(f"Canonical JSON Schema 0.1 validation failed: {formatted}")


def assert_plan_physical_and_metric_invariants(
    req: OptimizationRequest,
    plan: Plan,
    *,
    check_alpha: bool,
) -> None:
    """Verify serialized Plan physical feasibility, ADR 012 zero invariants, and metrics."""
    net = build_dispatch_graph(req)
    communities_by_id = {c.id: c for c in req.communities}
    roads_by_id = {r.id: r for r in req.roads}

    # 1. Allocations completeness, bounds, and exact 0.0 for unreachable communities
    alloc_map: dict[str, float] = {}
    for alloc in plan.allocations:
        assert alloc.community_id not in alloc_map, f"Duplicate allocation for {alloc.community_id}"
        assert math.isfinite(alloc.quantity_kg) and alloc.quantity_kg >= 0.0
        alloc_map[alloc.community_id] = float(alloc.quantity_kg)

    assert set(alloc_map.keys()) == set(net.community_ids)
    for cid in net.unreachable_community_ids:
        assert alloc_map[cid] == 0.0, f"Unreachable {cid} must be exact 0.0, got {alloc_map[cid]}"

    for cid, qty in alloc_map.items():
        comm = communities_by_id[cid]
        headroom = comm.storage_capacity_kg - comm.current_stock_kg
        cap_tol = compute_adr012_eps_feas(max(comm.storage_capacity_kg, comm.current_stock_kg))
        assert qty <= headroom + cap_tol, (
            f"Community {cid} allocation {qty} exceeds storage headroom {headroom}"
        )

    total_allocated = sum(alloc_map.values())
    budget_tol = compute_adr012_eps_feas(net.dispatch_budget_kg)
    assert total_allocated <= net.dispatch_budget_kg + budget_tol, (
        f"Total allocated {total_allocated} exceeds dispatch budget {net.dispatch_budget_kg}"
    )

    # 2. Flows: open edges only, strictly > 1e-7 kg, unique road_ids, valid endpoints & caps
    seen_roads: set[str] = set()
    inflow: dict[str, float] = {nid: 0.0 for nid in net.node_ids}
    outflow: dict[str, float] = {nid: 0.0 for nid in net.node_ids}

    for flow in plan.flows:
        assert flow.road_id not in seen_roads, f"Duplicate emitted flow on {flow.road_id}"
        seen_roads.add(flow.road_id)
        assert flow.road_id in roads_by_id, f"Unknown road_id {flow.road_id}"
        road = roads_by_id[flow.road_id]
        assert road.dispatch_open, f"Closed road {flow.road_id} has emitted flow {flow.quantity_kg}"
        assert road.dispatch_capacity_kg > 0.0
        assert flow.quantity_kg > FLOW_OMISSION_THRESHOLD_KG, (
            f"Emitted flow on {flow.road_id} must exceed {FLOW_OMISSION_THRESHOLD_KG}, got {flow.quantity_kg}"
        )
        valid_dirs = {(road.from_id, road.to_id), (road.to_id, road.from_id)}
        assert (flow.from_id, flow.to_id) in valid_dirs
        road_tol = compute_adr012_eps_feas(road.dispatch_capacity_kg)
        assert flow.quantity_kg <= road.dispatch_capacity_kg + road_tol
        outflow[flow.from_id] += float(flow.quantity_kg)
        inflow[flow.to_id] += float(flow.quantity_kg)

    # 3. Node flow conservation
    for nid in net.node_ids:
        if nid == net.warehouse_id:
            target_net = -total_allocated
        elif nid in alloc_map:
            target_net = alloc_map[nid]
        else:
            target_net = 0.0
        node_scale = max(inflow[nid], outflow[nid], abs(target_net))
        node_tol = compute_adr012_eps_feas(node_scale)
        actual_net = inflow[nid] - outflow[nid]
        assert abs(actual_net - target_net) <= node_tol, (
            f"Node {nid} flow balance mismatch: actual={actual_net}, expected={target_net}"
        )

    # 4. Scenario outcomes and Plan summary metrics
    assert len(plan.outcomes) == len(req.scenarios)
    outcomes_by_sid = {o.scenario_id: o for o in plan.outcomes}
    assert set(outcomes_by_sid.keys()) == set(net.scenario_ids)

    weighted_unmet = 0.0
    worst_unmet = 0.0
    min_cov: float | None = None

    for s_idx, scenario in enumerate(req.scenarios):
        scn_outcome = outcomes_by_sid[scenario.id]
        comm_outcomes = {co.community_id: co for co in scn_outcome.communities}
        assert set(comm_outcomes.keys()) == set(net.community_ids)

        scn_unmet_sum = 0.0
        for c_idx, cid in enumerate(net.community_ids):
            co = comm_outcomes[cid]
            req_kg = float(net.requirement_matrix[c_idx, s_idx])
            stock_kg = float(communities_by_id[cid].current_stock_kg)
            alloc_kg = alloc_map[cid]

            assert abs(co.requirement_kg - req_kg) <= compute_adr012_eps_feas(req_kg)
            expected_unmet = max(0.0, req_kg - stock_kg - alloc_kg)
            unmet_tol = compute_adr012_eps_feas(max(req_kg, stock_kg, alloc_kg))
            assert abs(co.unmet_kg - expected_unmet) <= unmet_tol
            scn_unmet_sum += float(co.unmet_kg)

            if req_kg == 0.0:
                assert co.coverage_ratio is None
            else:
                expected_cov = min(1.0, (stock_kg + alloc_kg) / req_kg)
                assert co.coverage_ratio is not None
                assert abs(co.coverage_ratio - expected_cov) <= RATIO_TOLERANCE
                if min_cov is None or co.coverage_ratio < min_cov:
                    min_cov = co.coverage_ratio
                if check_alpha:
                    alpha_tol = compute_adr012_eps_feas(max(req_kg, stock_kg))
                    assert stock_kg + alloc_kg >= req.minimum_coverage_target * req_kg - alpha_tol
                    assert co.coverage_ratio >= req.minimum_coverage_target - RATIO_TOLERANCE

        assert abs(scn_outcome.total_unmet_kg - scn_unmet_sum) <= compute_adr012_eps_lex(scn_unmet_sum)
        weighted_unmet += float(scenario.weight) * float(scn_outcome.total_unmet_kg)
        if scn_outcome.total_unmet_kg > worst_unmet:
            worst_unmet = float(scn_outcome.total_unmet_kg)

    assert abs(plan.weighted_unmet_kg - weighted_unmet) <= compute_adr012_eps_lex(weighted_unmet)
    assert abs(plan.worst_unmet_kg - worst_unmet) <= compute_adr012_eps_lex(worst_unmet)
    if min_cov is None:
        assert plan.minimum_coverage_ratio is None
    else:
        assert plan.minimum_coverage_ratio is not None
        assert abs(plan.minimum_coverage_ratio - min_cov) <= RATIO_TOLERANCE


def assert_optimization_result_invariants(
    req: OptimizationRequest,
    result_or_dict: OptimizationResult | dict[str, Any],
    *,
    expected_input_sha256: str | None = None,
) -> OptimizationResult:
    """Validate OptimizationResult contract, status rules, optimal plan, and baselines."""
    raw_dict = (
        result_or_dict.model_dump()
        if isinstance(result_or_dict, OptimizationResult)
        else result_or_dict
    )
    assert_schema_valid(raw_dict, def_name="OptimizationResult")
    result = OptimizationResult.model_validate(raw_dict)

    expected_sha = expected_input_sha256 or compute_input_sha256(req)
    assert result.input_sha256 == expected_sha

    if result.status == "optimal":
        assert result.plan is not None
        assert result.plan.strategy == "optimized"
        assert result.maximum_feasible_minimum_coverage is None
        assert_plan_physical_and_metric_invariants(req, result.plan, check_alpha=True)
        seen_strategies: set[str] = set()
        for baseline in result.baselines:
            assert baseline.strategy in {"operator", "population", "equal", "gap"}
            assert baseline.strategy not in seen_strategies
            seen_strategies.add(baseline.strategy)
            assert_plan_physical_and_metric_invariants(req, baseline, check_alpha=False)
    elif result.status == "infeasible":
        assert result.plan is None
        assert result.baselines == []
        if result.maximum_feasible_minimum_coverage is not None:
            assert 0.0 <= result.maximum_feasible_minimum_coverage <= req.minimum_coverage_target + RATIO_TOLERANCE
    else:
        assert result.status in {"timeout", "error"}
        assert result.plan is None
        assert result.baselines == []
        assert result.maximum_feasible_minimum_coverage is None

    return result


def assert_api_envelope(
    body_bytes: bytes,
    *,
    expect_success: bool = True,
    expected_request_id: str | None = None,
) -> dict[str, Any]:
    """Parse and validate an HTTP API JSON envelope (success or error)."""
    payload = json.loads(body_bytes.decode("utf-8"), parse_constant=_reject_non_finite_json)
    assert isinstance(payload, dict)
    if expect_success:
        model = ApiSuccessEnvelope[Any].model_validate(payload)
        if expected_request_id is not None:
            assert model.request_id == expected_request_id
    else:
        model = ApiErrorEnvelope.model_validate(payload)
        if expected_request_id is not None:
            assert model.request_id == expected_request_id
    return payload


class InMemoryWeatherCache:
    """In-memory test double conforming to tools.data.weather.WeatherCache."""

    def __init__(
        self,
        initial: Any = None,
        *,
        fail_read: bool = False,
        fail_write: bool = False,
    ) -> None:
        self.stored = initial
        self.fail_read = fail_read
        self.fail_write = fail_write
        self.load_calls = 0
        self.save_calls = 0

    def load_latest(self) -> Any:
        self.load_calls += 1
        if self.fail_read:
            raise OSError("Simulated S3 cache read error")
        return self.stored

    def save_latest(self, snapshot: WeatherResource) -> None:
        self.save_calls += 1
        if self.fail_write:
            raise OSError("Simulated S3 cache write error")
        self.stored = snapshot.model_dump_json()


def make_synthetic_weather_snapshot(
    *,
    status: str = "fresh",
    age_hours: float = 0.0,
) -> WeatherResource:
    """Construct a schema-valid synthetic WeatherResource for Zanskar tests."""
    now = datetime.now(timezone.utc).replace(microsecond=0)
    retrieved = now - timedelta(hours=age_hours)
    if status == "unavailable":
        return WeatherResource(
            id=None,
            provider="open-meteo",
            retrieved_at=None,
            valid_from=None,
            valid_to=None,
            status="unavailable",
            locations=[],
            source_reference="Open-Meteo forecast API (unavailable synthetic test snapshot)",
            advisory_note="Synthetic unavailable weather test snapshot.",
        )

    t0 = retrieved.replace(minute=0, second=0)
    t1 = t0 + timedelta(hours=1)
    fmt = "%Y-%m-%dT%H:%M:%SZ"
    locations = [
        WeatherLocation(
            location_id=pt.location_id,
            name=pt.name,
            latitude=pt.latitude,
            longitude=pt.longitude,
            hourly=[
                WeatherHourlyPoint(timestamp_utc=t0.strftime(fmt), temperature_c=-14.5, snowfall_cm=0.2),
                WeatherHourlyPoint(timestamp_utc=t1.strftime(fmt), temperature_c=-15.0, snowfall_cm=0.0),
            ],
        )
        for pt in default_zanskar_geopoints()
    ]
    snap_id = f"openmeteo-{retrieved.strftime('%Y%m%dT%H%M%SZ')}"
    return WeatherResource(
        id=snap_id,
        provider="open-meteo",
        retrieved_at=retrieved.strftime(fmt),
        valid_from=t0.strftime(fmt),
        valid_to=t1.strftime(fmt),
        status=status,  # type: ignore[arg-type]
        locations=locations,
        source_reference="Open-Meteo forecast API (synthetic test snapshot)",
        advisory_note="Synthetic weather snapshot for integration testing (contextual only).",
    )


def assert_weather_resource_valid(weather: WeatherResource | dict[str, Any]) -> WeatherResource:
    """Validate WeatherResource model fields, status invariants, and strict UTC timestamps."""
    model = (
        weather
        if isinstance(weather, WeatherResource)
        else WeatherResource.model_validate(weather)
    )
    if model.status == "unavailable":
        assert model.id is None
        assert model.locations == []
    else:
        assert model.id is not None
        assert model.retrieved_at is not None and model.retrieved_at.endswith("Z")
        assert len(model.locations) >= 1
    return model
