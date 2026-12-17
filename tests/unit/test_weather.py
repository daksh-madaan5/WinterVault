"""Unit tests for Open-Meteo weather adapter, validation, and cache fallback (WP02)."""

from __future__ import annotations

import json
import re
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Any

import pytest

from contracts.python.models import ID_PATTERN, WeatherResource
from tools.data.weather import (
    CONTEXTUAL_ADVISORY_NOTE,
    MAX_WEATHER_BUDGET_S,
    GeoPoint,
    WeatherCache,
    WeatherFetchError,
    WeatherValidationError,
    default_zanskar_geopoints,
    fetch_open_meteo_weather,
    get_weather_snapshot,
)


PADUM_POINT = GeoPoint(
    location_id="WH_PADUM",
    name="Padum Central Depot",
    latitude=33.4691405,
    longitude=76.8781759,
)

KARSHA_POINT = GeoPoint(
    location_id="COM_KARSHA",
    name="Karsha",
    latitude=33.5314433,
    longitude=76.9050168,
)


def _open_meteo_payload(
    *,
    times: list[str] | None = None,
    temps: list[float | None] | None = None,
    snows: list[float | None] | None = None,
    utc_offset_seconds: Any = 0,
    timezone_name: str = "GMT",
    temp_unit: str = "°C",
    snow_unit: str = "cm",
) -> dict[str, Any]:
    return {
        "latitude": 33.4691,
        "longitude": 76.8782,
        "utc_offset_seconds": utc_offset_seconds,
        "timezone": timezone_name,
        "timezone_abbreviation": timezone_name,
        "hourly_units": {
            "time": "iso8601",
            "temperature_2m": temp_unit,
            "snowfall": snow_unit,
        },
        "hourly": {
            "time": times if times is not None else ["2026-12-17T00:00", "2026-12-17T01:00"],
            "temperature_2m": temps if temps is not None else [-15.1, -16.2],
            "snowfall": snows if snows is not None else [0.1, 0.0],
        },
    }


class InMemoryWeatherCache:
    """Simple test double conforming to WeatherCache protocol."""

    def __init__(self, initial: Any = None, *, fail_read: bool = False, fail_write: bool = False) -> None:
        self.stored = initial
        self.fail_read = fail_read
        self.fail_write = fail_write
        self.save_calls = 0

    def load_latest(self) -> Any:
        if self.fail_read:
            raise OSError("Simulated S3 read outage")
        return self.stored

    def save_latest(self, snapshot: WeatherResource) -> None:
        self.save_calls += 1
        if self.fail_write:
            raise OSError("Simulated S3 write permission/outage failure")
        self.stored = snapshot.model_dump()


def test_weather_cache_protocol_and_geopoint_validation() -> None:
    cache = InMemoryWeatherCache()
    assert isinstance(cache, WeatherCache)

    points = default_zanskar_geopoints()
    assert len(points) == 6
    assert points[0].location_id == "WH_PADUM"

    with pytest.raises(ValueError):
        GeoPoint("bad id with spaces", "Bad", 33.5, 76.9)
    with pytest.raises(ValueError):
        GeoPoint("WH_PADUM", "Padum", 95.0, 76.9)
    with pytest.raises(ValueError):
        GeoPoint("WH_PADUM", "Padum", 33.5, float("nan"))


def test_fetch_open_meteo_http_200_and_timestamp_normalization() -> None:
    payload_padum = _open_meteo_payload(
        times=["2026-12-17T00:00", "2026-12-17T01:00:00", "2026-12-17T02:00:00+00:00"],
        temps=[-15.1, -16.2, -17.0],
        snows=[0.2, 0.0, 0.5],
    )
    payload_karsha = _open_meteo_payload(
        times=["2026-12-17T00:00", "2026-12-17T01:00:00", "2026-12-17T02:00:00+00:00"],
        temps=[-18.4, -19.1, -19.8],
        snows=[0.3, 0.1, 0.0],
    )
    now = datetime(2026, 12, 17, 14, 5, 30, tzinfo=timezone.utc)
    calls = 0

    def fake_get(url: str, timeout_s: float) -> tuple[int, str]:
        nonlocal calls
        calls += 1
        assert "hourly=temperature_2m%2Csnowfall" in url
        assert "timezone=UTC" in url
        assert "33.469141%2C33.531443" in url
        assert timeout_s == 4.5
        return 200, json.dumps([payload_padum, payload_karsha])

    res = fetch_open_meteo_weather(
        [PADUM_POINT, KARSHA_POINT],
        timeout_s=4.5,
        max_retries=2,
        http_get=fake_get,
        sleep_fn=lambda _: None,
        now_utc=now,
    )

    assert calls == 1
    assert res.status == "fresh"
    assert res.provider == "open-meteo"
    assert res.id is not None
    assert ":" not in res.id
    assert re.match(ID_PATTERN, res.id)
    assert res.retrieved_at == "2026-12-17T14:05:30Z"
    assert res.valid_from == "2026-12-17T00:00:00Z"
    assert res.valid_to == "2026-12-17T02:00:00Z"
    assert len(res.locations) == 2
    assert res.locations[0].location_id == "WH_PADUM"
    assert res.locations[1].location_id == "COM_KARSHA"
    assert [pt.timestamp_utc for pt in res.locations[0].hourly] == [
        "2026-12-17T00:00:00Z",
        "2026-12-17T01:00:00Z",
        "2026-12-17T02:00:00Z",
    ]
    assert "does not predict road closures" in res.advisory_note
    assert res.advisory_note == CONTEXTUAL_ADVISORY_NOTE


def test_fetch_open_meteo_preserves_nulls_without_zero_coercion() -> None:
    payload = _open_meteo_payload(
        times=["2026-12-17T00:00", "2026-12-17T01:00"],
        temps=[None, -14.0],
        snows=[0.3, None],
    )

    res = fetch_open_meteo_weather(
        [PADUM_POINT],
        http_get=lambda _u, _t: (200, json.dumps(payload)),
        sleep_fn=lambda _: None,
    )
    hourly = res.locations[0].hourly
    assert hourly[0].temperature_c is None
    assert hourly[0].snowfall_cm == 0.3
    assert hourly[1].temperature_c == -14.0
    assert hourly[1].snowfall_cm is None


@pytest.mark.parametrize(
    ("mutated", "match"),
    [
        (_open_meteo_payload(temp_unit="°F"), "temperature_2m"),
        (_open_meteo_payload(snow_unit="mm"), "snowfall"),
        (_open_meteo_payload(utc_offset_seconds=19800, timezone_name="Asia/Kolkata"), "utc_offset_seconds"),
        (_open_meteo_payload(times=["2026-12-17T00:00"], temps=[-10.0, -11.0], snows=[0.0]), "mismatch"),
        (_open_meteo_payload(times=["2026-12-17T00:00+05:30"], temps=[-10.0], snows=[0.0]), "non-UTC"),
        (_open_meteo_payload(times=[], temps=[], snows=[]), "empty"),
        (_open_meteo_payload(temps=[True, -10.0]), "finite number or null"),
    ],
)
def test_fetch_open_meteo_rejects_invalid_units_alignment_offset_and_types(
    mutated: dict[str, Any],
    match: str,
) -> None:
    calls = 0

    def fake_get(_url: str, _timeout: float) -> tuple[int, str]:
        nonlocal calls
        calls += 1
        return 200, json.dumps(mutated)

    with pytest.raises(WeatherValidationError, match=match):
        fetch_open_meteo_weather(
            [PADUM_POINT],
            max_retries=2,
            http_get=fake_get,
            sleep_fn=lambda _: None,
        )
    # Malformed payloads must NOT be retried
    assert calls == 1


def test_fetch_open_meteo_rejects_nonfinite_json_without_retry() -> None:
    calls = 0

    def fake_get(_url: str, _timeout: float) -> tuple[int, str]:
        nonlocal calls
        calls += 1
        raw = json.dumps(_open_meteo_payload()).replace("-15.1", "NaN")
        return 200, raw

    with pytest.raises(WeatherValidationError, match="Non-finite"):
        fetch_open_meteo_weather(
            [PADUM_POINT],
            max_retries=2,
            http_get=fake_get,
            sleep_fn=lambda _: None,
        )
    assert calls == 1


def test_fetch_open_meteo_retries_bounded_on_timeout_and_5xx() -> None:
    attempts = 0
    payload = _open_meteo_payload()

    def flaky_timeout_then_ok(_url: str, _timeout: float) -> tuple[int, str]:
        nonlocal attempts
        attempts += 1
        if attempts <= 2:
            raise TimeoutError("Simulated socket read timeout")
        return 200, json.dumps(payload)

    res = fetch_open_meteo_weather(
        [PADUM_POINT],
        timeout_s=1.0,
        max_retries=2,
        http_get=flaky_timeout_then_ok,
        sleep_fn=lambda _: None,
    )
    assert attempts == 3
    assert res.status == "fresh"

    # Exhausting 2 retries (3 total attempts) raises WeatherFetchError
    always_503_attempts = 0

    def always_503(_url: str, _timeout: float) -> tuple[int, str]:
        nonlocal always_503_attempts
        always_503_attempts += 1
        return 503, "Service Unavailable"

    with pytest.raises(WeatherFetchError, match="HTTP 503"):
        fetch_open_meteo_weather(
            [PADUM_POINT],
            max_retries=2,
            http_get=always_503,
            sleep_fn=lambda _: None,
        )
    assert always_503_attempts == 3


def test_fetch_open_meteo_does_not_retry_permanent_4xx(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    def fake_urlopen(_req: urllib.request.Request, timeout: float = 5.0) -> Any:
        nonlocal calls
        calls += 1
        raise urllib.error.HTTPError(
            url="https://api.open-meteo.com/v1/forecast",
            code=400,
            msg="Bad Request",
            hdrs=None,  # type: ignore[arg-type]
            fp=BytesIO(b'{"error": true}'),
        )

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    with pytest.raises(WeatherFetchError, match="permanent HTTP 400"):
        fetch_open_meteo_weather([PADUM_POINT], max_retries=2, sleep_fn=lambda _: None)
    assert calls == 1


def test_get_weather_snapshot_fresh_and_stale_cache_fallback() -> None:
    base_time = datetime(2026, 12, 17, 12, 0, 0, tzinfo=timezone.utc)
    fresh_snapshot = fetch_open_meteo_weather(
        [PADUM_POINT],
        http_get=lambda _u, _t: (200, json.dumps(_open_meteo_payload())),
        sleep_fn=lambda _: None,
        now_utc=base_time,
    )
    cache = InMemoryWeatherCache(initial=fresh_snapshot.model_dump())

    # Within 6h threshold (2h later): returns fresh from cache even if live fetcher would fail
    two_hours_later = base_time + timedelta(hours=2)
    res_fresh = get_weather_snapshot(
        cache,
        locations=[PADUM_POINT],
        now_utc=two_hours_later,
        fetcher=lambda *_args, **_kw: (_ for _ in ()).throw(WeatherFetchError("down")),
    )
    assert res_fresh.status == "fresh"
    assert res_fresh.id == fresh_snapshot.id
    assert len(res_fresh.locations) == 1

    # Also test force_refresh=True when < 6h old and Open-Meteo fails -> falls back to fresh cache
    res_forced_fallback = get_weather_snapshot(
        cache,
        locations=[PADUM_POINT],
        force_refresh=True,
        now_utc=two_hours_later,
        fetcher=lambda *_args, **_kw: (_ for _ in ()).throw(WeatherFetchError("down")),
    )
    assert res_forced_fallback.status == "fresh"

    # Past 6h threshold (7h later) when refresh fails -> falls back to stale cache
    seven_hours_later = base_time + timedelta(hours=7)
    res_stale = get_weather_snapshot(
        cache,
        locations=[PADUM_POINT],
        now_utc=seven_hours_later,
        fetcher=lambda *_args, **_kw: (_ for _ in ()).throw(WeatherFetchError("down")),
    )
    assert res_stale.status == "stale"
    assert res_stale.id == fresh_snapshot.id
    assert len(res_stale.locations) == 1
    assert "does not predict road closures" in res_stale.advisory_note


def test_get_weather_snapshot_missing_or_corrupt_cache_and_unavailable_fallback() -> None:
    # Corrupt cache + failing Open-Meteo -> unavailable
    corrupt_cache = InMemoryWeatherCache(initial="{corrupt json")
    res_unavail = get_weather_snapshot(
        corrupt_cache,
        locations=[PADUM_POINT],
        fetcher=lambda *_args, **_kw: (_ for _ in ()).throw(WeatherFetchError("network down")),
    )
    assert res_unavail.status == "unavailable"
    assert res_unavail.id is None
    assert res_unavail.locations == []
    assert "does not predict road closures" in res_unavail.advisory_note

    # Cache read error + working Open-Meteo -> refreshes cleanly and writes to cache
    read_fail_cache = InMemoryWeatherCache(fail_read=True)
    now = datetime(2026, 12, 17, 15, 0, 0, tzinfo=timezone.utc)
    expected = fetch_open_meteo_weather(
        [PADUM_POINT],
        http_get=lambda _u, _t: (200, json.dumps(_open_meteo_payload())),
        sleep_fn=lambda _: None,
        now_utc=now,
    )
    res_ok = get_weather_snapshot(
        read_fail_cache,
        locations=[PADUM_POINT],
        now_utc=now,
        fetcher=lambda *_args, **_kw: expected,
    )
    assert res_ok.status == "fresh"
    assert read_fail_cache.save_calls == 1
    assert read_fail_cache.stored is not None


def test_get_weather_snapshot_handles_cache_write_failures_gracefully() -> None:
    write_fail_cache = InMemoryWeatherCache(initial=None, fail_write=True)
    now = datetime(2026, 12, 17, 16, 0, 0, tzinfo=timezone.utc)
    expected = fetch_open_meteo_weather(
        [PADUM_POINT],
        http_get=lambda _u, _t: (200, json.dumps(_open_meteo_payload())),
        sleep_fn=lambda _: None,
        now_utc=now,
    )

    res = get_weather_snapshot(
        write_fail_cache,
        locations=[PADUM_POINT],
        now_utc=now,
        fetcher=lambda *_args, **_kw: expected,
    )
    assert res.status == "fresh"
    assert res.id == expected.id
    assert write_fail_cache.save_calls == 1


def test_batch_response_length_mismatch_rejected_without_retry() -> None:
    calls = 0

    def fake_get(_url: str, _timeout: float) -> tuple[int, str]:
        nonlocal calls
        calls += 1
        return 200, json.dumps([_open_meteo_payload()])

    with pytest.raises(WeatherValidationError, match="Expected Open-Meteo batch response list"):
        fetch_open_meteo_weather(
            [PADUM_POINT, KARSHA_POINT],
            max_retries=2,
            http_get=fake_get,
            sleep_fn=lambda _: None,
        )
    assert calls == 1


def test_shared_monotonic_deadline_bounds_multi_location_and_clamps_budget() -> None:
    points = default_zanskar_geopoints()
    assert len(points) == 6

    now = 1000.0
    observed_timeouts: list[float] = []
    observed_sleeps: list[float] = []

    def clock() -> float:
        return now

    def fake_sleep(seconds: float) -> None:
        nonlocal now
        observed_sleeps.append(seconds)
        now += seconds

    def fake_get(_url: str, timeout_s: float) -> tuple[int, str]:
        nonlocal now
        observed_timeouts.append(timeout_s)
        # First location: 1 transient timeout (4.0s) then succeeds (1.0s) -> 5.25s used
        if len(observed_timeouts) == 1:
            now += 4.0
            raise TimeoutError("loc1 timeout")
        if len(observed_timeouts) == 2:
            now += 1.0
            return 200, json.dumps(_open_meteo_payload())
        # Second location: timeout uses full remaining budget and stops before loc3..loc6
        now += timeout_s
        raise TimeoutError("loc2 timeout")

    with pytest.raises(WeatherFetchError, match="shared deadline"):
        fetch_open_meteo_weather(
            points,
            timeout_s=5.0,
            max_retries=2,
            budget_s=25.0,  # Must clamp to MAX_WEATHER_BUDGET_S (10.0s)
            batch=False,
            http_get=fake_get,
            sleep_fn=fake_sleep,
            clock_fn=clock,
        )

    assert MAX_WEATHER_BUDGET_S == 10.0
    # Elapsed monotonic time must not exceed 10.0s across all 6 locations & retries
    assert now - 1000.0 <= 10.0
    # loc1 attempt 1 (5.0), sleep 0.25, loc1 attempt 2 (5.0), loc2 attempt 1 (clamped to 4.75)
    assert observed_timeouts == [5.0, 5.0, 4.75]
    assert observed_sleeps == [0.25]


def test_deadline_exhaustion_skips_backoff_sleep_and_remaining_retries() -> None:
    now = 500.0
    sleep_calls = 0
    attempt_timeouts: list[float] = []

    def clock() -> float:
        return now

    def fake_sleep(_seconds: float) -> None:
        nonlocal sleep_calls
        sleep_calls += 1

    def slow_timeout(_url: str, timeout_s: float) -> tuple[int, str]:
        nonlocal now
        attempt_timeouts.append(timeout_s)
        # Consume 9.90s of the 10.0s budget -> only 0.10s remains (< 0.25s backoff)
        now += 9.90
        raise TimeoutError("slow connect")

    with pytest.raises(WeatherFetchError, match="shared deadline exceeded before retry"):
        fetch_open_meteo_weather(
            [PADUM_POINT, KARSHA_POINT],
            timeout_s=10.0,
            max_retries=2,
            http_get=slow_timeout,
            sleep_fn=fake_sleep,
            clock_fn=clock,
        )

    assert attempt_timeouts == [10.0]
    assert sleep_calls == 0


def test_underlying_transport_enforces_deadline_during_chunked_read(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = 100.0
    recorded_socket_timeouts: list[float] = []
    urlopen_timeouts: list[float] = []

    class FakeSocket:
        def settimeout(self, value: float) -> None:
            recorded_socket_timeouts.append(value)

    class FakeRaw:
        _sock = FakeSocket()

    class FakeFP:
        raw = FakeRaw()

    class SlowChunkResponse:
        status = 200
        fp = FakeFP()

        def __init__(self) -> None:
            self._calls = 0

        def read(self, _size: int = -1) -> bytes:
            nonlocal now
            self._calls += 1
            if self._calls == 1:
                now += 6.0
                return b'{"latitude":33.46,'
            # Next read happens after clock advances past 10s deadline
            now += 5.0
            return b'"longitude":76.87}'

        def __enter__(self) -> SlowChunkResponse:
            return self

        def __exit__(self, *_args: Any) -> None:
            return None

    def fake_urlopen(_req: urllib.request.Request, timeout: float = 5.0) -> SlowChunkResponse:
        urlopen_timeouts.append(timeout)
        return SlowChunkResponse()

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)

    with pytest.raises(WeatherFetchError, match="shared deadline"):
        fetch_open_meteo_weather(
            [PADUM_POINT],
            timeout_s=5.0,
            max_retries=2,
            clock_fn=lambda: now,
            sleep_fn=lambda _: None,
        )

    assert urlopen_timeouts == [5.0]
    assert recorded_socket_timeouts == [10.0, 4.0]


def test_get_weather_snapshot_falls_back_to_stale_cache_when_deadline_expires(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    base_time = datetime(2026, 12, 17, 12, 0, 0, tzinfo=timezone.utc)
    cached_snapshot = fetch_open_meteo_weather(
        [PADUM_POINT, KARSHA_POINT],
        http_get=lambda _u, _t: (200, json.dumps([_open_meteo_payload(), _open_meteo_payload()])),
        sleep_fn=lambda _: None,
        now_utc=base_time,
    )
    cache = InMemoryWeatherCache(initial=cached_snapshot.model_dump())

    # Simulate real urlopen timing out past the 10s deadline (never reaching 25s Lambda timeout)
    def slow_urlopen(_req: urllib.request.Request, timeout: float = 5.0) -> Any:
        assert timeout <= MAX_WEATHER_BUDGET_S
        raise TimeoutError("Open-Meteo timed out")

    monkeypatch.setattr(urllib.request, "urlopen", slow_urlopen)

    seven_hours_later = base_time + timedelta(hours=7)
    res_stale = get_weather_snapshot(
        cache,
        locations=[PADUM_POINT, KARSHA_POINT],
        timeout_s=5.0,
        max_retries=2,
        now_utc=seven_hours_later,
    )
    assert res_stale.status == "stale"
    assert res_stale.id == cached_snapshot.id
    assert len(res_stale.locations) == 2

    res_unavail = get_weather_snapshot(
        None,
        locations=[PADUM_POINT, KARSHA_POINT],
        timeout_s=5.0,
        max_retries=2,
        now_utc=seven_hours_later,
    )
    assert res_unavail.status == "unavailable"
    assert res_unavail.id is None
    assert res_unavail.locations == []
