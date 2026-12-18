"""Unit tests for WP07 Phase 1: backend configuration, logging, and S3 weather cache."""

from __future__ import annotations

import base64
import copy
import importlib
import io
import json
import logging
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
import scipy  # type: ignore[import-untyped]

import backend
from backend import config as backend_config
from backend import handler as backend_handler
from backend import router as backend_router
from backend.handler import lambda_handler
from backend.router import HttpResponse, dispatch_request
from backend.s3_cache import S3WeatherCache
from contracts.python.engine_types import RawSolveOutcome, RawSolution
from contracts.python.models import WeatherResource
from tools.data.seed import SeedLoadError
from tools.data.weather import WeatherCache
from tools.engine.baselines import OperatorInfeasibleError, SolverTimeoutError
from tools.engine.evaluator import PlanVerificationError


FIXTURE_DIR = Path(__file__).resolve().parents[2] / "contracts" / "fixtures"


def _load_fresh_weather_fixture() -> WeatherResource:
    raw = json.loads((FIXTURE_DIR / "weather_resource_fresh.json").read_text(encoding="utf-8"))
    return WeatherResource.model_validate(raw)


class FakeS3Client:
    """In-memory fake boto3 S3 client for unit testing S3WeatherCache."""

    def __init__(
        self,
        *,
        objects: dict[tuple[str, str], bytes] | None = None,
        get_error: Exception | None = None,
        put_error: Exception | None = None,
    ) -> None:
        self.objects: dict[tuple[str, str], bytes] = dict(objects or {})
        self.get_error = get_error
        self.put_error = put_error
        self.get_calls: list[tuple[str, str]] = []
        self.put_calls: list[dict[str, Any]] = []

    def get_object(self, *, Bucket: str, Key: str) -> dict[str, Any]:
        self.get_calls.append((Bucket, Key))
        if self.get_error is not None:
            raise self.get_error
        key = (Bucket, Key)
        if key not in self.objects:
            raise KeyError(f"NoSuchKey: {Key}")
        return {"Body": io.BytesIO(self.objects[key])}

    def put_object(
        self,
        *,
        Bucket: str,
        Key: str,
        Body: bytes,
        ContentType: str,
    ) -> dict[str, Any]:
        self.put_calls.append(
            {
                "Bucket": Bucket,
                "Key": Key,
                "Body": Body,
                "ContentType": ContentType,
            }
        )
        if self.put_error is not None:
            raise self.put_error
        self.objects[(Bucket, Key)] = Body
        return {"ETag": '"fake-etag"'}


class _ListLogHandler(logging.Handler):
    def __init__(self) -> None:
        super().__init__()
        self.records: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(self.format(record))


def test_config_constants_and_solver_version() -> None:
    assert backend_config.MAX_REQUEST_BYTES == 131072
    assert backend_config.SOLVER_BUDGET_SECONDS == 10.0
    assert backend_config.WEATHER_CACHE_KEY == "weather/latest.json"
    assert backend_config.SCHEMA_VERSION == "0.1"
    assert backend_config.SOLVER_VERSION == f"scipy-highs-{scipy.__version__}"
    assert scipy.__version__ in backend_config.SOLVER_VERSION


def test_weather_cache_bucket_env_handling(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("WEATHER_CACHE_BUCKET", raising=False)
    assert backend_config.get_weather_cache_bucket() is None

    monkeypatch.setenv("WEATHER_CACHE_BUCKET", "")
    assert backend_config.get_weather_cache_bucket() is None

    monkeypatch.setenv("WEATHER_CACHE_BUCKET", "   ")
    assert backend_config.get_weather_cache_bucket() is None

    monkeypatch.setenv("WEATHER_CACHE_BUCKET", "  wintervault-weather-cache  ")
    assert backend_config.get_weather_cache_bucket() == "wintervault-weather-cache"


def test_structured_json_logging_and_sanitization() -> None:
    test_logger = logging.getLogger("wintervault.test.sanitized")
    test_logger.handlers.clear()
    handler = _ListLogHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    test_logger.addHandler(handler)
    test_logger.setLevel(logging.INFO)
    test_logger.propagate = False

    record = backend_config.log_event(
        "optimize_completed",
        request_id="req-123",
        run_id="run-456",
        input_sha256="a" * 64,
        status="optimal",
        runtime_ms=12.34567,
        logger=test_logger,
        secret="super-secret",
        api_token="tok-xyz",
        raw_body='{"sensitive": true}',
        aws_account_id="123456789012",
        arn_note="arn:aws:s3:ap-southeast-2:123456789012:bucket/test",
        key_note="AKIA1234567890ABCDEF",
        safe_count=5,
    )

    assert len(handler.records) == 1
    parsed = json.loads(handler.records[0])
    assert parsed == record
    assert parsed["event"] == "optimize_completed"
    assert parsed["request_id"] == "req-123"
    assert parsed["run_id"] == "run-456"
    assert parsed["input_sha256"] == "a" * 64
    assert parsed["status"] == "optimal"
    assert parsed["runtime_ms"] == 12.346
    assert parsed["safe_count"] == 5

    for redacted_key in ("secret", "api_token", "raw_body", "aws_account_id", "arn_note", "key_note"):
        assert parsed[redacted_key] == "[REDACTED]"

    serialized = handler.records[0]
    assert "super-secret" not in serialized
    assert "tok-xyz" not in serialized
    assert "123456789012" not in serialized
    assert "AKIA1234567890ABCDEF" not in serialized


def test_lazy_boto3_import_not_required_on_package_import(monkeypatch: pytest.MonkeyPatch) -> None:
    assert "boto3" not in sys.modules

    monkeypatch.setitem(sys.modules, "boto3", None)
    reloaded_backend = importlib.reload(backend)
    reloaded_s3 = importlib.reload(sys.modules["backend.s3_cache"])

    assert reloaded_backend is not None
    cache = reloaded_s3.S3WeatherCache(bucket="test-bucket")
    assert cache.load_latest() is None
    cache.save_latest(_load_fresh_weather_fixture())


def test_s3_weather_cache_protocol_and_roundtrip() -> None:
    snapshot = _load_fresh_weather_fixture()
    fake_client = FakeS3Client()
    cache = S3WeatherCache(bucket="wintervault-cache", client=fake_client)

    assert isinstance(cache, WeatherCache)
    assert cache.bucket == "wintervault-cache"
    assert cache.key == "weather/latest.json"

    # Miss before write
    assert cache.load_latest() is None
    assert fake_client.get_calls == [("wintervault-cache", "weather/latest.json")]

    # Write
    cache.save_latest(snapshot)
    assert len(fake_client.put_calls) == 1
    put_call = fake_client.put_calls[0]
    assert put_call["Bucket"] == "wintervault-cache"
    assert put_call["Key"] == "weather/latest.json"
    assert put_call["ContentType"] == "application/json"

    # Hit & reconstruction
    loaded = cache.load_latest()
    assert isinstance(loaded, WeatherResource)
    assert loaded == snapshot


def test_s3_weather_cache_missing_bucket_is_noop(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("WEATHER_CACHE_BUCKET", raising=False)
    fake_client = FakeS3Client()
    cache = S3WeatherCache(client=fake_client)

    assert cache.bucket is None
    assert cache.load_latest() is None
    cache.save_latest(_load_fresh_weather_fixture())
    assert fake_client.get_calls == []
    assert fake_client.put_calls == []


def test_s3_weather_cache_read_and_write_failures_degrade_gracefully(
    caplog: pytest.LogCaptureFixture,
) -> None:
    snapshot = _load_fresh_weather_fixture()
    secret_marker = "arn:aws:iam::123456789012:role/SecretRole"
    failing_client = FakeS3Client(
        get_error=RuntimeError(f"AccessDenied for {secret_marker}"),
        put_error=OSError(f"Network timeout for {secret_marker}"),
    )
    cache = S3WeatherCache(bucket="wintervault-cache", client=failing_client)

    with caplog.at_level(logging.WARNING, logger="wintervault.backend"):
        assert cache.load_latest() is None
        cache.save_latest(snapshot)

    assert len(failing_client.get_calls) == 1
    assert len(failing_client.put_calls) == 1
    assert secret_marker not in caplog.text
    assert "123456789012" not in caplog.text


def test_s3_weather_cache_rejects_corrupt_or_non_finite_json() -> None:
    for bad_body in (b"{not-json", b'{"status":"fresh","nan":NaN}', b'{"unexpected":1}'):
        fake_client = FakeS3Client(
            objects={("wintervault-cache", "weather/latest.json"): bad_body}
        )
        cache = S3WeatherCache(bucket="wintervault-cache", client=fake_client)
        assert cache.load_latest() is None


def test_logging_nested_sanitization_body_keys_and_standard_fields() -> None:
    test_logger = logging.getLogger("wintervault.test.nested")
    test_logger.handlers.clear()
    handler = _ListLogHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    test_logger.addHandler(handler)
    test_logger.setLevel(logging.INFO)
    test_logger.propagate = False

    record = backend_config.log_event(
        "nested_check",
        request_id="arn:aws:sts::123456789012:assumed-role/r",
        run_id="AKIA1234567890ABCDEF",
        input_sha256="b" * 64,
        status="ok",
        logger=test_logger,
        nobody="safe-benign-value",
        body="sensitive-body",
        raw_body="sensitive-raw",
        request_body="sensitive-req",
        body_bytes=b"sensitive-bytes",
        details={
            "nested": {"secret": "hidden-secret"},
            "items": [{"token": "hidden-token"}, "arn:aws:s3:ap-southeast-2:123456789012:b/k"],
        },
    )

    parsed = json.loads(handler.records[0])
    assert parsed == record
    assert parsed["nobody"] == "safe-benign-value"
    assert parsed["request_id"] == "[REDACTED]"
    assert parsed["run_id"] == "[REDACTED]"
    assert parsed["input_sha256"] == "b" * 64
    assert parsed["status"] == "ok"
    for key in ("body", "raw_body", "request_body", "body_bytes"):
        assert parsed[key] == "[REDACTED]"
    assert parsed["details"]["nested"]["secret"] == "[REDACTED]"
    assert parsed["details"]["items"][0]["token"] == "[REDACTED]"
    assert parsed["details"]["items"][1] == "[REDACTED]"
    assert "hidden-secret" not in handler.records[0]
    assert "hidden-token" not in handler.records[0]
    assert "123456789012" not in handler.records[0]


def test_logging_handles_broken_str_and_raising_handler() -> None:
    class _BrokenStr:
        def __str__(self) -> str:
            raise RuntimeError("boom-in-str")

    class _RaisingHandler(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            raise OSError("disk-full")

    bad_logger = logging.getLogger("wintervault.test.raising")
    bad_logger.handlers.clear()
    bad_logger.addHandler(_RaisingHandler())
    bad_logger.setLevel(logging.INFO)
    bad_logger.propagate = False

    record = backend_config.log_event(
        "resilient_log",
        request_id="req-safe",
        logger=bad_logger,
        broken=_BrokenStr(),
    )
    assert record["event"] == "resilient_log"
    assert record["request_id"] == "req-safe"
    assert record["broken"] == "<unrepresentable>"


def test_s3_response_body_closed_on_success_and_read_error() -> None:
    snapshot = _load_fresh_weather_fixture()
    payload_bytes = json.dumps(snapshot.model_dump(mode="json")).encode("utf-8")

    class _TrackingBody:
        def __init__(self, data: bytes | None = None, *, fail_read: bool = False) -> None:
            self._data = data or b""
            self._fail_read = fail_read
            self.closed = False

        def read(self) -> bytes:
            if self._fail_read:
                raise OSError("stream broken")
            return self._data

        def close(self) -> None:
            self.closed = True

    good_body = _TrackingBody(payload_bytes)
    good_client = SimpleNamespace(get_object=lambda **_: {"Body": good_body})
    cache_ok = S3WeatherCache(bucket="wintervault-cache", client=good_client)
    assert cache_ok.load_latest() == snapshot
    assert good_body.closed is True

    bad_body = _TrackingBody(fail_read=True)
    bad_client = SimpleNamespace(get_object=lambda **_: {"Body": bad_body})
    cache_err = S3WeatherCache(bucket="wintervault-cache", client=bad_client)
    assert cache_err.load_latest() is None
    assert bad_body.closed is True


def test_s3_unexpected_body_types_and_client_init_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for unexpected in (12345, object(), None):
        client = SimpleNamespace(get_object=lambda *_, body=unexpected, **__: {"Body": body})
        cache = S3WeatherCache(bucket="wintervault-cache", client=client)
        assert cache.load_latest() is None

    # Empty / whitespace bucket via env and constructor
    for env_val in ("", "   "):
        monkeypatch.setenv("WEATHER_CACHE_BUCKET", env_val)
        fake_client = FakeS3Client()
        c_env = S3WeatherCache(client=fake_client)
        assert c_env.bucket is None
        assert c_env.load_latest() is None
        c_env.save_latest(_load_fresh_weather_fixture())
        assert fake_client.get_calls == []
        assert fake_client.put_calls == []

        c_arg = S3WeatherCache(bucket=env_val, client=fake_client)
        assert c_arg.bucket is None
        assert c_arg.load_latest() is None
        c_arg.save_latest(_load_fresh_weather_fixture())
        assert fake_client.get_calls == []
        assert fake_client.put_calls == []

    # boto3.client("s3") raising during initialization
    fake_boto3 = SimpleNamespace(client=lambda *_args, **_kwargs: (_ for _ in ()).throw(RuntimeError("no creds")))
    monkeypatch.setitem(sys.modules, "boto3", fake_boto3)
    cache_init_fail = S3WeatherCache(bucket="wintervault-cache")
    assert cache_init_fail.load_latest() is None
    cache_init_fail.save_latest(_load_fresh_weather_fixture())


def test_s3_save_latest_serialization_failure_degrades_gracefully() -> None:
    fake_client = FakeS3Client()
    cache = S3WeatherCache(bucket="wintervault-cache", client=fake_client)

    class _BadSnapshot:
        def model_dump(self, **_kwargs: Any) -> dict[str, Any]:
            raise TypeError("cannot serialize")

    cache.save_latest(_BadSnapshot())  # type: ignore[arg-type]
    assert fake_client.put_calls == []


def test_clean_subprocess_imports_backend_without_boto3() -> None:
    repo_root = str(Path(__file__).resolve().parents[2])
    script = (
        "import sys; "
        "sys.modules['boto3'] = None; "
        "import backend, backend.config, backend.s3_cache; "
        "c = backend.s3_cache.S3WeatherCache(bucket='b'); "
        "assert c.load_latest() is None; "
        "print('SUBPROCESS_OK')"
    )
    proc = subprocess.run(
        [sys.executable, "-c", script],
        cwd=repo_root,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    assert "SUBPROCESS_OK" in proc.stdout


def _load_fixture_bytes(name: str) -> bytes:
    return (FIXTURE_DIR / name).read_bytes()


def _load_fixture_dict(name: str) -> dict[str, Any]:
    return json.loads((FIXTURE_DIR / name).read_text(encoding="utf-8"))


def _assert_envelope(resp: HttpResponse, expected_status: int, expected_request_id: str) -> dict[str, Any]:
    assert resp.status_code == expected_status
    assert resp.headers["Content-Type"] == "application/json; charset=utf-8"
    body = json.loads(resp.body)
    assert body["request_id"] == expected_request_id
    return body


def test_router_get_health_network_weather_and_templates(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    health_resp = dispatch_request("GET", "/health", b"", "req-health")
    health_body = _assert_envelope(health_resp, 200, "req-health")
    assert health_body["data"] == {
        "status": "ok",
        "schema_version": "0.1",
        "solver_version": backend_config.SOLVER_VERSION,
    }

    net_resp = dispatch_request("GET", "/v1/network", b"", "req-net")
    net_body = _assert_envelope(net_resp, 200, "req-net")
    assert net_resp.headers["Cache-Control"] == "public, max-age=300"
    assert net_body["data"]["warehouse"]["id"] == "WH_PADUM"

    tmpl_resp = dispatch_request("GET", "/v1/scenario/templates", b"", "req-tmpl")
    tmpl_body = _assert_envelope(tmpl_resp, 200, "req-tmpl")
    assert isinstance(tmpl_body["data"], list)
    assert len(tmpl_body["data"]) >= 1

    fresh = _load_fresh_weather_fixture()
    stale = fresh.model_copy(update={"status": "stale"})
    unavailable = WeatherResource.model_validate(_load_fixture_dict("weather_resource_unavailable.json"))
    for expected_weather in (fresh, stale, unavailable):
        monkeypatch.setattr(
            backend_router,
            "get_weather_snapshot",
            lambda cache_adapter=None, snap=expected_weather: snap,
        )
        w_resp = dispatch_request("GET", "/v1/weather", b"", f"req-w-{expected_weather.status}")
        w_body = _assert_envelope(w_resp, 200, f"req-w-{expected_weather.status}")
        assert w_body["data"]["status"] == expected_weather.status

    monkeypatch.setattr(
        backend_router,
        "load_seed_network",
        lambda: (_ for _ in ()).throw(SeedLoadError("secret-path-missing")),
    )
    err_net = dispatch_request("GET", "/v1/network", b"", "req-net-err")
    err_body = _assert_envelope(err_net, 500, "req-net-err")
    assert err_body["error"]["code"] == "INTERNAL_ERROR"
    assert "secret-path-missing" not in err_net.body


def test_router_404_routes_and_methods() -> None:
    for method, path in (
        ("GET", "/v1/plans/abc"),
        ("GET", "/v1/plans/abc/export"),
        ("GET", "/v1/does-not-exist"),
        ("POST", "/health"),
    ):
        resp = dispatch_request(method, path, b"", "req-404")
        body = _assert_envelope(resp, 404, "req-404")
        assert body["error"]["code"] == "NOT_FOUND"


def test_router_payload_size_limit_and_malformed_json() -> None:
    over_limit = b"{" + (b" " * backend_config.MAX_REQUEST_BYTES) + b"}"
    assert len(over_limit) == backend_config.MAX_REQUEST_BYTES + 2
    resp_413 = dispatch_request("POST", "/v1/optimize", over_limit, "req-413")
    body_413 = _assert_envelope(resp_413, 413, "req-413")
    assert body_413["error"]["code"] == "PAYLOAD_TOO_LARGE"

    # Exactly 131072 bytes must pass the size guard and reach JSON/schema validation (422, not 413)
    exact_limit = b"{}" + (b" " * (backend_config.MAX_REQUEST_BYTES - 2))
    assert len(exact_limit) == backend_config.MAX_REQUEST_BYTES
    resp_exact = dispatch_request("POST", "/v1/optimize", exact_limit, "req-exact")
    body_exact = _assert_envelope(resp_exact, 422, "req-exact")
    assert body_exact["error"]["code"] == "INVALID_INPUT"

    for bad_bytes in (
        b"",
        b"   ",
        b"{not-json",
        b"\xff\xfe",
        b'{"available_stock_kg": NaN}',
        b'{"available_stock_kg": Infinity}',
        b'{"available_stock_kg": -Infinity}',
    ):
        resp_400 = dispatch_request("POST", "/v1/optimize", bad_bytes, "req-400")
        body_400 = _assert_envelope(resp_400, 400, "req-400")
        assert body_400["error"]["code"] == "MALFORMED_JSON"


def test_router_optimize_validation_and_baseline_precedence(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    invalid_bytes = _load_fixture_bytes("invalid_semantic_weight_sum.json")
    resp_422 = dispatch_request("POST", "/v1/optimize", invalid_bytes, "req-422-weight")
    body_422 = _assert_envelope(resp_422, 422, "req-422-weight")
    assert body_422["error"]["code"] == "INVALID_INPUT"
    assert len(body_422["error"]["details"]) >= 1

    # Infeasible baseline_allocations must fail with 422 BEFORE solve_optimal_plan is called
    optimizer_calls = 0

    def _forbid_optimizer(*_args: Any, **_kwargs: Any) -> Any:
        nonlocal optimizer_calls
        optimizer_calls += 1
        raise AssertionError("solve_optimal_plan must not run when baseline_allocations is infeasible")

    monkeypatch.setattr(backend_router, "solve_optimal_plan", _forbid_optimizer)
    monkeypatch.setattr(
        backend_router,
        "validate_and_solve_operator_raw",
        lambda **_kwargs: (_ for _ in ()).throw(OperatorInfeasibleError(["exceeds road cap"])),
    )

    req_with_op = _load_fixture_bytes("valid_representative_with_operator_request.json")
    resp_op_422 = dispatch_request("POST", "/v1/optimize", req_with_op, "req-op-422")
    body_op_422 = _assert_envelope(resp_op_422, 422, "req-op-422")
    assert body_op_422["error"]["code"] == "INVALID_INPUT"
    assert body_op_422["error"]["details"][0]["path"] == "/baseline_allocations"
    assert optimizer_calls == 0


def test_router_optimize_optimal_infeasible_timeout_error_and_shared_deadline(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    req_bytes = _load_fixture_bytes("valid_representative_with_operator_request.json")

    # 1. End-to-end optimal with real local solver + shared deadline verification
    observed_deadlines: list[float] = []
    orig_op = backend_router.validate_and_solve_operator_raw
    orig_opt = backend_router.solve_optimal_plan
    orig_base = backend_router.generate_baseline_raws

    def _spy_op(*args: Any, **kwargs: Any) -> Any:
        observed_deadlines.append(kwargs["deadline"])
        return orig_op(*args, **kwargs)

    def _spy_opt(net: Any, system: Any, deadline: float) -> Any:
        observed_deadlines.append(deadline)
        return orig_opt(net, system, deadline)

    def _spy_base(*args: Any, **kwargs: Any) -> Any:
        observed_deadlines.append(kwargs["deadline"])
        return orig_base(*args, **kwargs)

    monkeypatch.setattr(backend_router, "validate_and_solve_operator_raw", _spy_op)
    monkeypatch.setattr(backend_router, "solve_optimal_plan", _spy_opt)
    monkeypatch.setattr(backend_router, "generate_baseline_raws", _spy_base)

    with caplog.at_level(logging.INFO, logger="wintervault.backend"):
        resp_opt = dispatch_request("POST", "/v1/optimize", req_bytes, "req-opt-ok")

    body_opt = _assert_envelope(resp_opt, 200, "req-opt-ok")
    assert resp_opt.headers["Cache-Control"] == "no-store"
    assert body_opt["data"]["status"] == "optimal"
    assert body_opt["data"]["plan"]["strategy"] == "optimized"
    assert len(body_opt["data"]["baselines"]) == 4
    assert len(observed_deadlines) == 3
    assert len(set(observed_deadlines)) == 1
    assert "req-opt-ok" in caplog.text
    assert body_opt["data"]["input_sha256"] in caplog.text
    assert "available_stock_kg" not in caplog.text

    # 2. Infeasible outcome
    minimal_bytes = _load_fixture_bytes("valid_minimal_request.json")
    monkeypatch.setattr(
        backend_router,
        "solve_optimal_plan",
        lambda *_a, **_kw: RawSolveOutcome(
            status="infeasible",
            raw_solution=None,
            max_feasible_alpha=0.4,
            warnings=["Infeasible target"],
        ),
    )
    resp_inf = dispatch_request("POST", "/v1/optimize", minimal_bytes, "req-inf")
    body_inf = _assert_envelope(resp_inf, 200, "req-inf")
    assert body_inf["data"]["status"] == "infeasible"
    assert body_inf["data"]["plan"] is None
    assert body_inf["data"]["baselines"] == []
    assert body_inf["data"]["maximum_feasible_minimum_coverage"] == 0.4

    # 3. Timeout outcome (from solve_optimal_plan)
    monkeypatch.setattr(
        backend_router,
        "solve_optimal_plan",
        lambda *_a, **_kw: RawSolveOutcome(
            status="timeout",
            raw_solution=None,
            max_feasible_alpha=None,
            warnings=["Deadline exceeded"],
        ),
    )
    resp_to = dispatch_request("POST", "/v1/optimize", minimal_bytes, "req-to")
    body_to = _assert_envelope(resp_to, 200, "req-to")
    assert body_to["data"]["status"] == "timeout"
    assert body_to["data"]["plan"] is None
    assert body_to["data"]["baselines"] == []

    # 4. PlanVerificationError -> 200 status="error"
    monkeypatch.setattr(
        backend_router,
        "solve_optimal_plan",
        lambda *_a, **_kw: RawSolveOutcome(
            status="optimal",
            raw_solution=RawSolution(
                strategy="optimized",
                allocations_by_id={"COM_1": 10.0},
                raw_edge_flows={},
                solver_status="optimal",
                objective_values={},
            ),
            max_feasible_alpha=None,
            warnings=[],
        ),
    )
    monkeypatch.setattr(
        backend_router,
        "materialize_and_verify_plan",
        lambda **_kw: (_ for _ in ()).throw(PlanVerificationError(["Post-check failed"])),
    )
    resp_verr = dispatch_request("POST", "/v1/optimize", minimal_bytes, "req-verr")
    body_verr = _assert_envelope(resp_verr, 200, "req-verr")
    assert body_verr["data"]["status"] == "error"
    assert body_verr["data"]["plan"] is None
    assert body_verr["data"]["baselines"] == []

    # 5. Unhandled exception -> 500 INTERNAL_ERROR without leaking exception text
    monkeypatch.setattr(
        backend_router,
        "build_dispatch_graph",
        lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("internal-secret-detail")),
    )
    resp_500 = dispatch_request("POST", "/v1/optimize", minimal_bytes, "req-500")
    body_500 = _assert_envelope(resp_500, 500, "req-500")
    assert body_500["error"]["code"] == "INTERNAL_ERROR"
    assert "internal-secret-detail" not in resp_500.body


def test_router_simulate_success_infeasible_invalid_timeout_and_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sim_payload = _load_fixture_dict("simulate_request_valid.json")
    # Set a different valid baseline_allocations on inner request to prove top-level allocations is authoritative
    sim_payload["request"]["baseline_allocations"] = [
        {"community_id": a["community_id"], "quantity_kg": 0.0}
        for a in sim_payload["allocations"]
    ]
    sim_bytes = json.dumps(sim_payload).encode("utf-8")

    resp_ok = dispatch_request("POST", "/v1/simulate", sim_bytes, "req-sim-ok")
    body_ok = _assert_envelope(resp_ok, 200, "req-sim-ok")
    assert resp_ok.headers["Cache-Control"] == "no-store"
    assert body_ok["data"]["strategy"] == "operator"
    assert body_ok["data"]["allocations"] == sim_payload["allocations"]

    # Unknown field on SimulateRequest -> 422
    bad_sim = dict(sim_payload)
    bad_sim["extra_field"] = 123
    resp_extra = dispatch_request("POST", "/v1/simulate", json.dumps(bad_sim).encode("utf-8"), "req-sim-extra")
    assert _assert_envelope(resp_extra, 422, "req-sim-extra")["error"]["code"] == "INVALID_INPUT"

    # Invalid allocations -> 422
    bad_alloc = dict(sim_payload)
    bad_alloc["allocations"] = []
    resp_bad_alloc = dispatch_request("POST", "/v1/simulate", json.dumps(bad_alloc).encode("utf-8"), "req-sim-alloc")
    assert _assert_envelope(resp_bad_alloc, 422, "req-sim-alloc")["error"]["code"] == "INVALID_INPUT"

    # Physically infeasible allocations -> 422
    monkeypatch.setattr(
        backend_router,
        "validate_and_solve_operator_raw",
        lambda **_kw: (_ for _ in ()).throw(OperatorInfeasibleError(["exceeds storage"])),
    )
    resp_inf = dispatch_request("POST", "/v1/simulate", sim_bytes, "req-sim-inf")
    assert _assert_envelope(resp_inf, 422, "req-sim-inf")["error"]["code"] == "INVALID_INPUT"

    # Solver timeout -> 503 SOLVER_TIMEOUT
    monkeypatch.setattr(
        backend_router,
        "validate_and_solve_operator_raw",
        lambda **_kw: (_ for _ in ()).throw(SolverTimeoutError("deadline exceeded")),
    )
    resp_to = dispatch_request("POST", "/v1/simulate", sim_bytes, "req-sim-to")
    assert _assert_envelope(resp_to, 503, "req-sim-to")["error"]["code"] == "SOLVER_TIMEOUT"

    # Unhandled internal error -> 500 INTERNAL_ERROR without leaking message
    monkeypatch.setattr(
        backend_router,
        "validate_and_solve_operator_raw",
        lambda **_kw: (_ for _ in ()).throw(RuntimeError("secret-sim-crash")),
    )
    resp_500 = dispatch_request("POST", "/v1/simulate", sim_bytes, "req-sim-500")
    body_500 = _assert_envelope(resp_500, 500, "req-sim-500")
    assert body_500["error"]["code"] == "INTERNAL_ERROR"
    assert "secret-sim-crash" not in resp_500.body


def test_router_simulate_ignores_valid_and_invalid_nested_baseline_allocations() -> None:
    base_payload = _load_fixture_dict("simulate_request_valid.json")

    # 1. Valid (different) nested baseline_allocations is ignored
    valid_nested = json.loads(json.dumps(base_payload))
    valid_nested["request"]["baseline_allocations"] = [
        {"community_id": a["community_id"], "quantity_kg": 0.0}
        for a in base_payload["allocations"]
    ]
    resp_valid_nested = dispatch_request(
        "POST", "/v1/simulate", json.dumps(valid_nested).encode("utf-8"), "req-sim-ign-1"
    )
    body_valid_nested = _assert_envelope(resp_valid_nested, 200, "req-sim-ign-1")
    assert body_valid_nested["data"]["allocations"] == base_payload["allocations"]

    # 2. Invalid / non-existent / negative nested baseline_allocations is also ignored
    invalid_nested = json.loads(json.dumps(base_payload))
    invalid_nested["request"]["baseline_allocations"] = [
        {"community_id": "NON_EXISTENT_VILLAGE", "quantity_kg": -999.0}
    ]
    resp_invalid_nested = dispatch_request(
        "POST", "/v1/simulate", json.dumps(invalid_nested).encode("utf-8"), "req-sim-ign-2"
    )
    body_invalid_nested = _assert_envelope(resp_invalid_nested, 200, "req-sim-ign-2")
    assert body_invalid_nested["data"]["allocations"] == base_payload["allocations"]

    # 3. Invalid top-level allocations still returns 422
    bad_top = json.loads(json.dumps(invalid_nested))
    bad_top["allocations"] = [{"community_id": "NON_EXISTENT_VILLAGE", "quantity_kg": 1.0}]
    resp_bad_top = dispatch_request(
        "POST", "/v1/simulate", json.dumps(bad_top).encode("utf-8"), "req-sim-bad-top"
    )
    assert _assert_envelope(resp_bad_top, 422, "req-sim-bad-top")["error"]["code"] == "INVALID_INPUT"


def test_router_post_cache_control_no_store_on_parsing_and_validation_errors() -> None:
    over_limit = b"{" + (b" " * backend_config.MAX_REQUEST_BYTES) + b"}"
    for endpoint in ("/v1/optimize", "/v1/simulate"):
        for payload_bytes, expected_status in (
            (over_limit, 413),
            (b"{malformed", 400),
            (b"\xff\xfe", 400),
        ):
            resp = dispatch_request("POST", endpoint, payload_bytes, "req-cc")
            assert resp.status_code == expected_status
            assert resp.headers.get("Cache-Control") == "no-store"

    health_resp = dispatch_request("GET", "/health", b"", "req-cc-health")
    assert "Cache-Control" not in health_resp.headers
    not_found_resp = dispatch_request("GET", "/v1/unknown", b"", "req-cc-404")
    assert "Cache-Control" not in not_found_resp.headers


def test_router_simulate_structural_422_logs_without_leaking_values(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.INFO, logger="wintervault.backend"):
        resp_list = dispatch_request(
            "POST", "/v1/simulate", b'["secret-array-value"]', "req-sim-list"
        )
        resp_keys = dispatch_request(
            "POST", "/v1/simulate", b'{"unexpected_key":"secret-key-value"}', "req-sim-keys"
        )

    assert _assert_envelope(resp_list, 422, "req-sim-list")["error"]["code"] == "INVALID_INPUT"
    assert _assert_envelope(resp_keys, 422, "req-sim-keys")["error"]["code"] == "INVALID_INPUT"
    assert "simulate_invalid_input" in caplog.text
    assert "req-sim-list" in caplog.text
    assert "req-sim-keys" in caplog.text
    assert "secret-array-value" not in caplog.text
    assert "secret-key-value" not in caplog.text


def test_router_normalizes_empty_and_whitespace_request_ids(
    caplog: pytest.LogCaptureFixture,
) -> None:
    for raw_id in ("", "   "):
        resp_ok = dispatch_request("GET", "/health", b"", raw_id)
        assert resp_ok.status_code == 200
        ok_id = json.loads(resp_ok.body)["request_id"]
        assert isinstance(ok_id, str) and ok_id.startswith("req_") and len(ok_id) > 4

        with caplog.at_level(logging.INFO, logger="wintervault.backend"):
            caplog.clear()
            resp_err = dispatch_request("POST", "/v1/simulate", b"{bad", raw_id)
        assert resp_err.status_code == 400
        err_id = json.loads(resp_err.body)["request_id"]
        assert isinstance(err_id, str) and err_id.startswith("req_") and len(err_id) > 4
        assert err_id in caplog.text


def _apigw_v2_event(
    method: str,
    raw_path: str,
    *,
    body: Any = None,
    is_base64: bool = False,
    request_id: str | None = "apigw-req-1",
) -> dict[str, Any]:
    req_ctx: dict[str, Any] = {"http": {"method": method, "path": raw_path}}
    if request_id is not None:
        req_ctx["requestId"] = request_id
    event: dict[str, Any] = {
        "version": "2.0",
        "rawPath": raw_path,
        "requestContext": req_ctx,
        "isBase64Encoded": is_base64,
    }
    if body is not None:
        event["body"] = body
    return event


def test_lambda_handler_get_and_post_string_and_base64_events(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: list[tuple[str, str, bytes, str]] = []

    def _fake_dispatch(method: str, path: str, body_bytes: bytes, request_id: str) -> HttpResponse:
        captured.append((method, path, body_bytes, request_id))
        return HttpResponse(
            status_code=200,
            headers={"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"},
            body=json.dumps({"data": {"ok": True}, "request_id": request_id}),
        )

    monkeypatch.setattr(backend_handler, "dispatch_request", _fake_dispatch)

    # 1. GET event with missing body
    get_event = _apigw_v2_event("GET", "/v1/network", body=None, request_id="req-get-1")
    get_snapshot = copy.deepcopy(get_event)
    res_get = lambda_handler(get_event, None)
    assert get_event == get_snapshot
    assert res_get["statusCode"] == 200
    assert res_get["isBase64Encoded"] is False
    assert res_get["headers"]["Cache-Control"] == "no-store"
    assert json.loads(res_get["body"])["request_id"] == "req-get-1"
    assert captured[-1] == ("GET", "/v1/network", b"", "req-get-1")

    # 2. POST event with normal UTF-8 string body
    post_event = _apigw_v2_event("POST", "/v1/optimize", body='{"k":"v"}', request_id="req-post-1")
    res_post = lambda_handler(post_event, None)
    assert res_post["statusCode"] == 200
    assert captured[-1] == ("POST", "/v1/optimize", b'{"k":"v"}', "req-post-1")

    # 3. Base64-encoded POST body
    b64_payload = base64.b64encode(b'{"encoded":true}').decode("ascii")
    b64_event = _apigw_v2_event(
        "POST", "/v1/simulate", body=b64_payload, is_base64=True, request_id="req-b64-1"
    )
    b64_snapshot = copy.deepcopy(b64_event)
    res_b64 = lambda_handler(b64_event, None)
    assert b64_event == b64_snapshot
    assert res_b64["statusCode"] == 200
    assert captured[-1] == ("POST", "/v1/simulate", b'{"encoded":true}', "req-b64-1")

    # 4. Empty string body
    empty_event = _apigw_v2_event("POST", "/v1/optimize", body="", request_id="req-empty-1")
    lambda_handler(empty_event, None)
    assert captured[-1] == ("POST", "/v1/optimize", b"", "req-empty-1")


def test_lambda_handler_request_id_fallbacks_invalid_base64_malformed_event_and_errors(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    captured_ids: list[str] = []

    def _fake_dispatch(method: str, path: str, body_bytes: bytes, request_id: str) -> HttpResponse:
        captured_ids.append(request_id)
        return HttpResponse(
            status_code=200,
            headers={"Content-Type": "application/json; charset=utf-8"},
            body=json.dumps({"data": {}, "request_id": request_id}),
        )

    monkeypatch.setattr(backend_handler, "dispatch_request", _fake_dispatch)

    # Context aws_request_id fallback when event.requestContext.requestId is missing
    no_id_event = _apigw_v2_event("GET", "/health", request_id=None)
    res_ctx = lambda_handler(no_id_event, SimpleNamespace(aws_request_id="ctx-req-99"))
    assert json.loads(res_ctx["body"])["request_id"] == "ctx-req-99"
    assert captured_ids[-1] == "ctx-req-99"

    # Generated fallback when both event and context lack request ID
    res_gen = lambda_handler(no_id_event, None)
    gen_id = json.loads(res_gen["body"])["request_id"]
    assert isinstance(gen_id, str) and gen_id.startswith("req_") and len(gen_id) > 4
    assert captured_ids[-1] == gen_id

    # Invalid base64 body -> 400 MALFORMED_JSON
    bad_b64_event = _apigw_v2_event(
        "POST", "/v1/optimize", body="!!!not-valid-base64!!!", is_base64=True, request_id="req-bad-b64"
    )
    res_bad_b64 = lambda_handler(bad_b64_event, None)
    assert res_bad_b64["statusCode"] == 400
    assert res_bad_b64["isBase64Encoded"] is False
    bad_b64_json = json.loads(res_bad_b64["body"])
    assert bad_b64_json["error"]["code"] == "MALFORMED_JSON"
    assert bad_b64_json["request_id"] == "req-bad-b64"

    # Malformed non-dict event -> 400 MALFORMED_JSON
    res_malformed = lambda_handler(["not", "a", "dict"], None)  # type: ignore[arg-type]
    assert res_malformed["statusCode"] == 400
    malformed_json = json.loads(res_malformed["body"])
    assert malformed_json["error"]["code"] == "MALFORMED_JSON"
    assert malformed_json["request_id"].startswith("req_")

    # Unhandled router exception -> 500 INTERNAL_ERROR without leaking details
    monkeypatch.setattr(
        backend_handler,
        "dispatch_request",
        lambda **_kw: (_ for _ in ()).throw(RuntimeError("secret-lambda-boom")),
    )
    with caplog.at_level(logging.ERROR, logger="wintervault.backend"):
        res_500 = lambda_handler(_apigw_v2_event("GET", "/health", request_id="req-500-lam"), None)
    assert res_500["statusCode"] == 500
    body_500 = json.loads(res_500["body"])
    assert body_500["error"]["code"] == "INTERNAL_ERROR"
    assert body_500["request_id"] == "req-500-lam"
    assert "secret-lambda-boom" not in res_500["body"]
    assert "secret-lambda-boom" not in caplog.text


def test_lambda_handler_cold_init_and_seed_warm_loading_without_aws(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert "boto3" not in sys.modules
    for mod_name in ("numpy", "scipy.optimize", "networkx", "pydantic"):
        assert mod_name in sys.modules

    init_calls = {"network": 0, "templates": 0}
    monkeypatch.setattr(
        backend_handler,
        "load_seed_network",
        lambda: init_calls.__setitem__("network", init_calls["network"] + 1),
    )
    monkeypatch.setattr(
        backend_handler,
        "load_scenario_templates",
        lambda: init_calls.__setitem__("templates", init_calls["templates"] + 1),
    )
    backend_handler._warm_init()
    assert init_calls == {"network": 1, "templates": 1}

    # SeedLoadError during init must degrade gracefully without raising
    monkeypatch.setattr(
        backend_handler,
        "load_seed_network",
        lambda: (_ for _ in ()).throw(SeedLoadError("missing seed")),
    )
    backend_handler._warm_init()

    # End-to-end real GET /health invocation through lambda_handler
    res = lambda_handler(_apigw_v2_event("GET", "/health", request_id="req-real-health"), None)
    assert res["statusCode"] == 200
    parsed = json.loads(res["body"])
    assert parsed["data"]["status"] == "ok"
    assert parsed["request_id"] == "req-real-health"
    assert "boto3" not in sys.modules


def test_lambda_handler_base64_size_preflight_and_exact_limit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    forwarded: list[bytes] = []

    def _fake_dispatch(method: str, path: str, body_bytes: bytes, request_id: str) -> HttpResponse:
        forwarded.append(body_bytes)
        return HttpResponse(
            status_code=422,
            headers={"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"},
            body=json.dumps({"error": {"code": "INVALID_INPUT", "message": "x", "details": []}, "request_id": request_id}),
        )

    monkeypatch.setattr(backend_handler, "dispatch_request", _fake_dispatch)

    # 1. Exactly 131072 decoded bytes must be decoded and forwarded
    exact_raw = b"{}" + (b" " * (backend_config.MAX_REQUEST_BYTES - 2))
    assert len(exact_raw) == 131072
    exact_b64 = base64.b64encode(exact_raw).decode("ascii")
    assert len(exact_b64) == 174764 and exact_b64.endswith("=")

    res_exact = lambda_handler(
        _apigw_v2_event("POST", "/v1/optimize", body=exact_b64, is_base64=True, request_id="req-b64-exact"),
        None,
    )
    assert res_exact["statusCode"] == 422
    assert len(forwarded) == 1
    assert forwarded[0] == exact_raw

    # Spy on base64.b64decode to prove 131073 and oversized payloads are rejected BEFORE decoding
    decode_calls = 0
    orig_b64decode = base64.b64decode

    def _spy_b64decode(*args: Any, **kwargs: Any) -> bytes:
        nonlocal decode_calls
        decode_calls += 1
        return orig_b64decode(*args, **kwargs)

    monkeypatch.setattr(base64, "b64decode", _spy_b64decode)

    # 2. 131073 decoded bytes -> 413 without calling base64.b64decode
    over_one_b64 = base64.b64encode(b"a" * (backend_config.MAX_REQUEST_BYTES + 1)).decode("ascii")
    assert len(over_one_b64) == 174764 and not over_one_b64.endswith("=")
    res_over_one = lambda_handler(
        _apigw_v2_event("POST", "/v1/optimize", body=over_one_b64, is_base64=True, request_id="req-b64-131073"),
        None,
    )
    assert res_over_one["statusCode"] == 413
    assert res_over_one["headers"]["Cache-Control"] == "no-store"
    assert json.loads(res_over_one["body"])["error"]["code"] == "PAYLOAD_TOO_LARGE"
    assert decode_calls == 0

    # 3. Clearly oversized encoded payload -> 413 without calling base64.b64decode
    huge_b64 = base64.b64encode(b"b" * 200_000).decode("ascii")
    res_huge = lambda_handler(
        _apigw_v2_event("POST", "/v1/simulate", body=huge_b64, is_base64=True, request_id="req-b64-huge"),
        None,
    )
    assert res_huge["statusCode"] == 413
    assert res_huge["headers"]["Cache-Control"] == "no-store"
    assert json.loads(res_huge["body"])["error"]["code"] == "PAYLOAD_TOO_LARGE"
    assert decode_calls == 0

    # 4. Malformed base64 (including oversized invalid characters) -> 400 MALFORMED_JSON
    for bad_b64 in ("abc", "not\u2603ascii", "!" * 200_000):
        res_bad = lambda_handler(
            _apigw_v2_event("POST", "/v1/optimize", body=bad_b64, is_base64=True, request_id="req-b64-bad"),
            None,
        )
        assert res_bad["statusCode"] == 400
        assert res_bad["headers"]["Cache-Control"] == "no-store"
        assert json.loads(res_bad["body"])["error"]["code"] == "MALFORMED_JSON"


def test_lambda_handler_error_cache_control_headers_on_post_vs_get(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    huge_b64 = base64.b64encode(b"x" * 200_000).decode("ascii")

    for post_path in ("/v1/optimize", "/v1/simulate"):
        # Invalid base64 -> 400 with Cache-Control: no-store
        res_b64 = lambda_handler(
            _apigw_v2_event("POST", post_path, body="!!!bad!!!", is_base64=True, request_id="req-cc-1"),
            None,
        )
        assert res_b64["statusCode"] == 400
        assert res_b64["headers"]["Cache-Control"] == "no-store"

        # Unsupported body type -> 400 with Cache-Control: no-store
        res_type = lambda_handler(
            _apigw_v2_event("POST", post_path, body=12345, is_base64=False, request_id="req-cc-2"),
            None,
        )
        assert res_type["statusCode"] == 400
        assert res_type["headers"]["Cache-Control"] == "no-store"

        # Oversized encoded body -> 413 with Cache-Control: no-store
        res_size = lambda_handler(
            _apigw_v2_event("POST", post_path, body=huge_b64, is_base64=True, request_id="req-cc-3"),
            None,
        )
        assert res_size["statusCode"] == 413
        assert res_size["headers"]["Cache-Control"] == "no-store"

    # GET route error must NOT include Cache-Control: no-store
    monkeypatch.setattr(
        backend_handler,
        "dispatch_request",
        lambda **_kw: (_ for _ in ()).throw(RuntimeError("boom")),
    )
    res_get_err = lambda_handler(
        _apigw_v2_event("GET", "/health", request_id="req-cc-get"),
        None,
    )
    assert res_get_err["statusCode"] == 500
    assert "Cache-Control" not in res_get_err["headers"]


def test_options_preflight_returns_204_without_hardcoded_cors_headers() -> None:
    """OPTIONS preflight returns 204 with empty body and delegates CORS headers to API Gateway."""
    for path in ("/v1/optimize", "/v1/simulate", "/health"):
        resp = dispatch_request("OPTIONS", path, b"", f"req-opt-{path}")
        assert resp.status_code == 204
        assert resp.body == ""
        assert resp.headers == {}

        proxy_res = lambda_handler(
            _apigw_v2_event("OPTIONS", path, request_id=f"req-proxy-opt-{path}"),
            None,
        )
        assert proxy_res["statusCode"] == 204
        assert proxy_res["body"] == ""
        assert proxy_res["headers"] == {}

    for method in ("GET", "POST"):
        unknown = dispatch_request(method, "/unknown", b"", f"req-unk-{method}")
        assert unknown.status_code == 404
        assert json.loads(unknown.body)["error"]["code"] == "NOT_FOUND"


def test_handler_lazy_import_boundary_in_fresh_subprocess() -> None:
    """Importing backend.handler and serving GET /health does not load scipy/numpy/networkx."""
    repo_root = str(Path(__file__).resolve().parents[2])
    probe = (
        "import json, sys; "
        "import backend.handler as h; "
        "res = h.lambda_handler({'version':'2.0','rawPath':'/health',"
        "'requestContext':{'requestId':'req-lazy','http':{'method':'GET','path':'/health'}}}, None); "
        "assert res['statusCode'] == 200; "
        "body = json.loads(res['body']); "
        "assert body['data']['status'] == 'ok'; "
        "assert body['data']['solver_version'].startswith('scipy-highs-'); "
        "loaded = [m for m in ('scipy', 'numpy', 'networkx', 'tools.engine.graph', 'tools.engine.optimizer', 'tools.engine.baselines', 'tools.engine.evaluator') if m in sys.modules]; "
        "assert loaded == [], f'Unexpected eager imports: {loaded}'"
    )
    proc = subprocess.run(
        [sys.executable, "-c", probe],
        cwd=repo_root,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"stdout={proc.stdout!r} stderr={proc.stderr!r}"
