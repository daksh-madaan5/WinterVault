"""Resilient Open-Meteo weather adapter and cache interface (WP02).

Frozen module interface per architecture/DATA_PIPELINE.md:
  - GeoPoint
  - WeatherCache
  - fetch_open_meteo_weather(locations: list[GeoPoint], timeout_s: float = 5.0, max_retries: int = 2) -> WeatherResource
  - get_weather_snapshot(cache_adapter: WeatherCache | None = None) -> WeatherResource

Weather forecasts are strictly contextual evidence only and NEVER predict road closures
or calculate isolation_days_by_community.
"""

from __future__ import annotations

import http.client
import json
import math
import re
import socket
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Protocol, runtime_checkable

import rfc3339_validator
from pydantic import ValidationError as PydanticValidationError

from contracts.python.models import (
    ID_PATTERN,
    WeatherHourlyPoint,
    WeatherLocation,
    WeatherResource,
)
from tools.data.seed import load_seed_network
from tools.engine.validation import STRICT_UTC_DATETIME_RE


OPEN_METEO_ENDPOINT = "https://api.open-meteo.com/v1/forecast"
FRESHNESS_THRESHOLD = timedelta(hours=6)
MAX_ALLOWED_RETRIES = 2
SOURCE_REFERENCE = (
    "Open-Meteo Forecast API (https://api.open-meteo.com/v1/forecast); "
    "Weather data by Open-Meteo.com (CC-BY 4.0)"
)
CONTEXTUAL_ADVISORY_NOTE = (
    "Contextual forecast information only; does not predict road closures "
    "or calculate isolation days."
)

_ID_RE = re.compile(ID_PATTERN)
_OPEN_METEO_MINUTE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
_OPEN_METEO_SECOND_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$")


class WeatherError(Exception):
    """Base error for weather fetch and payload validation failures."""


class WeatherFetchError(WeatherError):
    """Raised when Open-Meteo requests fail after bounded retries or permanent HTTP errors."""


class WeatherValidationError(WeatherError):
    """Raised when an Open-Meteo payload violates units, UTC offset, alignment, or value rules."""


@dataclass(frozen=True, slots=True)
class GeoPoint:
    """Validated geographic point for Open-Meteo forecast queries."""

    location_id: str
    name: str
    latitude: float
    longitude: float

    def __post_init__(self) -> None:
        if not isinstance(self.location_id, str) or not _ID_RE.match(self.location_id):
            raise ValueError(
                f"GeoPoint.location_id must match {ID_PATTERN!r}, got {self.location_id!r}"
            )
        if not isinstance(self.name, str) or not (1 <= len(self.name) <= 120):
            raise ValueError("GeoPoint.name must be a non-empty string of at most 120 characters")
        lat = float(self.latitude)
        lon = float(self.longitude)
        if not math.isfinite(lat) or not (-90.0 <= lat <= 90.0):
            raise ValueError(f"GeoPoint.latitude must be finite in [-90, 90], got {self.latitude!r}")
        if not math.isfinite(lon) or not (-180.0 <= lon <= 180.0):
            raise ValueError(
                f"GeoPoint.longitude must be finite in [-180, 180], got {self.longitude!r}"
            )
        object.__setattr__(self, "latitude", lat)
        object.__setattr__(self, "longitude", lon)


@runtime_checkable
class WeatherCache(Protocol):
    """Cache adapter protocol for persisting and loading the latest valid WeatherResource.

    Intended for concrete implementation in WP07 (`backend/` S3 cache over `weather/latest.json`)
    without coupling WP02 to `boto3` or AWS credentials.
    """

    def load_latest(self) -> WeatherResource | dict[str, Any] | str | bytes | None:
        """Load the most recent cached snapshot (WeatherResource, JSON dict/str/bytes, or None)."""
        ...

    def save_latest(self, snapshot: WeatherResource) -> None:
        """Persist a validated fresh WeatherResource snapshot to durable cache."""
        ...


def default_zanskar_geopoints() -> list[GeoPoint]:
    """Return verified Zanskar warehouse and community coordinates from the packaged seed."""
    network = load_seed_network()
    points: list[GeoPoint] = [
        GeoPoint(
            location_id=network.warehouse.id,
            name=network.warehouse.name,
            latitude=network.warehouse.latitude,
            longitude=network.warehouse.longitude,
        )
    ]
    for community in network.communities:
        points.append(
            GeoPoint(
                location_id=community.id,
                name=community.name,
                latitude=community.latitude,
                longitude=community.longitude,
            )
        )
    return points


def _reject_non_finite_json(token: str) -> Any:
    raise WeatherValidationError(f"Non-finite JSON constant in weather payload: {token!r}")


def _parse_utc_datetime(value: str) -> datetime:
    if not rfc3339_validator.validate_rfc3339(value) or not STRICT_UTC_DATETIME_RE.match(value):
        raise WeatherValidationError(
            f"Timestamp must be strict ISO 8601 UTC ending in 'Z' or '+00:00': {value!r}"
        )
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    return datetime.fromisoformat(normalized).astimezone(timezone.utc)


def _normalize_open_meteo_timestamp(raw_ts: Any) -> str:
    if not isinstance(raw_ts, str):
        raise WeatherValidationError(f"Hourly timestamp must be a string, got {type(raw_ts).__name__}")
    if _OPEN_METEO_MINUTE_RE.match(raw_ts):
        candidate = f"{raw_ts}:00Z"
    elif _OPEN_METEO_SECOND_RE.match(raw_ts):
        candidate = f"{raw_ts}Z"
    elif raw_ts.endswith("+00:00"):
        candidate = raw_ts[:-6] + "Z"
    elif raw_ts.endswith("Z"):
        candidate = raw_ts
    else:
        raise WeatherValidationError(
            f"Unsupported or non-UTC Open-Meteo timestamp format: {raw_ts!r}"
        )

    if not rfc3339_validator.validate_rfc3339(candidate) or not STRICT_UTC_DATETIME_RE.match(
        candidate
    ):
        raise WeatherValidationError(f"Invalid normalized UTC timestamp: {candidate!r}")
    return candidate


def _validate_optional_measurement(value: Any, field_name: str, index: int) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise WeatherValidationError(
            f"hourly.{field_name}[{index}] must be a finite number or null, got {type(value).__name__}"
        )
    numeric = float(value)
    if not math.isfinite(numeric):
        raise WeatherValidationError(
            f"hourly.{field_name}[{index}] must be finite, got {value!r}"
        )
    return numeric


def _default_http_get(url: str, timeout_s: float) -> tuple[int, str]:
    request = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "WinterVault-WeatherAdapter/0.1",
        },
        method="GET",
    )
    with urllib.request.urlopen(request, timeout=timeout_s) as response:
        status_code = getattr(response, "status", None)
        if status_code is None:
            status_code = response.getcode()
        raw_bytes = response.read()
    if isinstance(raw_bytes, bytes):
        body = raw_bytes.decode("utf-8")
    else:
        body = str(raw_bytes)
    return int(status_code), body


def _is_transient_http_status(status_code: int) -> bool:
    return status_code == 429 or 500 <= status_code <= 599


def _build_open_meteo_url(point: GeoPoint) -> str:
    params = urllib.parse.urlencode(
        {
            "latitude": f"{point.latitude:.6f}",
            "longitude": f"{point.longitude:.6f}",
            "hourly": "temperature_2m,snowfall",
            "timezone": "UTC",
            "forecast_days": "3",
        }
    )
    return f"{OPEN_METEO_ENDPOINT}?{params}"


def _parse_open_meteo_location_payload(point: GeoPoint, payload: Any) -> WeatherLocation:
    if not isinstance(payload, dict):
        raise WeatherValidationError("Open-Meteo response JSON must be an object")

    utc_offset = payload.get("utc_offset_seconds")
    if isinstance(utc_offset, bool) or utc_offset != 0:
        raise WeatherValidationError(
            f"Expected utc_offset_seconds == 0 for UTC response, got {utc_offset!r}"
        )

    tz_value = payload.get("timezone")
    if tz_value is not None and str(tz_value).upper() not in {"GMT", "UTC"}:
        raise WeatherValidationError(
            f"Expected UTC/GMT timezone from Open-Meteo, got {tz_value!r}"
        )

    units = payload.get("hourly_units")
    if not isinstance(units, dict):
        raise WeatherValidationError("Open-Meteo response missing 'hourly_units' object")
    if units.get("temperature_2m") != "°C":
        raise WeatherValidationError(
            f"Expected hourly_units.temperature_2m == '°C', got {units.get('temperature_2m')!r}"
        )
    if units.get("snowfall") != "cm":
        raise WeatherValidationError(
            f"Expected hourly_units.snowfall == 'cm', got {units.get('snowfall')!r}"
        )
    if "time" in units and units.get("time") != "iso8601":
        raise WeatherValidationError(
            f"Expected hourly_units.time == 'iso8601', got {units.get('time')!r}"
        )

    hourly = payload.get("hourly")
    if not isinstance(hourly, dict):
        raise WeatherValidationError("Open-Meteo response missing 'hourly' object")

    times = hourly.get("time")
    temps = hourly.get("temperature_2m")
    snows = hourly.get("snowfall")
    if not isinstance(times, list) or not isinstance(temps, list) or not isinstance(snows, list):
        raise WeatherValidationError(
            "Open-Meteo 'hourly' arrays (time, temperature_2m, snowfall) must all be lists"
        )
    if len(times) == 0:
        raise WeatherValidationError("Open-Meteo 'hourly.time' must not be empty")
    if not (len(times) == len(temps) == len(snows)):
        raise WeatherValidationError(
            f"Open-Meteo hourly array length mismatch: time={len(times)}, "
            f"temperature_2m={len(temps)}, snowfall={len(snows)}"
        )

    points: list[WeatherHourlyPoint] = []
    for idx, (raw_t, raw_temp, raw_snow) in enumerate(zip(times, temps, snows)):
        norm_t = _normalize_open_meteo_timestamp(raw_t)
        temp_c = _validate_optional_measurement(raw_temp, "temperature_2m", idx)
        snow_cm = _validate_optional_measurement(raw_snow, "snowfall", idx)
        points.append(
            WeatherHourlyPoint(
                timestamp_utc=norm_t,
                temperature_c=temp_c,
                snowfall_cm=snow_cm,
            )
        )

    return WeatherLocation(
        location_id=point.location_id,
        name=point.name,
        latitude=point.latitude,
        longitude=point.longitude,
        hourly=points,
    )


def _fetch_single_point(
    point: GeoPoint,
    timeout_s: float,
    effective_retries: int,
    http_get: Callable[[str, float], tuple[int, str]],
    sleep_fn: Callable[[float], None],
) -> WeatherLocation:
    url = _build_open_meteo_url(point)
    last_exc: Exception | None = None

    for attempt in range(effective_retries + 1):
        try:
            status_code, body_text = http_get(url, timeout_s)
        except urllib.error.HTTPError as exc:
            if _is_transient_http_status(exc.code):
                last_exc = exc
                if attempt < effective_retries:
                    sleep_fn(0.25 * (2**attempt))
                    continue
                raise WeatherFetchError(
                    f"Open-Meteo transient HTTP {exc.code} for {point.location_id} after "
                    f"{attempt + 1} attempt(s)"
                ) from exc
            raise WeatherFetchError(
                f"Open-Meteo permanent HTTP {exc.code} for {point.location_id}"
            ) from exc
        except (
            TimeoutError,
            socket.timeout,
            urllib.error.URLError,
            http.client.HTTPException,
            OSError,
        ) as exc:
            last_exc = exc
            if attempt < effective_retries:
                sleep_fn(0.25 * (2**attempt))
                continue
            raise WeatherFetchError(
                f"Open-Meteo network/timeout failure for {point.location_id} after "
                f"{attempt + 1} attempt(s): {exc}"
            ) from exc

        if status_code != 200:
            if _is_transient_http_status(status_code):
                last_exc = WeatherFetchError(f"HTTP {status_code}")
                if attempt < effective_retries:
                    sleep_fn(0.25 * (2**attempt))
                    continue
                raise WeatherFetchError(
                    f"Open-Meteo transient HTTP {status_code} for {point.location_id} after "
                    f"{attempt + 1} attempt(s)"
                )
            raise WeatherFetchError(
                f"Open-Meteo permanent HTTP {status_code} for {point.location_id}"
            )

        try:
            decoded = json.loads(body_text, parse_constant=_reject_non_finite_json)
        except WeatherValidationError:
            raise
        except json.JSONDecodeError as exc:
            raise WeatherValidationError(
                f"Malformed JSON from Open-Meteo for {point.location_id}: {exc}"
            ) from exc

        return _parse_open_meteo_location_payload(point, decoded)

    raise WeatherFetchError(f"Failed to fetch weather for {point.location_id}: {last_exc}")


def fetch_open_meteo_weather(
    locations: list[GeoPoint],
    timeout_s: float = 5.0,
    max_retries: int = 2,
    *,
    http_get: Callable[[str, float], tuple[int, str]] | None = None,
    sleep_fn: Callable[[float], None] = time.sleep,
    now_utc: datetime | None = None,
) -> WeatherResource:
    """Fetch and strictly validate contextual Open-Meteo weather forecasts for GeoPoints."""
    if not isinstance(locations, list) or len(locations) == 0:
        raise WeatherValidationError("locations must be a non-empty list of GeoPoint")
    if not all(isinstance(loc, GeoPoint) for loc in locations):
        raise WeatherValidationError("All items in locations must be GeoPoint instances")
    seen_ids: set[str] = set()
    for loc in locations:
        if loc.location_id in seen_ids:
            raise WeatherValidationError(f"Duplicate GeoPoint.location_id: {loc.location_id!r}")
        seen_ids.add(loc.location_id)

    timeout_val = float(timeout_s)
    if not math.isfinite(timeout_val) or timeout_val <= 0.0:
        raise ValueError(f"timeout_s must be finite and > 0, got {timeout_s!r}")
    if isinstance(max_retries, bool) or not isinstance(max_retries, int) or max_retries < 0:
        raise ValueError(f"max_retries must be a non-negative integer, got {max_retries!r}")

    effective_retries = min(max_retries, MAX_ALLOWED_RETRIES)
    transport = http_get if http_get is not None else _default_http_get

    weather_locations = [
        _fetch_single_point(
            point=point,
            timeout_s=timeout_val,
            effective_retries=effective_retries,
            http_get=transport,
            sleep_fn=sleep_fn,
        )
        for point in locations
    ]

    retrieved_dt = (
        now_utc.astimezone(timezone.utc) if now_utc is not None else datetime.now(timezone.utc)
    )
    retrieved_iso = retrieved_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    snapshot_id = f"openmeteo-{retrieved_dt.strftime('%Y%m%dT%H%M%SZ')}"

    all_timestamps = [
        pt.timestamp_utc for loc in weather_locations for pt in loc.hourly
    ]
    valid_from = min(all_timestamps)
    valid_to = max(all_timestamps)

    return WeatherResource(
        id=snapshot_id,
        provider="open-meteo",
        retrieved_at=retrieved_iso,
        valid_from=valid_from,
        valid_to=valid_to,
        status="fresh",
        locations=weather_locations,
        source_reference=SOURCE_REFERENCE,
        advisory_note=CONTEXTUAL_ADVISORY_NOTE,
    )


def _unavailable_weather_resource() -> WeatherResource:
    return WeatherResource(
        id=None,
        provider="open-meteo",
        retrieved_at=None,
        valid_from=None,
        valid_to=None,
        status="unavailable",
        locations=[],
        source_reference=SOURCE_REFERENCE,
        advisory_note=CONTEXTUAL_ADVISORY_NOTE,
    )


def _coerce_cached_snapshot(raw: Any) -> WeatherResource | None:
    if raw is None:
        return None
    try:
        if isinstance(raw, bytes):
            payload = json.loads(raw.decode("utf-8"), parse_constant=_reject_non_finite_json)
        elif isinstance(raw, str):
            payload = json.loads(raw, parse_constant=_reject_non_finite_json)
        elif isinstance(raw, WeatherResource):
            payload = raw.model_dump()
        elif isinstance(raw, dict):
            payload = raw
        else:
            return None

        snapshot = WeatherResource.model_validate(payload)
        if snapshot.status == "unavailable":
            return None
        if snapshot.id is None or snapshot.retrieved_at is None or len(snapshot.locations) == 0:
            return None
        _parse_utc_datetime(snapshot.retrieved_at)
        if snapshot.valid_from is not None:
            _parse_utc_datetime(snapshot.valid_from)
        if snapshot.valid_to is not None:
            _parse_utc_datetime(snapshot.valid_to)
        return snapshot
    except (
        OSError,
        UnicodeDecodeError,
        json.JSONDecodeError,
        PydanticValidationError,
        WeatherError,
        ValueError,
        TypeError,
    ):
        return None


def _classify_cached_status(snapshot: WeatherResource, now_dt: datetime) -> str:
    assert snapshot.retrieved_at is not None
    retrieved_dt = _parse_utc_datetime(snapshot.retrieved_at)
    age = now_dt - retrieved_dt
    if timedelta(minutes=-5) <= age <= FRESHNESS_THRESHOLD:
        return "fresh"
    return "stale"


def get_weather_snapshot(
    cache_adapter: WeatherCache | None = None,
    *,
    locations: list[GeoPoint] | None = None,
    timeout_s: float = 5.0,
    max_retries: int = 2,
    force_refresh: bool = False,
    now_utc: datetime | None = None,
    fetcher: Callable[..., WeatherResource] | None = None,
) -> WeatherResource:
    """Return fresh Open-Meteo weather or gracefully fall back to cache / unavailable."""
    current_dt = (
        now_utc.astimezone(timezone.utc) if now_utc is not None else datetime.now(timezone.utc)
    )

    cached: WeatherResource | None = None
    if cache_adapter is not None:
        try:
            raw_cached = cache_adapter.load_latest()
            cached = _coerce_cached_snapshot(raw_cached)
        except Exception:
            cached = None

    if cached is not None and not force_refresh:
        if _classify_cached_status(cached, current_dt) == "fresh":
            return cached.model_copy(
                update={
                    "status": "fresh",
                    "advisory_note": CONTEXTUAL_ADVISORY_NOTE,
                }
            )

    try:
        target_locations = (
            locations if locations is not None else default_zanskar_geopoints()
        )
        if fetcher is not None:
            fresh = fetcher(target_locations, timeout_s=timeout_s, max_retries=max_retries)
        else:
            fresh = fetch_open_meteo_weather(
                target_locations,
                timeout_s=timeout_s,
                max_retries=max_retries,
                now_utc=current_dt,
            )
    except Exception:
        if cached is not None:
            fallback_status = _classify_cached_status(cached, current_dt)
            return cached.model_copy(
                update={
                    "status": fallback_status,
                    "advisory_note": CONTEXTUAL_ADVISORY_NOTE,
                }
            )
        return _unavailable_weather_resource()

    if cache_adapter is not None:
        try:
            cache_adapter.save_latest(fresh)
        except Exception:
            # Cache write failure must never fail weather retrieval.
            pass

    return fresh
