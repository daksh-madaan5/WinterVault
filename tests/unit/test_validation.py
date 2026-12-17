"""Unit tests for WP03 shared contracts, canonical schema generation, semantic validation,
canonical input_sha256 hashing, and shared synthetic fixtures.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

from contracts.python import (
    CANONICAL_SCHEMA_ID,
    ApiErrorEnvelope,
    ApiSuccessEnvelope,
    HealthResponse,
    NetworkSeed,
    OptimizationRequest,
    OptimizationResult,
    Plan,
    RawSolveOutcome,
    RawSolution,
    SimulateRequest,
    WeatherResource,
    iter_schema_errors,
    load_canonical_schema,
)
from contracts.scripts.generate_schema import (
    GEMINI_PATH,
    OUTPUT_SCHEMA_PATH,
    extract_canonical_schema,
    generate_schema,
)
from tools.engine.validation import (
    ValidationError,
    ValidationResult,
    compute_input_sha256,
    validate_operator_allocations,
    validate_request,
)


REPO_ROOT = Path(__file__).resolve().parents[2]
FIXTURES_DIR = REPO_ROOT / "contracts" / "fixtures"
MANIFEST_PATH = FIXTURES_DIR / "manifest.json"
GOLDEN_HASHES_PATH = FIXTURES_DIR / "golden_hash_vectors.json"


def _load_fixture(filename: str) -> Any:
    return json.loads((FIXTURES_DIR / filename).read_text(encoding="utf-8"))


def _minimal_request() -> dict[str, Any]:
    return _load_fixture("valid_minimal_request.json")


# ---------------------------------------------------------------------------
# 1. Canonical schema generation & drift detection
# ---------------------------------------------------------------------------


def test_canonical_schema_matches_gemini_md_without_drift() -> None:
    assert OUTPUT_SCHEMA_PATH.exists()
    assert generate_schema(check_only=True) is True
    generated = load_canonical_schema()
    extracted = extract_canonical_schema(GEMINI_PATH)
    assert generated == extracted
    assert generated["$id"] == CANONICAL_SCHEMA_ID
    Draft202012Validator.check_schema(generated)
    assert len(generated["$defs"]) == 12


# ---------------------------------------------------------------------------
# 2. Shared fixture manifest parity (JSON Schema + Pydantic + Semantic)
# ---------------------------------------------------------------------------


def test_all_manifest_fixtures_validate_as_expected() -> None:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    fixtures = manifest["fixtures"]
    assert len(fixtures) >= 30

    for entry in fixtures:
        payload = _load_fixture(entry["file"])
        kind = entry["kind"]
        expected_schema_valid = entry["expected_schema_valid"]

        if kind == "OptimizationRequest":
            schema_errors = iter_schema_errors(payload, def_name="OptimizationRequest")
            root_errors = iter_schema_errors(payload)
            assert (len(schema_errors) == 0) is expected_schema_valid, entry["id"]
            assert (len(root_errors) == 0) is expected_schema_valid, entry["id"]

            if expected_schema_valid:
                OptimizationRequest.model_validate(payload)
            else:
                with pytest.raises(Exception):
                    OptimizationRequest.model_validate(payload)

            expected_sem_valid = entry["expected_semantic_valid"]
            if expected_sem_valid:
                result = validate_request(payload)
                assert isinstance(result, ValidationResult)
                assert isinstance(result.data, OptimizationRequest)
                assert len(result.input_sha256) == 64
            else:
                with pytest.raises(ValidationError) as exc_info:
                    validate_request(payload)
                assert len(exc_info.value.details) >= 1

        elif kind == "OptimizationResult":
            assert iter_schema_errors(payload, def_name="OptimizationResult") == []
            assert iter_schema_errors(payload) == []
            parsed = OptimizationResult.model_validate(payload)
            if parsed.status == "optimal":
                assert parsed.plan is not None
                assert parsed.maximum_feasible_minimum_coverage is None
            else:
                assert parsed.plan is None
                assert parsed.baselines == []

        elif kind == "SimulateRequest":
            parsed_sim = SimulateRequest.model_validate(payload)
            assert len(parsed_sim.allocations) >= 1

        elif kind == "ApiSuccessEnvelope_Plan":
            env = ApiSuccessEnvelope[Plan].model_validate(payload)
            assert env.data.strategy == "operator"

        elif kind == "ApiErrorEnvelope":
            ApiErrorEnvelope.model_validate(payload)

        elif kind == "NetworkSeed":
            NetworkSeed.model_validate(payload)

        elif kind == "WeatherResource":
            WeatherResource.model_validate(payload)

        elif kind == "HealthResponse":
            HealthResponse.model_validate(payload)

        else:
            pytest.fail(f"Unhandled fixture kind: {kind}")


# ---------------------------------------------------------------------------
# 3. Consistent request/result fixture pairs & status invariants
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("request_file", "result_file"),
    [
        ("valid_minimal_request.json", "optimal_result_without_operator.json"),
        ("valid_minimal_request.json", "optimize_timeout_result.json"),
        ("valid_minimal_request.json", "optimize_error_result.json"),
        ("valid_representative_with_operator_request.json", "optimal_result_with_operator.json"),
        ("infeasible_request.json", "infeasible_result.json"),
        ("known_answer_bottleneck_request.json", "known_answer_bottleneck_result.json"),
        ("valid_partial_zero_demand_request.json", "valid_partial_zero_demand_result.json"),
        ("valid_large_scale_request.json", "valid_large_scale_result.json"),
    ],
)
def test_paired_request_and_result_input_sha256_match(
    request_file: str,
    result_file: str,
) -> None:
    req = validate_request(_load_fixture(request_file)).data
    res = OptimizationResult.model_validate(_load_fixture(result_file))
    assert res.input_sha256 == compute_input_sha256(req)

    if res.status == "optimal":
        assert res.plan is not None
        expected_strategies = (
            ["operator", "population", "equal", "gap"]
            if req.baseline_allocations is not None
            else ["population", "equal", "gap"]
        )
        assert [b.strategy for b in res.baselines] == expected_strategies


# ---------------------------------------------------------------------------
# 4. Structural validation & strict type-coercion rejection
# ---------------------------------------------------------------------------


def test_rejects_non_dict_root() -> None:
    with pytest.raises(ValidationError) as exc_info:
        validate_request(["not", "a", "dict"])  # type: ignore[arg-type]
    assert exc_info.value.details[0].path == "/"


def test_rejects_unknown_fields_and_missing_warehouse_source() -> None:
    raw = _minimal_request()
    del raw["warehouse_operational_source"]
    with pytest.raises(ValidationError) as exc_info:
        validate_request(raw)
    assert any("warehouse_operational_source" in d.reason or "warehouse_operational_source" in d.path for d in exc_info.value.details)

    raw_extra = _minimal_request()
    raw_extra["communities"][0]["extra_prop"] = 123
    with pytest.raises(ValidationError) as exc_info:
        validate_request(raw_extra)
    assert any("/communities/0/extra_prop" == d.path for d in exc_info.value.details)


@pytest.mark.parametrize(
    ("mutator", "expected_path"),
    [
        (lambda r: r.update({"dispatch_window_days": "3"}), "/dispatch_window_days"),
        (lambda r: r.update({"dispatch_window_days": 3.5}), "/dispatch_window_days"),
        (lambda r: r.update({"dispatch_window_days": True}), "/dispatch_window_days"),
        (lambda r: r.update({"available_stock_kg": True}), "/available_stock_kg"),
        (lambda r: r.update({"available_stock_kg": "100"}), "/available_stock_kg"),
        (lambda r: r.update({"schema_version": "0.2"}), "/schema_version"),
        (lambda r: r.update({"warehouse_id": "WH PADUM!"}), "/warehouse_id"),
        (lambda r: r.update({"warehouse_id": "WH_PADUM\n"}), "/warehouse_id"),
        (lambda r: r["communities"][0].update({"daily_demand_kg": 0.0}), "/communities/0/daily_demand_kg"),
        (lambda r: r["roads"][0].update({"distance_km": 0.0}), "/roads/0/distance_km"),
        (lambda r: r["scenarios"][0].update({"weight": 0.0}), "/scenarios/0/weight"),
        (lambda r: r.update({"junction_ids": ["J1", "J1"]}), "/junction_ids"),
        (
            lambda r: r["scenarios"][0].update(
                {"post_dispatch_closed_road_ids": ["RD_PADUM_KARSHA", "RD_PADUM_KARSHA"]}
            ),
            "/scenarios/0/post_dispatch_closed_road_ids",
        ),
    ],
)
def test_rejects_type_coercion_and_schema_constraints(
    mutator: Any,
    expected_path: str,
) -> None:
    raw = _minimal_request()
    mutator(raw)
    with pytest.raises(ValidationError) as exc_info:
        validate_request(raw)
    assert any(d.path == expected_path for d in exc_info.value.details)


# ---------------------------------------------------------------------------
# 5. Non-finite rejection (NaN, Infinity, -Infinity)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("bad_num", [float("nan"), float("inf"), float("-inf")])
def test_rejects_non_finite_values_in_request_and_allocations(bad_num: float) -> None:
    raw = _minimal_request()
    raw["available_stock_kg"] = bad_num
    with pytest.raises(ValidationError) as exc_info:
        validate_request(raw)
    assert exc_info.value.details[0].path == "/available_stock_kg"

    req = validate_request(_minimal_request()).data
    with pytest.raises(ValidationError) as alloc_exc:
        validate_operator_allocations(
            req,
            [{"community_id": "COM_KARSHA", "quantity_kg": bad_num}],
        )
    assert alloc_exc.value.details[0].path == "/allocations/0/quantity_kg"


# ---------------------------------------------------------------------------
# 6. Cross-record semantic rules
# ---------------------------------------------------------------------------


def test_rejects_disjoint_node_collisions() -> None:
    # warehouse_id == community.id
    raw1 = _minimal_request()
    raw1["communities"][0]["id"] = "WH_PADUM"
    with pytest.raises(ValidationError) as exc1:
        validate_request(raw1)
    assert any(d.path == "/communities/0/id" for d in exc1.value.details)

    # junction_id == warehouse_id
    raw2 = _minimal_request()
    raw2["junction_ids"] = ["WH_PADUM"]
    with pytest.raises(ValidationError) as exc2:
        validate_request(raw2)
    assert any(d.path == "/junction_ids/0" for d in exc2.value.details)

    # junction_id == community.id
    raw3 = _minimal_request()
    raw3["junction_ids"] = ["COM_KARSHA"]
    with pytest.raises(ValidationError) as exc3:
        validate_request(raw3)
    assert any(d.path == "/junction_ids/0" for d in exc3.value.details)


def test_rejects_duplicate_collection_ids() -> None:
    raw_comm = _minimal_request()
    c2 = copy.deepcopy(raw_comm["communities"][0])
    raw_comm["communities"].append(c2)
    with pytest.raises(ValidationError) as exc_comm:
        validate_request(raw_comm)
    assert any(d.path == "/communities/1/id" for d in exc_comm.value.details)

    raw_road = _minimal_request()
    r2 = copy.deepcopy(raw_road["roads"][0])
    raw_road["roads"].append(r2)
    with pytest.raises(ValidationError) as exc_road:
        validate_request(raw_road)
    assert any(d.path == "/roads/1/id" for d in exc_road.value.details)

    raw_scn = _minimal_request()
    s1 = copy.deepcopy(raw_scn["scenarios"][0])
    s1["weight"] = 0.5
    s2 = copy.deepcopy(s1)
    raw_scn["scenarios"] = [s1, s2]
    with pytest.raises(ValidationError) as exc_scn:
        validate_request(raw_scn)
    assert any(d.path == "/scenarios/1/id" for d in exc_scn.value.details)


def test_permits_parallel_roads_and_rejects_self_loops_or_unknown_endpoints() -> None:
    raw_parallel = _minimal_request()
    r2 = copy.deepcopy(raw_parallel["roads"][0])
    r2["id"] = "RD_PADUM_KARSHA_ALT"
    r2["distance_km"] = 14.0
    raw_parallel["roads"].append(r2)
    res = validate_request(raw_parallel)
    assert len(res.data.roads) == 2

    raw_bad = _minimal_request()
    raw_bad["roads"][0]["from_id"] = "UNKNOWN_A"
    raw_bad["roads"][0]["to_id"] = "UNKNOWN_B"
    with pytest.raises(ValidationError) as exc_end:
        validate_request(raw_bad)
    paths = {d.path for d in exc_end.value.details}
    assert "/roads/0/from_id" in paths
    assert "/roads/0/to_id" in paths

    raw_loop = _minimal_request()
    raw_loop["roads"][0]["from_id"] = "COM_KARSHA"
    raw_loop["roads"][0]["to_id"] = "COM_KARSHA"
    with pytest.raises(ValidationError) as exc_loop:
        validate_request(raw_loop)
    assert any(d.path == "/roads/0" for d in exc_loop.value.details)


def test_scenario_keys_isolation_bounds_and_dispatch_window_independence() -> None:
    # dispatch_window_days > planning_horizon_days IS permitted (DATA_CONTRACTS.md)
    raw_ok = _minimal_request()
    raw_ok["dispatch_window_days"] = 7
    raw_ok["planning_horizon_days"] = 5
    raw_ok["scenarios"][0]["isolation_days_by_community"]["COM_KARSHA"] = 5
    assert validate_request(raw_ok).data.dispatch_window_days == 7

    # isolation days > planning_horizon_days rejected
    raw_over = _minimal_request()
    raw_over["planning_horizon_days"] = 10
    raw_over["scenarios"][0]["isolation_days_by_community"]["COM_KARSHA"] = 11
    with pytest.raises(ValidationError) as exc_over:
        validate_request(raw_over)
    assert any(
        d.path == "/scenarios/0/isolation_days_by_community/COM_KARSHA"
        for d in exc_over.value.details
    )

    # missing community key and extra community key rejected
    raw_keys = _minimal_request()
    raw_keys["scenarios"][0]["isolation_days_by_community"] = {"COM_OTHER": 5}
    with pytest.raises(ValidationError) as exc_keys:
        validate_request(raw_keys)
    paths = {d.path for d in exc_keys.value.details}
    assert "/scenarios/0/isolation_days_by_community" in paths
    assert "/scenarios/0/isolation_days_by_community/COM_OTHER" in paths


def test_scenario_weight_sum_tolerance() -> None:
    # Within 1e-8 -> valid
    raw_ok = _minimal_request()
    s1 = copy.deepcopy(raw_ok["scenarios"][0])
    s1["id"] = "SCN_1"
    s1["weight"] = 0.5
    s2 = copy.deepcopy(s1)
    s2["id"] = "SCN_2"
    s2["weight"] = 0.5 + 5e-9
    raw_ok["scenarios"] = [s1, s2]
    assert validate_request(raw_ok).data.scenarios[1].weight == 0.5 + 5e-9

    # Outside 1e-8 -> rejected (never silently normalized)
    raw_bad = copy.deepcopy(raw_ok)
    raw_bad["scenarios"][1]["weight"] = 0.5 + 2e-8
    with pytest.raises(ValidationError) as exc_w:
        validate_request(raw_bad)
    assert any(d.path == "/scenarios" for d in exc_w.value.details)


def test_post_dispatch_closed_road_refs_and_overlap_with_closed_dispatch() -> None:
    raw_ok = _minimal_request()
    raw_ok["roads"][0]["dispatch_open"] = False
    raw_ok["scenarios"][0]["post_dispatch_closed_road_ids"] = ["RD_PADUM_KARSHA"]
    assert validate_request(raw_ok).data.roads[0].dispatch_open is False

    raw_bad = _minimal_request()
    raw_bad["scenarios"][0]["post_dispatch_closed_road_ids"] = ["RD_MISSING"]
    with pytest.raises(ValidationError) as exc:
        validate_request(raw_bad)
    assert any(
        d.path == "/scenarios/0/post_dispatch_closed_road_ids/0"
        for d in exc.value.details
    )


def test_community_stock_not_exceeding_storage() -> None:
    raw_eq = _minimal_request()
    raw_eq["communities"][0]["current_stock_kg"] = 100.0
    raw_eq["communities"][0]["storage_capacity_kg"] = 100.0
    assert validate_request(raw_eq).data.communities[0].current_stock_kg == 100.0

    raw_bad = _minimal_request()
    raw_bad["communities"][0]["current_stock_kg"] = 100.001
    raw_bad["communities"][0]["storage_capacity_kg"] = 100.0
    with pytest.raises(ValidationError) as exc:
        validate_request(raw_bad)
    assert any(d.path == "/communities/0/current_stock_kg" for d in exc.value.details)


def test_all_zero_demand_rejected_while_partial_zero_accepted() -> None:
    partial_ok = _load_fixture("valid_partial_zero_demand_request.json")
    assert validate_request(partial_ok).data.scenarios[0].isolation_days_by_community["COM_NO_ISOLATION"] == 0

    all_zero = _load_fixture("invalid_semantic_all_zero_demand.json")
    with pytest.raises(ValidationError) as exc:
        validate_request(all_zero)
    assert any(d.path == "/scenarios" for d in exc.value.details)


@pytest.mark.parametrize(
    ("bad_ts", "should_pass"),
    [
        ("2026-12-17T12:00:00Z", True),
        ("2026-12-17T12:00:00+00:00", True),
        ("2026-12-17T12:00:00.123456Z", True),
        (None, True),
        ("2026-12-17T12:00:00+05:30", False),
        ("2026-12-17T12:00:00-00:00", False),
        ("2026-12-17T12:00:00z", False),
        ("2026-12-17t12:00:00Z", False),
        ("2026-02-30T12:00:00Z", False),
        ("2026-12-17T12:00:00", False),
    ],
)
def test_strict_utc_timestamp_policy_across_sources(
    bad_ts: str | None,
    should_pass: bool,
) -> None:
    for source_setter, expected_path in [
        (lambda r: r["warehouse_operational_source"].update({"as_of": bad_ts}), "/warehouse_operational_source/as_of"),
        (lambda r: r["communities"][0]["operational_source"].update({"as_of": bad_ts}), "/communities/0/operational_source/as_of"),
        (lambda r: r["roads"][0]["operational_source"].update({"as_of": bad_ts}), "/roads/0/operational_source/as_of"),
        (lambda r: r["scenarios"][0]["source"].update({"as_of": bad_ts}), "/scenarios/0/source/as_of"),
    ]:
        raw = _minimal_request()
        source_setter(raw)
        if should_pass:
            validate_request(raw)
        else:
            with pytest.raises(ValidationError) as exc:
                validate_request(raw)
            assert any(d.path == expected_path for d in exc.value.details)


# ---------------------------------------------------------------------------
# 7. validate_operator_allocations
# ---------------------------------------------------------------------------


def test_validate_operator_allocations_exact_coverage_and_no_lp_rejection() -> None:
    req = validate_request(_load_fixture("valid_representative_request.json")).data

    # Out-of-order exact coverage preserved without mutation; even large quantity_kg
    # exceeding physical storage is NOT rejected here (LP belongs to WP06).
    allocs = validate_operator_allocations(
        req,
        [
            {"community_id": "COM_STONGDE", "quantity_kg": 999999.0},
            {"community_id": "COM_KARSHA", "quantity_kg": 0.0},
            {"community_id": "COM_ZANGLA", "quantity_kg": 100.0},
        ],
    )
    assert [a.community_id for a in allocs] == ["COM_STONGDE", "COM_KARSHA", "COM_ZANGLA"]

    # Duplicate community_id rejected
    with pytest.raises(ValidationError) as exc_dup:
        validate_operator_allocations(
            req,
            [
                {"community_id": "COM_KARSHA", "quantity_kg": 100.0},
                {"community_id": "COM_KARSHA", "quantity_kg": 200.0},
                {"community_id": "COM_ZANGLA", "quantity_kg": 100.0},
            ],
        )
    assert any("/allocations" in d.path for d in exc_dup.value.details)

    # Missing community_id rejected
    with pytest.raises(ValidationError):
        validate_operator_allocations(
            req,
            [{"community_id": "COM_KARSHA", "quantity_kg": 100.0}],
        )

    # Empty list or non-list rejected
    with pytest.raises(ValidationError):
        validate_operator_allocations(req, [])
    with pytest.raises(ValidationError):
        validate_operator_allocations(req, "bad")  # type: ignore[arg-type]


# ---------------------------------------------------------------------------
# 8. Canonical input_sha256 hashing & golden vectors
# ---------------------------------------------------------------------------


def test_compute_input_sha256_matches_golden_vectors() -> None:
    golden = json.loads(GOLDEN_HASHES_PATH.read_text(encoding="utf-8"))
    for vec in golden["vectors"]:
        payload = (
            _load_fixture(vec["payload_file"])
            if "payload_file" in vec
            else vec["payload"]
        )
        req = validate_request(payload).data
        digest = compute_input_sha256(req)
        assert digest == vec["expected_sha256"], vec["name"]
        if "must_differ_from" in vec:
            assert digest != vec["must_differ_from"], vec["name"]


def test_compute_input_sha256_normalizes_negative_zero_and_preserves_arrays() -> None:
    raw_zero = _minimal_request()
    raw_neg_zero = _minimal_request()
    raw_neg_zero["communities"][0]["current_stock_kg"] = -0.0
    raw_zero["communities"][0]["current_stock_kg"] = 0.0
    assert compute_input_sha256(validate_request(raw_zero).data) == compute_input_sha256(
        validate_request(raw_neg_zero).data
    )

    raw_z = _minimal_request()
    raw_offset = _minimal_request()
    raw_offset["warehouse_operational_source"]["as_of"] = "2026-12-17T12:00:00+00:00"
    assert compute_input_sha256(validate_request(raw_z).data) != compute_input_sha256(
        validate_request(raw_offset).data
    )


# ---------------------------------------------------------------------------
# 9. Shared internal engine types (RawSolution, RawSolveOutcome)
# ---------------------------------------------------------------------------


def test_engine_boundary_types_instantiation() -> None:
    raw_sol = RawSolution(
        strategy="optimized",
        allocations_by_id={"COM_KARSHA": 30.0},
        raw_edge_flows={"RD_PADUM_KARSHA": ("WH_PADUM", "COM_KARSHA", 30.0, 0.0)},
        solver_status="optimal",
        objective_values={"weighted_unmet_kg": 0.0, "total_allocated_kg": 30.0},
        warnings=[],
        runtime_ms=3.5,
    )
    outcome = RawSolveOutcome(
        status="optimal",
        raw_solution=raw_sol,
        max_feasible_alpha=None,
        warnings=[],
    )
    assert outcome.status == "optimal"
    assert outcome.raw_solution is raw_sol


# ---------------------------------------------------------------------------
# 10. Integral JSON float parity for schema-defined integer fields
# ---------------------------------------------------------------------------


def test_integral_json_floats_accepted_and_normalized_with_canonical_hash_parity() -> None:
    int_raw = _minimal_request()
    float_raw = _minimal_request()
    float_raw["communities"][0]["population"] = 1200.0
    float_raw["dispatch_window_days"] = 3.0
    float_raw["planning_horizon_days"] = 30.0
    float_raw["scenarios"][0]["isolation_days_by_community"]["COM_KARSHA"] = 5.0

    # Canonical JSON Schema Draft 2020-12 accepts integral floats
    assert iter_schema_errors(float_raw, def_name="OptimizationRequest") == []
    assert iter_schema_errors(float_raw) == []

    int_res = validate_request(int_raw)
    float_res = validate_request(float_raw)

    assert type(float_res.data.communities[0].population) is int
    assert float_res.data.communities[0].population == 1200
    assert type(float_res.data.dispatch_window_days) is int
    assert float_res.data.dispatch_window_days == 3
    assert type(float_res.data.planning_horizon_days) is int
    assert float_res.data.planning_horizon_days == 30
    assert type(float_res.data.scenarios[0].isolation_days_by_community["COM_KARSHA"]) is int
    assert float_res.data.scenarios[0].isolation_days_by_community["COM_KARSHA"] == 5

    # Equivalent integer representations produce identical canonical input_sha256
    assert float_res.input_sha256 == int_res.input_sha256

    # Partial zero-demand case also normalizes -0.0 and 0.0 to int 0
    partial_raw = _load_fixture("valid_partial_zero_demand_request.json")
    partial_float = copy.deepcopy(partial_raw)
    partial_float["scenarios"][0]["isolation_days_by_community"]["COM_NO_ISOLATION"] = -0.0
    partial_float["scenarios"][0]["isolation_days_by_community"]["COM_ACTIVE"] = 5.0
    partial_int_res = validate_request(partial_raw)
    partial_float_res = validate_request(partial_float)
    assert type(partial_float_res.data.scenarios[0].isolation_days_by_community["COM_NO_ISOLATION"]) is int
    assert partial_float_res.data.scenarios[0].isolation_days_by_community["COM_NO_ISOLATION"] == 0
    assert partial_float_res.input_sha256 == partial_int_res.input_sha256

    # NetworkDefaults also normalizes integral floats
    seed_raw = _load_fixture("network_seed_sample.json")
    seed_raw["defaults"]["dispatch_window_days"] = 3.0
    seed_raw["defaults"]["planning_horizon_days"] = 30.0
    seed = NetworkSeed.model_validate(seed_raw)
    assert type(seed.defaults.dispatch_window_days) is int
    assert type(seed.defaults.planning_horizon_days) is int


@pytest.mark.parametrize(
    ("setter", "expected_path"),
    [
        (lambda r, v: r["communities"][0].update({"population": v}), "/communities/0/population"),
        (lambda r, v: r.update({"dispatch_window_days": v}), "/dispatch_window_days"),
        (lambda r, v: r.update({"planning_horizon_days": v}), "/planning_horizon_days"),
        (
            lambda r, v: r["scenarios"][0]["isolation_days_by_community"].update({"COM_KARSHA": v}),
            "/scenarios/0/isolation_days_by_community/COM_KARSHA",
        ),
    ],
)
@pytest.mark.parametrize(
    "bad_value",
    ["3", "3.0", True, False, 3.5, 30.25, float("nan"), float("inf"), float("-inf")],
)
def test_integer_fields_reject_strings_booleans_fractions_and_nonfinite(
    setter: Any,
    expected_path: str,
    bad_value: Any,
) -> None:
    raw = _minimal_request()
    setter(raw, bad_value)
    with pytest.raises(ValidationError) as exc_info:
        validate_request(raw)
    assert any(d.path == expected_path for d in exc_info.value.details)
