"""End-to-end integration tests for available WinterVault layers (WP12-A).

Connects WP02 (Zanskar seed & weather adapter), WP03 (0.1 contracts, canonical
JSON Schema, semantic validation, SHA-256 hashing), WP04 (DispatchNetwork and
PhysicalLPSystem), SciPy HiGHS physical LP feasibility, and the shared
tools.engine entrypoint without importing unfinished WP05/WP06/WP07 modules.
"""

from __future__ import annotations

import copy
import json
import sys
import urllib.error
from typing import Any

import pytest

from contracts.python.models import (
    HealthResponse,
    NetworkSeed,
    OptimizationRequest,
    Plan,
    Scenario,
    SimulateRequest,
)
from tests.integration.helpers import (
    InMemoryWeatherCache,
    assert_api_envelope,
    assert_optimization_result_invariants,
    assert_physical_vector_feasible,
    assert_plan_physical_and_metric_invariants,
    assert_schema_valid,
    assert_weather_resource_valid,
    build_zanskar_request,
    compute_min_allocations_for_alpha,
    load_contract_fixture,
    load_validated_request_fixture,
    make_synthetic_weather_snapshot,
    prepare_graph_and_lp,
    probe_available_modules,
    solve_physical_feasibility_probe,
)
from tools.data import (
    build_default_optimization_request,
    get_weather_snapshot,
    load_scenario_templates,
    load_seed_network,
)
from tools.engine import (
    DispatchNetwork,
    GraphError,
    PhysicalLPSystem,
    ValidationError,
    ValidationResult,
    build_dispatch_graph,
    build_physical_flow_system,
    compute_input_sha256,
    get_available_engine_capabilities,
    validate_operator_allocations,
    validate_request,
)


pytestmark = pytest.mark.integration


def test_shared_engine_entrypoint_avoids_unfinished_imports() -> None:
    """tools.engine exports finished WP03/WP04 symbols and never imports unfinished modules."""
    caps = get_available_engine_capabilities()
    assert caps["validation"] is True
    assert caps["graph"] is True

    # Ensure importing tools.engine did not import unfinished modules or boto3
    for mod in ("tools.engine.optimizer", "tools.engine.baselines", "tools.engine.evaluator"):
        if not caps[mod.rsplit(".", 1)[-1]]:
            assert mod not in sys.modules
    assert "boto3" not in sys.modules

    # Planned symbols not yet implemented must behave cleanly via hasattr / AttributeError
    if not caps["optimizer"]:
        assert not hasattr(sys.modules["tools.engine"], "solve_optimal_plan")
        with pytest.raises(AttributeError, match="not yet implemented"):
            _ = getattr(sys.modules["tools.engine"], "solve_optimal_plan")

    availability = probe_available_modules()
    assert availability["tools.data.seed"] is True
    assert availability["tools.data.weather"] is True
    assert availability["tools.engine.validation"] is True
    assert availability["tools.engine.graph"] is True


def test_zanskar_seed_validates_against_wp03_schema_and_deterministic_hash(
    zanskar_seed_bundle: tuple[NetworkSeed, list[Scenario]],
    zanskar_default_validation: ValidationResult[OptimizationRequest],
) -> None:
    """Zanskar seed + scenarios validate end-to-end with stable canonical input_sha256."""
    network, scenarios = zanskar_seed_bundle
    assert network.warehouse.id == "WH_PADUM"
    assert len(network.communities) == 5
    assert len(network.junctions) == 1
    assert len(network.roads) == 9
    assert len(scenarios) == 3

    req = zanskar_default_validation.data
    raw = req.model_dump()
    assert_schema_valid(raw, def_name="OptimizationRequest")

    # Canonical SHA-256 invariance under dict key reordering and int/float normalization
    reordered = copy.deepcopy(raw)
    reordered["available_stock_kg"] = int(raw["available_stock_kg"])
    reordered = {k: reordered[k] for k in reversed(list(reordered.keys()))}
    revalidated = validate_request(reordered)
    assert revalidated.input_sha256 == zanskar_default_validation.input_sha256
    assert compute_input_sha256(req) == zanskar_default_validation.input_sha256

    # Operational edit changes input_sha256 and preserves provenance metadata
    edited = build_zanskar_request(available_stock_kg=40000.0)
    assert edited.input_sha256 != zanskar_default_validation.input_sha256
    assert edited.data.warehouse_operational_source.kind == "synthetic"


def test_zanskar_seed_graph_and_physical_lp_feasibility_with_bottleneck_spillover(
    zanskar_default_request: OptimizationRequest,
    zanskar_graph_and_lp: tuple[DispatchNetwork, PhysicalLPSystem],
) -> None:
    """Real Zanskar seed is physically LP-feasible at alpha=0.60 and exercises parallel/alternate paths."""
    net, system = zanskar_graph_and_lp

    assert net.warehouse_id == "WH_PADUM"
    assert net.community_ids == (
        "COM_KARSHA",
        "COM_SANI",
        "COM_STONGDE_KUMIK",
        "COM_UPTI_PIBITING",
        "COM_ZANGLA",
    )
    assert net.junction_ids == ("JNC_RINAM",)
    assert net.reachable_community_ids == frozenset(net.community_ids)
    assert net.unreachable_community_ids == frozenset()
    assert "RD_SANI_KARSHA_WINTER" in net.edge_ids
    assert "RD_SANI_KARSHA_WINTER" not in net.open_edge_ids
    assert net.dispatch_budget_kg == 38000.0
    assert net.requirement_matrix.shape == (5, 3)
    assert system.n_communities == 5
    assert system.n_open_edges == 8

    # At alpha=0.60, COM_ZANGLA requires 10,000 kg across the 40-day cutoff, exceeding
    # RD_RINAM_ZANGLA_PRIMARY (8,500 kg) and forcing spillover onto bypass/west routes.
    min_allocs = compute_min_allocations_for_alpha(net, zanskar_default_request.minimum_coverage_target)
    assert min_allocs["COM_ZANGLA"] == pytest.approx(10000.0)
    assert sum(min_allocs.values()) == pytest.approx(34423.0)
    assert sum(min_allocs.values()) <= net.dispatch_budget_kg

    probe = solve_physical_feasibility_probe(
        system,
        min_allocations=min_allocs,
        objective_mode="min_distance",
    )
    assert probe.success, f"Expected Zanskar alpha=0.60 LP to be feasible: {probe.message}"
    assert probe.raw_vector is not None
    assert_physical_vector_feasible(system, probe.raw_vector)

    assert "RD_SANI_KARSHA_WINTER" not in probe.raw_edge_flows
    assert probe.allocations_by_id["COM_ZANGLA"] >= 10000.0 - 1e-6

    # Verify west-bank corridor (3.0 + 6.5 + 18.5 = 28.0 km) saturates RD_KARSHA_ZANGLA_WEST
    # at 5,500 kg before spilling the remaining 4,500 kg onto RD_RINAM_ZANGLA_PRIMARY (28.7 km),
    # leaving the longer RD_RINAM_ZANGLA_BYPASS (33.2 km) unused.
    _, _, primary_fwd, primary_rev = probe.raw_edge_flows["RD_RINAM_ZANGLA_PRIMARY"]
    _, _, bypass_fwd, bypass_rev = probe.raw_edge_flows["RD_RINAM_ZANGLA_BYPASS"]
    _, _, west_fwd, west_rev = probe.raw_edge_flows["RD_KARSHA_ZANGLA_WEST"]
    assert west_fwd + west_rev == pytest.approx(5500.0, abs=1e-5)
    assert primary_fwd + primary_rev == pytest.approx(4500.0, abs=1e-5)
    assert bypass_fwd + bypass_rev == pytest.approx(0.0, abs=1e-6)

    # Max-delivery physical probe stays bounded by dispatch_budget_kg (38,000 kg)
    max_probe = solve_physical_feasibility_probe(system, objective_mode="max_delivery_min_distance")
    assert max_probe.success
    assert max_probe.raw_vector is not None
    assert_physical_vector_feasible(system, max_probe.raw_vector)
    assert max_probe.total_allocated_kg <= 38000.0 + 1e-6

    # High equity target alpha=0.90 exceeds dispatch budget (38,000 kg) -> physically infeasible
    infeasible_allocs = compute_min_allocations_for_alpha(net, 0.90)
    assert sum(infeasible_allocs.values()) > net.dispatch_budget_kg
    infeasible_probe = solve_physical_feasibility_probe(system, min_allocations=infeasible_allocs)
    assert not infeasible_probe.success


def test_zanskar_contextual_weather_and_post_dispatch_closures_invariant(
    zanskar_graph_and_lp: tuple[DispatchNetwork, PhysicalLPSystem],
    fresh_weather_cache: InMemoryWeatherCache,
) -> None:
    """Weather snapshots and post-dispatch closures remain contextual and never alter LP matrices."""
    base_net, base_sys = zanskar_graph_and_lp
    weather = get_weather_snapshot(fresh_weather_cache)
    assert_weather_resource_valid(weather)
    assert weather.status == "fresh"
    assert weather.id is not None

    with_weather = build_zanskar_request(weather_snapshot_id=weather.id).data
    net_w, sys_w = prepare_graph_and_lp(with_weather)

    assert net_w.open_edge_ids == base_net.open_edge_ids
    assert net_w.reachable_community_ids == base_net.reachable_community_ids
    assert (net_w.requirement_matrix == base_net.requirement_matrix).all()
    assert (sys_w.A_eq_flow - base_sys.A_eq_flow).nnz == 0
    assert (sys_w.A_ub_phys - base_sys.A_ub_phys).nnz == 0


def test_zanskar_pre_dispatch_closure_isolates_sani_cleanly() -> None:
    """Closing RD_PADUM_SANI pre-dispatch disconnects COM_SANI (exact 0.0 allocation) and blocks alpha=0.60."""
    isolated_res = build_zanskar_request(closed_road_ids=["RD_PADUM_SANI"])
    net, system = prepare_graph_and_lp(isolated_res.data)

    assert "COM_SANI" in net.unreachable_community_ids
    assert net.reachable_community_ids == frozenset(
        {"COM_KARSHA", "COM_STONGDE_KUMIK", "COM_UPTI_PIBITING", "COM_ZANGLA"}
    )
    assert system.base_bounds[system.x_index["COM_SANI"]] == (0.0, 0.0)

    # Physical delivery to remaining 4 communities succeeds while COM_SANI stays exact 0.0
    probe = solve_physical_feasibility_probe(system, objective_mode="max_delivery_min_distance")
    assert probe.success
    assert probe.raw_vector is not None
    assert_physical_vector_feasible(system, probe.raw_vector)
    assert probe.allocations_by_id["COM_SANI"] == 0.0

    # Requiring alpha=0.60 for all communities (including disconnected COM_SANI) is infeasible
    alpha_allocs = compute_min_allocations_for_alpha(net, 0.60)
    assert alpha_allocs["COM_SANI"] > 0.0
    alpha_probe = solve_physical_feasibility_probe(system, min_allocations=alpha_allocs)
    assert not alpha_probe.success


def test_weather_offline_fallback_integrates_with_optimization_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Offline weather failure degrades gracefully to stale/unavailable without blocking request validation."""
    def _fail_urlopen(*args: Any, **kwargs: Any) -> Any:
        raise urllib.error.URLError("simulated offline network")

    monkeypatch.setattr("urllib.request.urlopen", _fail_urlopen)

    stale_cache = InMemoryWeatherCache(
        initial=make_synthetic_weather_snapshot(status="fresh", age_hours=8.0)
    )
    stale_weather = get_weather_snapshot(stale_cache)
    assert_weather_resource_valid(stale_weather)
    assert stale_weather.status == "stale"
    assert stale_weather.id is not None

    req_with_stale = build_default_optimization_request(weather_snapshot_id=stale_weather.id)
    validated = validate_request(req_with_stale.model_dump())
    assert validated.data.weather_snapshot_id == stale_weather.id

    empty_cache = InMemoryWeatherCache(initial=None)
    unavailable_weather = get_weather_snapshot(empty_cache)
    assert_weather_resource_valid(unavailable_weather)
    assert unavailable_weather.status == "unavailable"
    assert unavailable_weather.id is None


@pytest.mark.parametrize(
    "fixture_name",
    [
        "valid_minimal_request.json",
        "valid_representative_request.json",
        "valid_representative_with_operator_request.json",
        "known_answer_bottleneck_request.json",
        "valid_partial_zero_demand_request.json",
        "valid_tiny_scale_request.json",
        "valid_large_scale_request.json",
        "infeasible_request.json",
    ],
)
def test_all_valid_request_fixtures_flow_through_validation_graph_and_lp_probe(
    fixture_name: str,
) -> None:
    """Every valid WP03 OptimizationRequest fixture builds a feasible PhysicalLPSystem."""
    validated = load_validated_request_fixture(fixture_name)
    net, system = prepare_graph_and_lp(validated.data)
    probe = solve_physical_feasibility_probe(system, objective_mode="max_delivery_min_distance")
    assert probe.success, f"Physical LP base system should always be feasible for {fixture_name}"
    assert probe.raw_vector is not None
    assert_physical_vector_feasible(system, probe.raw_vector)
    for cid in net.unreachable_community_ids:
        assert probe.allocations_by_id[cid] == 0.0


@pytest.mark.parametrize(
    "request_fixture,result_fixture",
    [
        ("valid_minimal_request.json", "optimal_result_without_operator.json"),
        ("valid_representative_with_operator_request.json", "optimal_result_with_operator.json"),
        ("known_answer_bottleneck_request.json", "known_answer_bottleneck_result.json"),
        ("valid_partial_zero_demand_request.json", "valid_partial_zero_demand_result.json"),
        ("valid_large_scale_request.json", "valid_large_scale_result.json"),
        ("infeasible_request.json", "infeasible_result.json"),
        ("valid_minimal_request.json", "optimize_timeout_result.json"),
        ("valid_minimal_request.json", "optimize_error_result.json"),
    ],
)
def test_paired_contract_fixtures_pass_reusable_result_invariant_helper(
    request_fixture: str,
    result_fixture: str,
) -> None:
    """Verify WP12-A's reusable OptimizationResult invariant validator on paired WP03 synthetic fixtures."""
    validated_req = load_validated_request_fixture(request_fixture)
    result_raw = load_contract_fixture(result_fixture)
    result = assert_optimization_result_invariants(
        validated_req.data,
        result_raw,
        expected_input_sha256=validated_req.input_sha256,
    )
    assert result.schema_version == "0.1"


def test_simulate_and_envelope_helpers_validate_wp03_fixtures() -> None:
    """Verify reusable SimulateRequest, Plan (check_alpha=False), and API envelope helpers."""
    sim_req_raw = load_contract_fixture("simulate_request_valid.json")
    sim_req = SimulateRequest.model_validate(sim_req_raw)
    validated_inner = validate_request(sim_req.request.model_dump())
    allocs = validate_operator_allocations(
        validated_inner.data,
        [a.model_dump() for a in sim_req.allocations],
    )
    assert len(allocs) == len(validated_inner.data.communities)

    # Verify operator allocations are physically LP-feasible via WP04 + HiGHS probe
    _, system = prepare_graph_and_lp(validated_inner.data)
    fixed = {a.community_id: a.quantity_kg for a in allocs}
    probe = solve_physical_feasibility_probe(system, fixed_allocations=fixed)
    assert probe.success, f"Operator simulate allocations should be physically feasible: {probe.message}"

    # Verify paired simulate result envelope & Plan (check_alpha=False allows coverage < target)
    sim_env_bytes = json.dumps(load_contract_fixture("simulate_result_envelope.json")).encode("utf-8")
    sim_env = assert_api_envelope(sim_env_bytes, expect_success=True)
    sim_plan = Plan.model_validate(sim_env["data"])
    assert sim_plan.strategy == "operator"
    assert_plan_physical_and_metric_invariants(validated_inner.data, sim_plan, check_alpha=False)

    # Verify error and timeout envelopes
    err_422_bytes = json.dumps(load_contract_fixture("api_422_invalid_input_envelope.json")).encode("utf-8")
    err_422 = assert_api_envelope(err_422_bytes, expect_success=False)
    assert err_422["error"]["code"] == "INVALID_INPUT"

    err_503_bytes = json.dumps(load_contract_fixture("simulate_timeout_error_envelope.json")).encode("utf-8")
    err_503 = assert_api_envelope(err_503_bytes, expect_success=False)
    assert err_503["error"]["code"] == "SOLVER_TIMEOUT"

    # Verify health fixture shape
    health = HealthResponse.model_validate(load_contract_fixture("health_response.json"))
    assert health.status == "ok"
    assert health.schema_version == "0.1"


def test_corrupt_validation_and_graph_errors_propagate_cleanly() -> None:
    """Confirm WP03 ValidationError and WP04 GraphError fail loudly on corrupt inputs."""
    missing_source = load_contract_fixture("invalid_missing_warehouse_operational_source.json")
    with pytest.raises(ValidationError) as exc_info:
        validate_request(missing_source)
    assert any("warehouse_operational_source" in d.path for d in exc_info.value.details)

    valid_req = build_zanskar_request().data
    corrupt_req = valid_req.model_copy(update={"available_stock_kg": float("nan")})
    with pytest.raises(GraphError, match="finite"):
        build_dispatch_graph(corrupt_req)
