"""Framework-agnostic HTTP router and request orchestration for WinterVault (WP07).

Implements architecture/API_CONTRACT.md against the deterministic modules in
`tools/engine/` and `tools/data/` without duplicating solver, metric, or
validation math.
"""

from __future__ import annotations

import importlib
import json
import logging
from dataclasses import dataclass
from time import monotonic
from typing import TYPE_CHECKING, Any
from uuid import uuid4

from pydantic import ValidationError as PydanticValidationError

from backend.config import (
    MAX_REQUEST_BYTES,
    SCHEMA_VERSION,
    SOLVER_BUDGET_SECONDS,
    SOLVER_VERSION,
    log_event,
)
from backend.s3_cache import S3WeatherCache
from contracts.python.models import (
    ApiError,
    ApiErrorEnvelope,
    ApiSuccessEnvelope,
    ErrorCode,
    ErrorDetail,
    HealthResponse,
    OptimizationRequest,
    OptimizationResult,
    Plan,
    SimulateRequest,
)
from tools.data.seed import SeedLoadError, load_scenario_templates, load_seed_network
from tools.data.weather import get_weather_snapshot

if TYPE_CHECKING:
    from tools.engine.baselines import (
        OperatorInfeasibleError,
        SolverTimeoutError,
        generate_baseline_raws,
        validate_and_solve_operator_raw,
    )
    from tools.engine.evaluator import PlanVerificationError, materialize_and_verify_plan
    from tools.engine.graph import GraphError, build_dispatch_graph, build_physical_flow_system
    from tools.engine.optimizer import solve_optimal_plan
    from tools.engine.validation import (
        ValidationError as ContractValidationError,
        validate_operator_allocations,
        validate_request,
    )

_ENGINE_EXPORTS: dict[str, tuple[str, str]] = {
    "OperatorInfeasibleError": ("tools.engine.baselines", "OperatorInfeasibleError"),
    "SolverTimeoutError": ("tools.engine.baselines", "SolverTimeoutError"),
    "generate_baseline_raws": ("tools.engine.baselines", "generate_baseline_raws"),
    "validate_and_solve_operator_raw": ("tools.engine.baselines", "validate_and_solve_operator_raw"),
    "PlanVerificationError": ("tools.engine.evaluator", "PlanVerificationError"),
    "materialize_and_verify_plan": ("tools.engine.evaluator", "materialize_and_verify_plan"),
    "GraphError": ("tools.engine.graph", "GraphError"),
    "build_dispatch_graph": ("tools.engine.graph", "build_dispatch_graph"),
    "build_physical_flow_system": ("tools.engine.graph", "build_physical_flow_system"),
    "solve_optimal_plan": ("tools.engine.optimizer", "solve_optimal_plan"),
    "ContractValidationError": ("tools.engine.validation", "ValidationError"),
    "validate_operator_allocations": ("tools.engine.validation", "validate_operator_allocations"),
    "validate_request": ("tools.engine.validation", "validate_request"),
}


def __getattr__(name: str) -> Any:
    """Lazily load heavyweight engine symbols on first access."""
    target = _ENGINE_EXPORTS.get(name)
    if target is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    module_name, attr_name = target
    value = getattr(importlib.import_module(module_name), attr_name)
    globals()[name] = value
    return value


def _ensure_engine_loaded() -> None:
    """Populate module globals for engine symbols not already loaded or monkeypatched."""
    g = globals()
    for name in _ENGINE_EXPORTS:
        if name not in g:
            __getattr__(name)


_JSON_CONTENT_TYPE = "application/json; charset=utf-8"
_CACHE_NO_STORE = "no-store"
_CACHE_NETWORK = "public, max-age=300"


@dataclass(frozen=True, slots=True)
class HttpResponse:
    """Framework-agnostic HTTP response returned by `dispatch_request`."""

    status_code: int
    headers: dict[str, str]
    body: str


def _reject_non_finite_json(token: str) -> Any:
    raise ValueError(f"Non-finite JSON numeric constant is not allowed: {token!r}")


def _json_headers(cache_control: str | None = None) -> dict[str, str]:
    headers = {"Content-Type": _JSON_CONTENT_TYPE}
    if cache_control is not None:
        headers["Cache-Control"] = cache_control
    return headers


def _success_response(
    payload: Any,
    request_id: str,
    *,
    status_code: int = 200,
    cache_control: str | None = None,
) -> HttpResponse:
    envelope = ApiSuccessEnvelope[Any](data=payload, request_id=request_id)
    body = json.dumps(
        envelope.model_dump(mode="json"),
        allow_nan=False,
        separators=(",", ":"),
    )
    return HttpResponse(
        status_code=status_code,
        headers=_json_headers(cache_control),
        body=body,
    )


def _error_response(
    status_code: int,
    code: ErrorCode,
    message: str,
    request_id: str,
    *,
    details: list[ErrorDetail] | None = None,
    cache_control: str | None = None,
) -> HttpResponse:
    envelope = ApiErrorEnvelope(
        error=ApiError(
            code=code,
            message=message,
            details=list(details or []),
        ),
        request_id=request_id,
    )
    body = json.dumps(
        envelope.model_dump(mode="json"),
        allow_nan=False,
        separators=(",", ":"),
    )
    return HttpResponse(
        status_code=status_code,
        headers=_json_headers(cache_control),
        body=body,
    )


def _parse_json_body(
    body_bytes: bytes,
    request_id: str,
    *,
    cache_control: str | None = None,
) -> tuple[Any, HttpResponse | None]:
    if len(body_bytes) > MAX_REQUEST_BYTES:
        return None, _error_response(
            413,
            "PAYLOAD_TOO_LARGE",
            f"Request body exceeds maximum allowed size of {MAX_REQUEST_BYTES} bytes",
            request_id,
            details=[ErrorDetail(path="/", reason=f"Payload size {len(body_bytes)} > {MAX_REQUEST_BYTES} bytes")],
            cache_control=cache_control,
        )

    try:
        raw_text = body_bytes.decode("utf-8")
    except UnicodeDecodeError:
        return None, _error_response(
            400,
            "MALFORMED_JSON",
            "Request body must be valid UTF-8 JSON",
            request_id,
            details=[ErrorDetail(path="/", reason="Invalid UTF-8 byte sequence")],
            cache_control=cache_control,
        )

    if not raw_text.strip():
        return None, _error_response(
            400,
            "MALFORMED_JSON",
            "Request body must not be empty",
            request_id,
            details=[ErrorDetail(path="/", reason="Empty JSON body")],
            cache_control=cache_control,
        )

    try:
        parsed = json.loads(raw_text, parse_constant=_reject_non_finite_json)
    except (json.JSONDecodeError, ValueError):
        return None, _error_response(
            400,
            "MALFORMED_JSON",
            "Malformed JSON payload or non-finite numeric constant",
            request_id,
            details=[ErrorDetail(path="/", reason="Invalid JSON or disallowed NaN/Infinity constant")],
            cache_control=cache_control,
        )

    return parsed, None


def _elapsed_ms(start_time: float) -> float:
    return max(0.0, (monotonic() - start_time) * 1000.0)


def _build_optimize_result(
    *,
    run_id: str,
    input_sha256: str,
    status: str,
    plan: Plan | None,
    baselines: list[Plan],
    max_feasible_alpha: float | None,
    warnings: list[str],
    start_time: float,
) -> OptimizationResult:
    return OptimizationResult(
        schema_version=SCHEMA_VERSION,
        run_id=run_id,
        input_sha256=input_sha256,
        solver_version=SOLVER_VERSION,
        status=status,  # type: ignore[arg-type]
        plan=plan,
        baselines=baselines,
        maximum_feasible_minimum_coverage=max_feasible_alpha,
        warnings=warnings,
        runtime_ms=_elapsed_ms(start_time),
    )


def _handle_health(request_id: str) -> HttpResponse:
    payload = HealthResponse(
        status="ok",
        schema_version=SCHEMA_VERSION,
        solver_version=SOLVER_VERSION,
    )
    return _success_response(payload, request_id)


def _handle_network(request_id: str) -> HttpResponse:
    try:
        network = load_seed_network()
    except (SeedLoadError, Exception) as exc:
        log_event(
            "network_seed_failed",
            request_id=request_id,
            status="error",
            level=logging.ERROR,
            error_type=type(exc).__name__,
        )
        return _error_response(
            500,
            "INTERNAL_ERROR",
            "Failed to load network seed",
            request_id,
        )
    return _success_response(network, request_id, cache_control=_CACHE_NETWORK)


def _handle_weather(request_id: str) -> HttpResponse:
    try:
        snapshot = get_weather_snapshot(cache_adapter=S3WeatherCache())
    except Exception as exc:
        log_event(
            "weather_snapshot_failed",
            request_id=request_id,
            status="error",
            level=logging.ERROR,
            error_type=type(exc).__name__,
        )
        return _error_response(
            500,
            "INTERNAL_ERROR",
            "Failed to retrieve weather snapshot",
            request_id,
        )
    log_event(
        "weather_retrieved",
        request_id=request_id,
        status=snapshot.status,
    )
    return _success_response(snapshot, request_id)


def _handle_scenario_templates(request_id: str) -> HttpResponse:
    try:
        scenarios = load_scenario_templates()
    except (SeedLoadError, Exception) as exc:
        log_event(
            "scenario_templates_failed",
            request_id=request_id,
            status="error",
            level=logging.ERROR,
            error_type=type(exc).__name__,
        )
        return _error_response(
            500,
            "INTERNAL_ERROR",
            "Failed to load scenario templates",
            request_id,
        )
    return _success_response(scenarios, request_id)


def _handle_optimize(body_bytes: bytes, request_id: str) -> HttpResponse:
    _ensure_engine_loaded()
    start_time = monotonic()
    deadline = start_time + SOLVER_BUDGET_SECONDS
    run_id = f"run_{uuid4().hex[:24]}"

    parsed, parse_err = _parse_json_body(body_bytes, request_id, cache_control=_CACHE_NO_STORE)
    if parse_err is not None:
        log_event(
            "optimize_rejected",
            request_id=request_id,
            run_id=run_id,
            status="malformed_or_oversized",
            runtime_ms=_elapsed_ms(start_time),
            http_status=parse_err.status_code,
        )
        return parse_err

    try:
        validation_res = validate_request(parsed)
    except ContractValidationError as exc:
        log_event(
            "optimize_invalid_input",
            request_id=request_id,
            run_id=run_id,
            status="invalid_input",
            runtime_ms=_elapsed_ms(start_time),
        )
        return _error_response(
            422,
            "INVALID_INPUT",
            exc.message,
            request_id,
            details=exc.details,
            cache_control=_CACHE_NO_STORE,
        )

    req: OptimizationRequest = validation_res.data
    input_sha256 = validation_res.input_sha256
    warnings: list[str] = list(validation_res.warnings)

    try:
        net = build_dispatch_graph(req)
        system = build_physical_flow_system(net)

        # Operator baseline feasibility takes 422 precedence before solve_optimal_plan().
        pre_solved_operator_raw = None
        if req.baseline_allocations is not None:
            try:
                pre_solved_operator_raw = validate_and_solve_operator_raw(
                    net=net,
                    system=system,
                    allocations=req.baseline_allocations,
                    deadline=deadline,
                )
            except OperatorInfeasibleError as exc:
                log_event(
                    "optimize_operator_infeasible",
                    request_id=request_id,
                    run_id=run_id,
                    input_sha256=input_sha256,
                    status="invalid_input",
                    runtime_ms=_elapsed_ms(start_time),
                )
                return _error_response(
                    422,
                    "INVALID_INPUT",
                    "Operator baseline_allocations are physically infeasible",
                    request_id,
                    details=[
                        ErrorDetail(path="/baseline_allocations", reason=detail)
                        for detail in exc.details
                    ],
                    cache_control=_CACHE_NO_STORE,
                )
            except SolverTimeoutError:
                warnings.append("Shared solver deadline expired during operator baseline check")
                result = _build_optimize_result(
                    run_id=run_id,
                    input_sha256=input_sha256,
                    status="timeout",
                    plan=None,
                    baselines=[],
                    max_feasible_alpha=None,
                    warnings=warnings,
                    start_time=start_time,
                )
                log_event(
                    "optimize_completed",
                    request_id=request_id,
                    run_id=run_id,
                    input_sha256=input_sha256,
                    status=result.status,
                    runtime_ms=result.runtime_ms,
                )
                return _success_response(result, request_id, cache_control=_CACHE_NO_STORE)

        outcome = solve_optimal_plan(net, system, deadline)
        warnings.extend(outcome.warnings)

        if outcome.status == "timeout":
            result = _build_optimize_result(
                run_id=run_id,
                input_sha256=input_sha256,
                status="timeout",
                plan=None,
                baselines=[],
                max_feasible_alpha=None,
                warnings=warnings,
                start_time=start_time,
            )
            log_event(
                "optimize_completed",
                request_id=request_id,
                run_id=run_id,
                input_sha256=input_sha256,
                status=result.status,
                runtime_ms=result.runtime_ms,
            )
            return _success_response(result, request_id, cache_control=_CACHE_NO_STORE)

        if outcome.status == "infeasible":
            result = _build_optimize_result(
                run_id=run_id,
                input_sha256=input_sha256,
                status="infeasible",
                plan=None,
                baselines=[],
                max_feasible_alpha=outcome.max_feasible_alpha,
                warnings=warnings,
                start_time=start_time,
            )
            log_event(
                "optimize_completed",
                request_id=request_id,
                run_id=run_id,
                input_sha256=input_sha256,
                status=result.status,
                runtime_ms=result.runtime_ms,
            )
            return _success_response(result, request_id, cache_control=_CACHE_NO_STORE)

        if outcome.status != "optimal" or outcome.raw_solution is None:
            result = _build_optimize_result(
                run_id=run_id,
                input_sha256=input_sha256,
                status="error",
                plan=None,
                baselines=[],
                max_feasible_alpha=None,
                warnings=warnings,
                start_time=start_time,
            )
            log_event(
                "optimize_completed",
                request_id=request_id,
                run_id=run_id,
                input_sha256=input_sha256,
                status=result.status,
                runtime_ms=result.runtime_ms,
            )
            return _success_response(result, request_id, cache_control=_CACHE_NO_STORE)

        try:
            optimal_plan = materialize_and_verify_plan(
                req=req,
                raw=outcome.raw_solution,
                reachable_ids=net.reachable_community_ids,
                check_alpha=True,
            )
            baseline_raws = generate_baseline_raws(
                net=net,
                system=system,
                operator_allocations=req.baseline_allocations,
                deadline=deadline,
                pre_solved_operator_raw=pre_solved_operator_raw,
            )
            baseline_plans: list[Plan] = []
            for raw_baseline in baseline_raws:
                warnings.extend(raw_baseline.warnings)
                baseline_plans.append(
                    materialize_and_verify_plan(
                        req=req,
                        raw=raw_baseline,
                        reachable_ids=net.reachable_community_ids,
                        check_alpha=False,
                    )
                )
        except SolverTimeoutError:
            warnings.append("Shared solver deadline expired during baseline generation")
            result = _build_optimize_result(
                run_id=run_id,
                input_sha256=input_sha256,
                status="timeout",
                plan=None,
                baselines=[],
                max_feasible_alpha=None,
                warnings=warnings,
                start_time=start_time,
            )
            log_event(
                "optimize_completed",
                request_id=request_id,
                run_id=run_id,
                input_sha256=input_sha256,
                status=result.status,
                runtime_ms=result.runtime_ms,
            )
            return _success_response(result, request_id, cache_control=_CACHE_NO_STORE)
        except PlanVerificationError as exc:
            warnings.extend(exc.violations[:5] if exc.violations else ["Post-serialization plan verification failed"])
            result = _build_optimize_result(
                run_id=run_id,
                input_sha256=input_sha256,
                status="error",
                plan=None,
                baselines=[],
                max_feasible_alpha=None,
                warnings=warnings,
                start_time=start_time,
            )
            log_event(
                "optimize_completed",
                request_id=request_id,
                run_id=run_id,
                input_sha256=input_sha256,
                status=result.status,
                runtime_ms=result.runtime_ms,
            )
            return _success_response(result, request_id, cache_control=_CACHE_NO_STORE)

        result = _build_optimize_result(
            run_id=run_id,
            input_sha256=input_sha256,
            status="optimal",
            plan=optimal_plan,
            baselines=baseline_plans,
            max_feasible_alpha=None,
            warnings=warnings,
            start_time=start_time,
        )
        log_event(
            "optimize_completed",
            request_id=request_id,
            run_id=run_id,
            input_sha256=input_sha256,
            status=result.status,
            runtime_ms=result.runtime_ms,
        )
        return _success_response(result, request_id, cache_control=_CACHE_NO_STORE)

    except (GraphError, Exception) as exc:
        log_event(
            "optimize_internal_error",
            request_id=request_id,
            run_id=run_id,
            input_sha256=input_sha256,
            status="error",
            runtime_ms=_elapsed_ms(start_time),
            level=logging.ERROR,
            error_type=type(exc).__name__,
        )
        return _error_response(
            500,
            "INTERNAL_ERROR",
            "Internal optimization error",
            request_id,
            cache_control=_CACHE_NO_STORE,
        )


def _handle_simulate(body_bytes: bytes, request_id: str) -> HttpResponse:
    _ensure_engine_loaded()
    start_time = monotonic()
    deadline = start_time + SOLVER_BUDGET_SECONDS

    parsed, parse_err = _parse_json_body(body_bytes, request_id, cache_control=_CACHE_NO_STORE)
    if parse_err is not None:
        log_event(
            "simulate_rejected",
            request_id=request_id,
            status="malformed_or_oversized",
            runtime_ms=_elapsed_ms(start_time),
            http_status=parse_err.status_code,
        )
        return parse_err

    if not isinstance(parsed, dict):
        log_event(
            "simulate_invalid_input",
            request_id=request_id,
            status="invalid_input",
            runtime_ms=_elapsed_ms(start_time),
        )
        return _error_response(
            422,
            "INVALID_INPUT",
            "SimulateRequest payload must be a JSON object",
            request_id,
            details=[ErrorDetail(path="/", reason="Expected a JSON object")],
            cache_control=_CACHE_NO_STORE,
        )

    allowed_keys = {"request", "allocations"}
    unknown_keys = sorted(set(parsed.keys()) - allowed_keys)
    missing_keys = sorted(allowed_keys - set(parsed.keys()))
    if unknown_keys or missing_keys:
        details = [
            ErrorDetail(path=f"/{k}", reason="Unknown field is not allowed")
            for k in unknown_keys
        ] + [
            ErrorDetail(path=f"/{k}", reason="Missing required field")
            for k in missing_keys
        ]
        log_event(
            "simulate_invalid_input",
            request_id=request_id,
            status="invalid_input",
            runtime_ms=_elapsed_ms(start_time),
        )
        return _error_response(
            422,
            "INVALID_INPUT",
            "SimulateRequest structure validation failed",
            request_id,
            details=details,
            cache_control=_CACHE_NO_STORE,
        )

    raw_request = parsed["request"]
    if isinstance(raw_request, dict):
        request_payload: Any = dict(raw_request)
        if "baseline_allocations" in request_payload:
            request_payload["baseline_allocations"] = None
    else:
        request_payload = raw_request

    input_sha256: str | None = None
    try:
        validation_res = validate_request(request_payload)
        req: OptimizationRequest = validation_res.data
        input_sha256 = validation_res.input_sha256
        allocations = validate_operator_allocations(req, parsed["allocations"])
        SimulateRequest.model_validate(
            {
                "request": req.model_dump(mode="python"),
                "allocations": [a.model_dump(mode="python") for a in allocations],
            }
        )
    except ContractValidationError as exc:
        log_event(
            "simulate_invalid_input",
            request_id=request_id,
            input_sha256=input_sha256,
            status="invalid_input",
            runtime_ms=_elapsed_ms(start_time),
        )
        return _error_response(
            422,
            "INVALID_INPUT",
            exc.message,
            request_id,
            details=exc.details,
            cache_control=_CACHE_NO_STORE,
        )
    except PydanticValidationError as exc:
        details = [
            ErrorDetail(
                path="/" + "/".join(str(seg) for seg in err.get("loc", ())),
                reason=err.get("msg", "Invalid value"),
            )
            for err in exc.errors()
        ]
        log_event(
            "simulate_invalid_input",
            request_id=request_id,
            input_sha256=input_sha256,
            status="invalid_input",
            runtime_ms=_elapsed_ms(start_time),
        )
        return _error_response(
            422,
            "INVALID_INPUT",
            "SimulateRequest validation failed",
            request_id,
            details=details,
            cache_control=_CACHE_NO_STORE,
        )

    try:
        net = build_dispatch_graph(req)
        system = build_physical_flow_system(net)
        raw_operator = validate_and_solve_operator_raw(
            net=net,
            system=system,
            allocations=allocations,
            deadline=deadline,
        )
        plan = materialize_and_verify_plan(
            req=req,
            raw=raw_operator,
            reachable_ids=net.reachable_community_ids,
            check_alpha=False,
        )
    except OperatorInfeasibleError as exc:
        log_event(
            "simulate_infeasible",
            request_id=request_id,
            input_sha256=input_sha256,
            status="invalid_input",
            runtime_ms=_elapsed_ms(start_time),
        )
        return _error_response(
            422,
            "INVALID_INPUT",
            "Operator allocations are physically infeasible",
            request_id,
            details=[
                ErrorDetail(path="/allocations", reason=detail)
                for detail in exc.details
            ],
            cache_control=_CACHE_NO_STORE,
        )
    except SolverTimeoutError:
        log_event(
            "simulate_timeout",
            request_id=request_id,
            input_sha256=input_sha256,
            status="timeout",
            runtime_ms=_elapsed_ms(start_time),
        )
        return _error_response(
            503,
            "SOLVER_TIMEOUT",
            "Bounded solver deadline exceeded during simulation",
            request_id,
            cache_control=_CACHE_NO_STORE,
        )
    except (PlanVerificationError, GraphError, Exception) as exc:
        log_event(
            "simulate_internal_error",
            request_id=request_id,
            input_sha256=input_sha256,
            status="error",
            runtime_ms=_elapsed_ms(start_time),
            level=logging.ERROR,
            error_type=type(exc).__name__,
        )
        return _error_response(
            500,
            "INTERNAL_ERROR",
            "Internal simulation error",
            request_id,
            cache_control=_CACHE_NO_STORE,
        )

    log_event(
        "simulate_completed",
        request_id=request_id,
        input_sha256=input_sha256,
        status="optimal",
        runtime_ms=_elapsed_ms(start_time),
    )
    return _success_response(plan, request_id, cache_control=_CACHE_NO_STORE)


def _normalize_request_id(request_id: str | None) -> str:
    if isinstance(request_id, str):
        cleaned = request_id.strip()
        if cleaned:
            return cleaned
    return f"req_{uuid4().hex[:24]}"


def dispatch_request(
    method: str,
    path: str,
    body_bytes: bytes,
    request_id: str,
) -> HttpResponse:
    """Dispatch an HTTP request against the WinterVault 0.1 API contract."""
    normalized_method = (method or "").strip().upper()
    normalized_path = (path or "/").split("?", 1)[0]
    normalized_request_id = _normalize_request_id(request_id)

    if normalized_method == "OPTIONS":
        return HttpResponse(status_code=204, headers={}, body="")
    if normalized_method == "GET" and normalized_path == "/health":
        return _handle_health(normalized_request_id)
    if normalized_method == "GET" and normalized_path == "/v1/network":
        return _handle_network(normalized_request_id)
    if normalized_method == "GET" and normalized_path == "/v1/weather":
        return _handle_weather(normalized_request_id)
    if normalized_method == "GET" and normalized_path == "/v1/scenario/templates":
        return _handle_scenario_templates(normalized_request_id)
    if normalized_method == "POST" and normalized_path == "/v1/optimize":
        return _handle_optimize(body_bytes, normalized_request_id)
    if normalized_method == "POST" and normalized_path == "/v1/simulate":
        return _handle_simulate(body_bytes, normalized_request_id)

    return _error_response(
        404,
        "NOT_FOUND",
        f"Route not found: {normalized_method} {normalized_path}",
        normalized_request_id,
    )
