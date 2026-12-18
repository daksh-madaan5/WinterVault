"""S3 weather-cache adapter satisfying tools.data.weather.WeatherCache (WP07).

Lazy-imports `boto3` only when an actual S3 call is needed without an injected
client. Degrades gracefully when unconfigured or when S3 operations fail.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from pydantic import ValidationError as PydanticValidationError

from backend.config import WEATHER_CACHE_KEY, get_weather_cache_bucket, log_event
from contracts.python.models import WeatherResource


def _reject_non_finite_json(token: str) -> Any:
    raise ValueError(f"Non-finite JSON constant not allowed: {token!r}")


class S3WeatherCache:
    """WeatherCache adapter backed by Amazon S3 (`weather/latest.json`).

    Conforms to `tools.data.weather.WeatherCache`:
      - `load_latest() -> WeatherResource | None`
      - `save_latest(snapshot: WeatherResource) -> None`
    """

    def __init__(
        self,
        bucket: str | None = None,
        key: str = WEATHER_CACHE_KEY,
        *,
        client: Any | None = None,
    ) -> None:
        resolved_bucket = get_weather_cache_bucket() if bucket is None else bucket.strip() or None
        self._bucket: str | None = resolved_bucket
        self._key: str = key
        self._client: Any | None = client

    @property
    def bucket(self) -> str | None:
        """Configured S3 bucket name, or None when caching is disabled."""
        return self._bucket

    @property
    def key(self) -> str:
        """Configured S3 object key (default: `weather/latest.json`)."""
        return self._key

    def _get_client(self) -> Any | None:
        if self._client is not None:
            return self._client
        try:
            import boto3
        except ImportError:
            log_event(
                "weather_cache_client_unavailable",
                level=logging.WARNING,
                status="unavailable",
                error_type="ImportError",
            )
            return None
        try:
            self._client = boto3.client("s3")
        except Exception as exc:
            log_event(
                "weather_cache_client_init_failed",
                level=logging.WARNING,
                status="error",
                error_type=type(exc).__name__,
            )
            return None
        return self._client

    def load_latest(self) -> WeatherResource | None:
        """Load and validate the cached WeatherResource from S3, or return None."""
        if not self._bucket:
            return None

        client = self._get_client()
        if client is None:
            return None

        try:
            response = client.get_object(Bucket=self._bucket, Key=self._key)
            body = response["Body"]
            try:
                raw_bytes = body.read() if hasattr(body, "read") else body
            finally:
                close_fn = getattr(body, "close", None)
                if callable(close_fn):
                    try:
                        close_fn()
                    except Exception:
                        pass
            if isinstance(raw_bytes, bytes):
                raw_text = raw_bytes.decode("utf-8")
            elif isinstance(raw_bytes, str):
                raw_text = raw_bytes
            else:
                return None
            payload = json.loads(raw_text, parse_constant=_reject_non_finite_json)
            return WeatherResource.model_validate(payload)
        except (
            UnicodeDecodeError,
            json.JSONDecodeError,
            PydanticValidationError,
            ValueError,
            TypeError,
            KeyError,
        ) as exc:
            log_event(
                "weather_cache_read_invalid",
                level=logging.WARNING,
                status="invalid",
                error_type=type(exc).__name__,
            )
            return None
        except Exception as exc:
            log_event(
                "weather_cache_read_failed",
                level=logging.WARNING,
                status="error",
                error_type=type(exc).__name__,
            )
            return None

    def save_latest(self, snapshot: WeatherResource) -> None:
        """Persist a validated WeatherResource snapshot as JSON to S3."""
        if not self._bucket:
            return

        try:
            validated = (
                snapshot
                if isinstance(snapshot, WeatherResource)
                else WeatherResource.model_validate(snapshot)
            )
            payload_bytes = json.dumps(
                validated.model_dump(mode="json"),
                allow_nan=False,
                separators=(",", ":"),
            ).encode("utf-8")
        except (PydanticValidationError, ValueError, TypeError) as exc:
            log_event(
                "weather_cache_serialize_failed",
                level=logging.WARNING,
                status="error",
                error_type=type(exc).__name__,
            )
            return

        client = self._get_client()
        if client is None:
            return

        try:
            client.put_object(
                Bucket=self._bucket,
                Key=self._key,
                Body=payload_bytes,
                ContentType="application/json",
            )
        except Exception as exc:
            log_event(
                "weather_cache_write_failed",
                level=logging.WARNING,
                status="error",
                error_type=type(exc).__name__,
            )
