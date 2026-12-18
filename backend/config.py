"""Configuration constants and sanitized structured JSON logging (WP07).

Follows architecture/API_CONTRACT.md and architecture/AWS_INFRASTRUCTURE.md.
Zero AWS SDK (`boto3`) imports and zero secret/credential logging.
"""

from __future__ import annotations

import json
import logging
import math
import os
import re
from importlib.metadata import PackageNotFoundError, version as package_version
from typing import Any, Literal

from contracts.python.models import SCHEMA_VERSION_0_1


def _resolve_solver_version() -> str:
    """Resolve SciPy version metadata without eagerly importing SciPy at startup."""
    try:
        return f"scipy-highs-{package_version('scipy')}"
    except PackageNotFoundError:
        import scipy  # type: ignore[import-untyped]

        return f"scipy-highs-{scipy.__version__}"


MAX_REQUEST_BYTES: int = 131_072
SOLVER_BUDGET_SECONDS: float = 10.0
WEATHER_CACHE_BUCKET_ENV: str = "WEATHER_CACHE_BUCKET"
WEATHER_CACHE_KEY: str = "weather/latest.json"
SCHEMA_VERSION: Literal["0.1"] = SCHEMA_VERSION_0_1
SOLVER_VERSION: str = _resolve_solver_version()

_SENSITIVE_KEY_RE = re.compile(
    r"(?:secret|token|password|passwd|credential|authorization|auth_header|"
    r"api_key|access_key|session_token|account_id|aws_account|"
    r"(?:^|[_-])(?:raw_body|request_body|response_body|body_bytes|body)(?:$|[_-])|"
    r"environ|env_vars|traceback|stack_trace)",
    re.IGNORECASE,
)
_AWS_KEY_RE = re.compile(r"(?:AKIA|ASIA)[0-9A-Z]{16}")
_AWS_ARN_ACCOUNT_RE = re.compile(r"arn:aws[a-z-]*:[^:]*:[^:]*:\d{12}:")
_REDACTED = "[REDACTED]"
_UNREPRESENTABLE = "<unrepresentable>"


def get_weather_cache_bucket() -> str | None:
    """Return the configured S3 weather cache bucket name, or None if unset/empty."""
    raw = os.environ.get(WEATHER_CACHE_BUCKET_ENV, "")
    cleaned = raw.strip()
    return cleaned if cleaned else None


WEATHER_CACHE_BUCKET: str | None = get_weather_cache_bucket()


def get_backend_logger(name: str = "wintervault.backend") -> logging.Logger:
    """Return a configured stream logger emitting raw single-line JSON strings."""
    logger = logging.getLogger(name)
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(message)s"))
        logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False
    return logger


def _safe_str(value: Any) -> str:
    try:
        return str(value)
    except Exception:
        return _UNREPRESENTABLE


def _sanitize_string(text: str) -> str:
    if _AWS_KEY_RE.search(text) or _AWS_ARN_ACCOUNT_RE.search(text):
        return _REDACTED
    return text


def _sanitize_value(key: str, value: Any) -> Any:
    if _SENSITIVE_KEY_RE.search(key):
        return _REDACTED
    if isinstance(value, dict):
        sanitized_dict: dict[str, Any] = {}
        for raw_k, v in value.items():
            k_str = _safe_str(raw_k)
            sanitized_dict[k_str] = _sanitize_value(k_str, v)
        return sanitized_dict
    if isinstance(value, (list, tuple)):
        return [_sanitize_value(key, item) for item in value]
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, str):
        return _sanitize_string(value)
    if isinstance(value, (int, bool)) or value is None:
        return value
    return _sanitize_string(_safe_str(value))


def log_event(
    event: str,
    *,
    request_id: str | None = None,
    run_id: str | None = None,
    input_sha256: str | None = None,
    status: str | None = None,
    runtime_ms: float | None = None,
    level: int = logging.INFO,
    logger: logging.Logger | None = None,
    **fields: Any,
) -> dict[str, Any]:
    """Emit a sanitized single-line JSON log record and return the logged dict.

    Standard contract fields (`request_id`, `run_id`, `input_sha256`, `status`,
    `runtime_ms`) are included when provided. Sensitive keys and AWS
    credential/ARN patterns are redacted before serialization. Logging or
    serialization failures never propagate to callers.
    """
    record: dict[str, Any] = {"event": _sanitize_value("event", _safe_str(event))}
    if request_id is not None:
        record["request_id"] = _sanitize_value("request_id", request_id)
    if run_id is not None:
        record["run_id"] = _sanitize_value("run_id", run_id)
    if input_sha256 is not None:
        record["input_sha256"] = _sanitize_value("input_sha256", input_sha256)
    if status is not None:
        record["status"] = _sanitize_value("status", status)
    if runtime_ms is not None and isinstance(runtime_ms, (int, float)) and math.isfinite(float(runtime_ms)):
        record["runtime_ms"] = round(float(runtime_ms), 3)

    for key, value in fields.items():
        key_str = _safe_str(key)
        record[key_str] = _sanitize_value(key_str, value)

    try:
        serialized = json.dumps(record, allow_nan=False, separators=(",", ":"))
    except Exception as exc:
        record = {
            "event": _safe_str(record.get("event", "log_serialization_failed")),
            "status": "log_serialization_failed",
            "error_type": type(exc).__name__,
        }
        try:
            serialized = json.dumps(record, allow_nan=False, separators=(",", ":"))
        except Exception:
            return record

    try:
        target_logger = logger if logger is not None else get_backend_logger()
        target_logger.log(level, serialized)
    except Exception:
        pass
    return record
