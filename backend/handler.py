"""AWS Lambda HTTP API v2 adapter for WinterVault (WP07).

Pre-imports scientific dependencies and warm-loads static seed data during
Lambda INIT (per architecture/AWS_INFRASTRUCTURE.md), then adapts API Gateway
HTTP API v2 events to `backend.router.dispatch_request`. Zero `boto3` imports.
"""

from __future__ import annotations

import base64
import json
import logging
import re
from typing import Any
from uuid import uuid4

# Lambda INIT pre-imports so cold-start cost is paid once before invocation.
import networkx  # noqa: F401  # type: ignore[import-untyped]
import numpy  # noqa: F401
import pydantic  # noqa: F401
import scipy.optimize  # noqa: F401  # type: ignore[import-untyped]

from backend.config import MAX_REQUEST_BYTES, log_event
from backend.router import HttpResponse, dispatch_request
from contracts.python.models import ApiError, ApiErrorEnvelope, ErrorCode, ErrorDetail
from tools.data.seed import SeedLoadError, load_scenario_templates, load_seed_network


_JSON_CONTENT_TYPE = "application/json; charset=utf-8"
_CACHE_NO_STORE = "no-store"
_NO_STORE_POST_PATHS = frozenset({"/v1/optimize", "/v1/simulate"})
_VALID_BASE64_STR_RE = re.compile(
    r"^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})?$"
)
_VALID_BASE64_BYTES_RE = re.compile(
    rb"^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})?$"
)


def _warm_init() -> None:
    """Warm-load static Zanskar seed and templates once at Lambda INIT."""
    try:
        load_seed_network()
        load_scenario_templates()
    except SeedLoadError as exc:
        log_event(
            "lambda_init_seed_warning",
            level=logging.WARNING,
            status="error",
            error_type=type(exc).__name__,
        )
    except Exception as exc:
        log_event(
            "lambda_init_warning",
            level=logging.WARNING,
            status="error",
            error_type=type(exc).__name__,
        )


_warm_init()


def _extract_request_id(event: dict[str, Any], context: Any) -> str:
    request_context = event.get("requestContext")
    if isinstance(request_context, dict):
        raw_id = request_context.get("requestId")
        if isinstance(raw_id, str) and raw_id.strip():
            return raw_id.strip()

    aws_req_id = getattr(context, "aws_request_id", None)
    if isinstance(aws_req_id, str) and aws_req_id.strip():
        return aws_req_id.strip()

    return f"req_{uuid4().hex[:24]}"


def _error_cache_control(method: str, path: str) -> str | None:
    normalized_method = method.strip().upper()
    normalized_path = path.split("?", 1)[0]
    if normalized_method == "POST" and normalized_path in _NO_STORE_POST_PATHS:
        return _CACHE_NO_STORE
    return None


def _proxy_error_response(
    status_code: int,
    code: ErrorCode,
    message: str,
    request_id: str,
    *,
    details: list[ErrorDetail] | None = None,
    cache_control: str | None = None,
) -> dict[str, Any]:
    envelope = ApiErrorEnvelope(
        error=ApiError(
            code=code,
            message=message,
            details=list(details or []),
        ),
        request_id=request_id,
    )
    headers = {"Content-Type": _JSON_CONTENT_TYPE}
    if cache_control is not None:
        headers["Cache-Control"] = cache_control
    return {
        "statusCode": status_code,
        "headers": headers,
        "body": json.dumps(envelope.model_dump(mode="json"), allow_nan=False, separators=(",", ":")),
        "isBase64Encoded": False,
    }


def _decode_base64_body(
    raw_body: str | bytes,
    request_id: str,
    cache_control: str | None,
) -> tuple[bytes | None, dict[str, Any] | None]:
    encoded_len = len(raw_body)
    if encoded_len % 4 != 0:
        log_event(
            "lambda_invalid_base64",
            request_id=request_id,
            level=logging.WARNING,
            status="malformed_base64",
        )
        return None, _proxy_error_response(
            400,
            "MALFORMED_JSON",
            "Invalid base64-encoded request body",
            request_id,
            details=[ErrorDetail(path="/", reason="Invalid base64 body")],
            cache_control=cache_control,
        )

    if isinstance(raw_body, str):
        if not raw_body.isascii():
            log_event(
                "lambda_invalid_base64",
                request_id=request_id,
                level=logging.WARNING,
                status="malformed_base64",
            )
            return None, _proxy_error_response(
                400,
                "MALFORMED_JSON",
                "Invalid base64-encoded request body",
                request_id,
                details=[ErrorDetail(path="/", reason="Invalid base64 body")],
                cache_control=cache_control,
            )
        padding = 2 if raw_body.endswith("==") else (1 if raw_body.endswith("=") else 0)
        is_valid_shape = bool(_VALID_BASE64_STR_RE.fullmatch(raw_body))
    else:
        padding = 2 if raw_body.endswith(b"==") else (1 if raw_body.endswith(b"=") else 0)
        is_valid_shape = bool(_VALID_BASE64_BYTES_RE.fullmatch(raw_body))

    decoded_len = (encoded_len // 4) * 3 - padding
    if not is_valid_shape:
        log_event(
            "lambda_invalid_base64",
            request_id=request_id,
            level=logging.WARNING,
            status="malformed_base64",
        )
        return None, _proxy_error_response(
            400,
            "MALFORMED_JSON",
            "Invalid base64-encoded request body",
            request_id,
            details=[ErrorDetail(path="/", reason="Invalid base64 body")],
            cache_control=cache_control,
        )

    if decoded_len > MAX_REQUEST_BYTES:
        log_event(
            "lambda_oversized_base64",
            request_id=request_id,
            level=logging.WARNING,
            status="payload_too_large",
        )
        return None, _proxy_error_response(
            413,
            "PAYLOAD_TOO_LARGE",
            f"Request body exceeds maximum allowed size of {MAX_REQUEST_BYTES} bytes",
            request_id,
            details=[
                ErrorDetail(
                    path="/",
                    reason=f"Decoded payload size {decoded_len} > {MAX_REQUEST_BYTES} bytes",
                )
            ],
            cache_control=cache_control,
        )

    try:
        raw_bytes = raw_body.encode("ascii") if isinstance(raw_body, str) else raw_body
        return base64.b64decode(raw_bytes, validate=True), None
    except ValueError:
        log_event(
            "lambda_invalid_base64",
            request_id=request_id,
            level=logging.WARNING,
            status="malformed_base64",
        )
        return None, _proxy_error_response(
            400,
            "MALFORMED_JSON",
            "Invalid base64-encoded request body",
            request_id,
            details=[ErrorDetail(path="/", reason="Invalid base64 body")],
            cache_control=cache_control,
        )


def _to_proxy_response(response: HttpResponse) -> dict[str, Any]:
    return {
        "statusCode": response.status_code,
        "headers": dict(response.headers),
        "body": response.body,
        "isBase64Encoded": False,
    }


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """Adapt an API Gateway HTTP API v2 event to `dispatch_request`."""
    if not isinstance(event, dict):
        fallback_id = _extract_request_id({}, context)
        log_event(
            "lambda_malformed_event",
            request_id=fallback_id,
            level=logging.WARNING,
            status="malformed_event",
        )
        return _proxy_error_response(
            400,
            "MALFORMED_JSON",
            "Malformed API Gateway event",
            fallback_id,
            details=[ErrorDetail(path="/", reason="Event payload must be a JSON object")],
        )

    request_id = _extract_request_id(event, context)
    request_context = event.get("requestContext")
    http_ctx = request_context.get("http") if isinstance(request_context, dict) else None

    raw_method = (
        http_ctx.get("method")
        if isinstance(http_ctx, dict) and isinstance(http_ctx.get("method"), str)
        else event.get("httpMethod")
    )
    method = raw_method if isinstance(raw_method, str) else ""

    raw_path = (
        event.get("rawPath")
        if isinstance(event.get("rawPath"), str)
        else (
            http_ctx.get("path")
            if isinstance(http_ctx, dict) and isinstance(http_ctx.get("path"), str)
            else event.get("path")
        )
    )
    path = raw_path if isinstance(raw_path, str) and raw_path else "/"

    raw_body = event.get("body")
    is_base64 = bool(event.get("isBase64Encoded", False))
    error_cache_control = _error_cache_control(method, path)

    if raw_body is None or raw_body == "":
        body_bytes = b""
    elif isinstance(raw_body, (bytes, str)):
        if is_base64:
            decoded, b64_err = _decode_base64_body(raw_body, request_id, error_cache_control)
            if b64_err is not None:
                return b64_err
            assert decoded is not None
            body_bytes = decoded
        else:
            body_bytes = raw_body.encode("utf-8") if isinstance(raw_body, str) else raw_body
    else:
        log_event(
            "lambda_invalid_body_type",
            request_id=request_id,
            level=logging.WARNING,
            status="malformed_body",
        )
        return _proxy_error_response(
            400,
            "MALFORMED_JSON",
            "Request body must be a string or empty",
            request_id,
            details=[ErrorDetail(path="/", reason="Unsupported body type")],
            cache_control=error_cache_control,
        )

    try:
        response = dispatch_request(
            method=method,
            path=path,
            body_bytes=body_bytes,
            request_id=request_id,
        )
    except Exception as exc:
        log_event(
            "lambda_unhandled_error",
            request_id=request_id,
            level=logging.ERROR,
            status="error",
            error_type=type(exc).__name__,
        )
        return _proxy_error_response(
            500,
            "INTERNAL_ERROR",
            "Internal server error",
            request_id,
            cache_control=error_cache_control,
        )

    return _to_proxy_response(response)
