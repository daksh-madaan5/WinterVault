"""Local backend integration tests connecting WP07 with WP02-WP06 (WP12-C).

Exercises `backend.handler.lambda_handler`, `backend.router.dispatch_request`,
`backend.s3_cache.S3WeatherCache`, and real `tools.engine` / `tools.data`
modules. Only genuine external boundaries (Open-Meteo HTTPS and AWS S3) are
isolated; zero live AWS or network calls are made.
"""

from __future__ import annotations

import base64
import io
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pytest

from backend import router as backend_router
from backend.handler import lambda_handler
from backend.router import dispatch_request
from backend.s3_cache import S3WeatherCache
from contracts.python.models import (
    ApiErrorEnvelope,
    HealthResponse,
    NetworkSeed,
    OptimizationRequest,
    OptimizationResult,
    Plan,
    Scenario,
    WeatherResource,
)
from tools.data import weather as weather_mod
from tools.data.weather import WeatherFetchError


pytestmark = [pytest.mark.integration, pytest.mark.requires_backend]

FIXTURE_DIR = Path(__file__).resolve().parents[2] / "contracts" / "fixtures"


def _load_fixture_bytes(filename: str) -> bytes:
    return (FIXTURE_DIR / filename).read_bytes()


def _load_fixture_json(filename: str) -> dict[str, Any]:
    return json.loads((FIXTURE_DIR / filename).read_text(encoding="utf-8"))


def _apigw_v2_event(
    method: str,
    raw_path: str,
    *,
    body: str | None = None,
    is_base64: bool = False,
    request_id: str = "int-req-1",
) -> dict[str, Any]:
    event: dict[str, Any] = {
        "version": "2.0",
        "rawPath": raw_path,
        "requestContext": {
            "requestId": request_id,
            "http": {"method": method, "path": raw_path},
        },
        "isBase64Encoded": is_base64,
    }
    if body is not None:
        event["body"] = body
    return event


def test_backend_integration_seed_get_routes() -> None:
    """GET /health, /v1/network, and /v1/scenario/templates load real packaged seed data."""
    health_resp = dispatch_request("GET", "/health", b"", "int-health-1")
    assert health_resp.status_code == 200
    health_body = json.loads(health_resp.body)
    assert health_body["request_id"] == "int-health-1"
    health = HealthResponse.model_validate(health_body["data"])
    assert health.status == "ok"
    assert health.schema_version == "0.1"

    net_resp = dispatch_request("GET", "/v1/network", b"", "int-net-1")
    assert net_resp.status_code == 200
    assert net_resp.headers["Cache-Control"] == "public, max-age=300"
    net_body = json.loads(net_resp.body)
    assert net_body["request_id"] == "int-net-1"
    network = NetworkSeed.model_validate(net_body["data"])
    assert network.warehouse.id == "WH_PADUM"
    assert len(network.communities) == 5
    assert len(network.junctions) == 1
    assert len(network.roads) == 9

    tmpl_resp = dispatch_request("GET", "/v1/scenario/templates", b"", "int-tmpl-1")
    assert tmpl_resp.status_code == 200
    tmpl_body = json.loads(tmpl_resp.body)
    assert tmpl_body["request_id"] == "int-tmpl-1"
    scenarios = [Scenario.model_validate(item) for item in tmpl_body["data"]]
    assert len(scenarios) == 3


def test_backend_integration_optimize_known_answer_and_zanskar_seed(
    zanskar_default_request: OptimizationRequest,
) -> None:
    """POST /v1/optimize runs real validation, graph, HiGHS optimizer, baselines, and evaluator."""
    known_bytes = _load_fixture_bytes("known_answer_bottleneck_request.json")
    expected_result = _load_fixture_json("known_answer_bottleneck_result.json")

    resp = dispatch_request("POST", "/v1/optimize", known_bytes, "int-opt-known")
    assert resp.status_code == 200
    assert resp.headers["Cache-Control"] == "no-store"
    envelope = json.loads(resp.body)
    assert envelope["request_id"] == "int-opt-known"

    result = OptimizationResult.model_validate(envelope["data"])
    assert result.status == "optimal"
    assert result.input_sha256 == expected_result["input_sha256"]
    assert result.plan is not None
    assert result.plan.strategy == "optimized"
    assert result.plan.weighted_unmet_kg == pytest.approx(
        expected_result["plan"]["weighted_unmet_kg"], abs=1e-6
    )
    actual_allocs = {a.community_id: a.quantity_kg for a in result.plan.allocations}
    assert set(actual_allocs.keys()) == {"COM_1", "COM_2"}
    assert all(qty >= 0.0 for qty in actual_allocs.values())
    assert sum(actual_allocs.values()) == pytest.approx(40.0, abs=1e-6)

    actual_flows = {
        f.road_id: (f.from_id, f.to_id, f.quantity_kg) for f in result.plan.flows
    }
    assert actual_flows["RD_WH_J1"][:2] == ("WH_PADUM", "JNC_1")
    assert actual_flows["RD_WH_J1"][2] == pytest.approx(40.0, abs=1e-6)
    assert actual_flows["RD_J1_C1"][:2] == ("JNC_1", "COM_1")
    assert actual_flows["RD_J1_C1"][2] == pytest.approx(actual_allocs["COM_1"], abs=1e-6)
    assert actual_flows["RD_J1_C2"][:2] == ("JNC_1", "COM_2")
    assert actual_flows["RD_J1_C2"][2] == pytest.approx(actual_allocs["COM_2"], abs=1e-6)
    assert actual_flows["RD_J1_C1"][2] + actual_flows["RD_J1_C2"][2] == pytest.approx(
        actual_flows["RD_WH_J1"][2], abs=1e-6
    )

    assert [b.strategy for b in result.baselines] == ["population", "equal", "gap"]

    # Also run real optimization against the packaged Zanskar seed request
    zanskar_bytes = json.dumps(zanskar_default_request.model_dump(mode="json")).encode("utf-8")
    z_resp = dispatch_request("POST", "/v1/optimize", zanskar_bytes, "int-opt-zanskar")
    assert z_resp.status_code == 200
    assert z_resp.headers["Cache-Control"] == "no-store"
    z_result = OptimizationResult.model_validate(json.loads(z_resp.body)["data"])
    assert z_result.status == "optimal"
    assert z_result.plan is not None
    assert len(z_result.plan.allocations) == 5
    assert [b.strategy for b in z_result.baselines] == ["population", "equal", "gap"]


def test_backend_integration_simulate_real_engine(
    zanskar_default_request: OptimizationRequest,
) -> None:
    """POST /v1/simulate validates and solves operator allocations through real engine modules."""
    sim_bytes = _load_fixture_bytes("simulate_request_valid.json")
    resp = dispatch_request("POST", "/v1/simulate", sim_bytes, "int-sim-fixture")
    assert resp.status_code == 200
    assert resp.headers["Cache-Control"] == "no-store"
    body = json.loads(resp.body)
    assert body["request_id"] == "int-sim-fixture"
    plan = Plan.model_validate(body["data"])
    assert plan.strategy == "operator"

    # Simulate Zanskar zero-allocation operator plan (feasible, below target coverage)
    z_sim_payload = {
        "request": zanskar_default_request.model_dump(mode="json"),
        "allocations": [
            {"community_id": c.id, "quantity_kg": 0.0}
            for c in zanskar_default_request.communities
        ],
    }
    z_sim_resp = dispatch_request(
        "POST",
        "/v1/simulate",
        json.dumps(z_sim_payload).encode("utf-8"),
        "int-sim-zanskar",
    )
    assert z_sim_resp.status_code == 200
    assert z_sim_resp.headers["Cache-Control"] == "no-store"
    z_plan = Plan.model_validate(json.loads(z_sim_resp.body)["data"])
    assert z_plan.strategy == "operator"
    assert z_plan.minimum_coverage_ratio is not None
    assert z_plan.minimum_coverage_ratio < zanskar_default_request.minimum_coverage_target


def test_backend_integration_lambda_handler_end_to_end() -> None:
    """lambda_handler routes real API GW v2 GET and POST events without mocking dispatch_request."""
    get_res = lambda_handler(
        _apigw_v2_event("GET", "/v1/network", request_id="int-lam-get"),
        None,
    )
    assert get_res["statusCode"] == 200
    assert get_res["isBase64Encoded"] is False
    assert get_res["headers"]["Cache-Control"] == "public, max-age=300"
    get_body = json.loads(get_res["body"])
    assert get_body["request_id"] == "int-lam-get"
    assert NetworkSeed.model_validate(get_body["data"]).warehouse.id == "WH_PADUM"

    known_bytes = _load_fixture_bytes("known_answer_bottleneck_request.json")
    for is_b64, body_str, req_id in (
        (False, known_bytes.decode("utf-8"), "int-lam-post-str"),
        (True, base64.b64encode(known_bytes).decode("ascii"), "int-lam-post-b64"),
    ):
        post_res = lambda_handler(
            _apigw_v2_event(
                "POST",
                "/v1/optimize",
                body=body_str,
                is_base64=is_b64,
                request_id=req_id,
            ),
            None,
        )
        assert post_res["statusCode"] == 200
        assert post_res["isBase64Encoded"] is False
        assert post_res["headers"]["Cache-Control"] == "no-store"
        post_body = json.loads(post_res["body"])
        assert post_body["request_id"] == req_id
        assert OptimizationResult.model_validate(post_body["data"]).status == "optimal"


def test_backend_integration_error_paths_and_infeasible_fixture() -> None:
    """Verify real 422 validation errors and 200 infeasible diagnostic without mocking solver."""
    # Invalid optimization input -> 422 INVALID_INPUT
    bad_opt_bytes = _load_fixture_bytes("invalid_missing_warehouse_operational_source.json")
    bad_opt_resp = dispatch_request("POST", "/v1/optimize", bad_opt_bytes, "int-err-opt")
    assert bad_opt_resp.status_code == 422
    assert bad_opt_resp.headers["Cache-Control"] == "no-store"
    bad_opt_env = ApiErrorEnvelope.model_validate(json.loads(bad_opt_resp.body))
    assert bad_opt_env.error.code == "INVALID_INPUT"
    assert bad_opt_env.request_id == "int-err-opt"

    # Valid but infeasible optimization request -> 200 status="infeasible" with diagnostic
    inf_bytes = _load_fixture_bytes("infeasible_request.json")
    inf_resp = dispatch_request("POST", "/v1/optimize", inf_bytes, "int-inf-opt")
    assert inf_resp.status_code == 200
    assert inf_resp.headers["Cache-Control"] == "no-store"
    inf_result = OptimizationResult.model_validate(json.loads(inf_resp.body)["data"])
    assert inf_result.status == "infeasible"
    assert inf_result.plan is None
    assert inf_result.baselines == []
    assert inf_result.maximum_feasible_minimum_coverage == pytest.approx(0.4, abs=1e-6)

    # Physically infeasible simulation allocations -> 422 INVALID_INPUT
    sim_payload = _load_fixture_json("simulate_request_valid.json")
    sim_payload["allocations"] = [
        {"community_id": a["community_id"], "quantity_kg": 999_999_999.0}
        for a in sim_payload["allocations"]
    ]
    bad_sim_resp = dispatch_request(
        "POST",
        "/v1/simulate",
        json.dumps(sim_payload).encode("utf-8"),
        "int-err-sim",
    )
    assert bad_sim_resp.status_code == 422
    assert bad_sim_resp.headers["Cache-Control"] == "no-store"
    bad_sim_env = ApiErrorEnvelope.model_validate(json.loads(bad_sim_resp.body))
    assert bad_sim_env.error.code == "INVALID_INPUT"


def test_backend_integration_weather_s3_boundary_without_external_network(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GET /v1/weather exercises real weather fallback and S3WeatherCache without network/AWS."""
    # Isolate Open-Meteo network boundary so no external HTTP call is made
    monkeypatch.setattr(
        weather_mod,
        "fetch_open_meteo_weather",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(WeatherFetchError("Offline test")),
    )

    # 1. No configured bucket -> unavailable WeatherResource with HTTP 200
    monkeypatch.delenv("WEATHER_CACHE_BUCKET", raising=False)
    unavail_resp = dispatch_request("GET", "/v1/weather", b"", "int-w-unavail")
    assert unavail_resp.status_code == 200
    unavail_weather = WeatherResource.model_validate(json.loads(unavail_resp.body)["data"])
    assert unavail_weather.status == "unavailable"
    assert unavail_weather.locations == []

    # 2. Fake S3 client pre-seeded with fixture -> real get_weather_snapshot stale fallback
    fresh_bytes = _load_fixture_bytes("weather_resource_fresh.json")

    class _FakeS3Client:
        def get_object(self, *, Bucket: str, Key: str) -> dict[str, Any]:
            assert Bucket == "local-test-bucket"
            assert Key == "weather/latest.json"
            return {"Body": io.BytesIO(fresh_bytes)}

    monkeypatch.setenv("WEATHER_CACHE_BUCKET", "local-test-bucket")
    monkeypatch.setattr(
        backend_router,
        "S3WeatherCache",
        lambda: S3WeatherCache(bucket="local-test-bucket", client=_FakeS3Client()),
    )

    # Pin now_utc via get_weather_snapshot's own interface for deterministic fresh vs stale
    orig_get_weather = weather_mod.get_weather_snapshot
    pinned_now = datetime(2026, 12, 17, 13, 0, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(
        backend_router,
        "get_weather_snapshot",
        lambda cache_adapter=None: orig_get_weather(cache_adapter=cache_adapter, now_utc=pinned_now),
    )
    fresh_resp = dispatch_request("GET", "/v1/weather", b"", "int-w-fresh")
    assert fresh_resp.status_code == 200
    fresh_weather = WeatherResource.model_validate(json.loads(fresh_resp.body)["data"])
    assert fresh_weather.status == "fresh"
    assert len(fresh_weather.locations) >= 1

    pinned_now = datetime(2026, 12, 18, 0, 0, 0, tzinfo=timezone.utc)
    stale_resp = dispatch_request("GET", "/v1/weather", b"", "int-w-stale")
    assert stale_resp.status_code == 200
    stale_weather = WeatherResource.model_validate(json.loads(stale_resp.body)["data"])
    assert stale_weather.status == "stale"
    assert len(stale_weather.locations) >= 1
