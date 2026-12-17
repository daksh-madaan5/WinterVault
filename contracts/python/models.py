"""Pydantic v2 contract models for WinterVault 0.1.

Canonical structural JSON Schema source: GEMINI.md (urn:wintervault:contract:0.1).
Semantic dictionary and HTTP resource/envelope types:
  - architecture/DATA_CONTRACTS.md
  - architecture/API_CONTRACT.md
"""

from __future__ import annotations

import math
from typing import Annotated, Any, Generic, Literal, TypeVar

import rfc3339_validator
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator

from contracts.python.engine_types import SolverStatus, Strategy


SCHEMA_VERSION_0_1: Literal["0.1"] = "0.1"
ID_PATTERN = r"^[A-Za-z0-9_-]{1,64}$"
SHA256_PATTERN = r"^[a-f0-9]{64}$"

IdStr = Annotated[str, Field(pattern=ID_PATTERN, min_length=1, max_length=64)]
Sha256Hex = Annotated[str, Field(pattern=SHA256_PATTERN, min_length=64, max_length=64)]

SourceKind = Literal["historical", "forecast", "operator", "synthetic", "derived"]
WeatherStatus = Literal["fresh", "stale", "unavailable"]
ErrorCode = Literal[
    "MALFORMED_JSON",
    "UNAUTHORIZED",
    "FORBIDDEN",
    "NOT_FOUND",
    "PAYLOAD_TOO_LARGE",
    "INVALID_INPUT",
    "RATE_LIMITED",
    "INTERNAL_ERROR",
    "SOLVER_TIMEOUT",
    "SERVICE_UNAVAILABLE",
    "GATEWAY_TIMEOUT",
]


def _normalize_integral_json_number(value: Any) -> Any:
    """Coerce finite integral JSON floats (e.g. 30.0) to int while rejecting bool/str/fraction."""
    if isinstance(value, bool):
        return value
    if isinstance(value, float) and math.isfinite(value) and value.is_integer():
        return int(value)
    return value


JsonInt = Annotated[int, BeforeValidator(_normalize_integral_json_number)]


def _validate_rfc3339_datetime_value(value: str | None) -> str | None:
    if value is None:
        return None
    if not rfc3339_validator.validate_rfc3339(value):
        raise ValueError(f"Invalid RFC 3339 date-time string: {value!r}")
    return value


def _validate_unique_id_list(values: list[str], field_name: str) -> list[str]:
    seen: set[str] = set()
    for item in values:
        if item in seen:
            raise ValueError(f"{field_name} contains duplicate identifier: {item!r}")
        seen.add(item)
    return values


class StrictContractModel(BaseModel):
    """Base model enforcing strict types, no unknown fields, and finite numbers."""

    model_config = ConfigDict(
        strict=True,
        extra="forbid",
        allow_inf_nan=False,
    )


class Source(StrictContractModel):
    """Provenance metadata for geography, population, operational, or scenario data."""

    kind: SourceKind
    reference: str = Field(min_length=1, max_length=500)
    as_of: str | None

    @field_validator("as_of")
    @classmethod
    def _check_as_of_rfc3339(cls, v: str | None) -> str | None:
        return _validate_rfc3339_datetime_value(v)


class Community(StrictContractModel):
    """Community demand, local storage, and multi-source provenance."""

    id: IdStr
    name: str = Field(min_length=1, max_length=120)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    population: Annotated[JsonInt, Field(ge=1, le=1_000_000)]
    daily_demand_kg: float = Field(gt=0.0, le=10_000_000.0)
    current_stock_kg: float = Field(ge=0.0, le=1_000_000_000.0)
    storage_capacity_kg: float = Field(ge=0.0, le=1_000_000_000.0)
    geography_source: Source
    population_source: Source
    operational_source: Source


class Road(StrictContractModel):
    """Undirected road segment between two distinct network nodes."""

    id: IdStr
    from_id: IdStr
    to_id: IdStr
    distance_km: float = Field(gt=0.0, le=10_000.0)
    dispatch_capacity_kg: float = Field(ge=0.0, le=1_000_000_000.0)
    dispatch_open: bool
    geography_source: Source
    operational_source: Source


class Scenario(StrictContractModel):
    """Operator-configured winter isolation scenario."""

    id: IdStr
    label: str = Field(min_length=1, max_length=120)
    weight: float = Field(gt=0.0, le=1.0)
    isolation_days_by_community: dict[IdStr, Annotated[JsonInt, Field(ge=0, le=90)]] = Field(
        min_length=1,
        max_length=12,
    )
    post_dispatch_closed_road_ids: list[IdStr] = Field(min_length=0, max_length=80)
    source: Source

    @field_validator("post_dispatch_closed_road_ids")
    @classmethod
    def _check_unique_closed_roads(cls, v: list[str]) -> list[str]:
        return _validate_unique_id_list(v, "post_dispatch_closed_road_ids")


class Allocation(StrictContractModel):
    """Grain delivery quantity allocated to a community (kg)."""

    community_id: IdStr
    quantity_kg: float = Field(ge=0.0, le=1_000_000_000.0)


class Flow(StrictContractModel):
    """Positive net grain flow along a directed transport orientation of a road."""

    road_id: IdStr
    from_id: IdStr
    to_id: IdStr
    quantity_kg: float = Field(ge=0.0, le=1_000_000_000.0)


class CommunityOutcome(StrictContractModel):
    """Per-community outcome within a single scenario."""

    community_id: IdStr
    requirement_kg: float = Field(ge=0.0, le=1_000_000_000.0)
    unmet_kg: float = Field(ge=0.0, le=1_000_000_000.0)
    coverage_ratio: float | None = Field(ge=0.0, le=1.0)


class ScenarioOutcome(StrictContractModel):
    """Scenario-level aggregated shortage and per-community outcomes."""

    scenario_id: IdStr
    total_unmet_kg: float = Field(ge=0.0, le=12_000_000_000.0)
    communities: list[CommunityOutcome] = Field(min_length=1, max_length=12)


class Plan(StrictContractModel):
    """Verified allocation, flow, and scenario evaluation plan."""

    strategy: Strategy
    allocations: list[Allocation] = Field(min_length=1, max_length=12)
    flows: list[Flow] = Field(min_length=0, max_length=160)
    weighted_unmet_kg: float = Field(ge=0.0, le=12_000_000_000.0)
    worst_unmet_kg: float = Field(ge=0.0, le=12_000_000_000.0)
    minimum_coverage_ratio: float | None = Field(ge=0.0, le=1.0)
    outcomes: list[ScenarioOutcome] = Field(min_length=1, max_length=20)


class OptimizationRequest(StrictContractModel):
    """Canonical solver request payload (schema_version == '0.1')."""

    schema_version: Literal["0.1"]
    warehouse_id: IdStr
    warehouse_operational_source: Source
    available_stock_kg: float = Field(ge=0.0, le=1_000_000_000.0)
    dispatch_capacity_kg: float = Field(ge=0.0, le=1_000_000_000.0)
    dispatch_window_days: Annotated[JsonInt, Field(ge=1, le=7)]
    planning_horizon_days: Annotated[JsonInt, Field(ge=1, le=90)]
    minimum_coverage_target: float = Field(ge=0.0, le=1.0)
    communities: list[Community] = Field(min_length=1, max_length=12)
    junction_ids: list[IdStr] = Field(min_length=0, max_length=30)
    roads: list[Road] = Field(min_length=0, max_length=80)
    scenarios: list[Scenario] = Field(min_length=1, max_length=20)
    baseline_allocations: list[Allocation] | None = Field(min_length=1, max_length=12)
    weather_snapshot_id: IdStr | None

    @field_validator("junction_ids")
    @classmethod
    def _check_unique_junctions(cls, v: list[str]) -> list[str]:
        return _validate_unique_id_list(v, "junction_ids")


class OptimizationResult(StrictContractModel):
    """Canonical solver response payload (schema_version == '0.1')."""

    schema_version: Literal["0.1"]
    run_id: IdStr
    input_sha256: Sha256Hex
    solver_version: str = Field(min_length=1)
    status: SolverStatus
    plan: Plan | None
    baselines: list[Plan] = Field(min_length=0, max_length=4)
    maximum_feasible_minimum_coverage: float | None = Field(ge=0.0, le=1.0)
    warnings: list[Annotated[str, Field(max_length=500)]] = Field(
        min_length=0,
        max_length=100,
    )
    runtime_ms: float = Field(ge=0.0, le=1_000_000_000.0)


# --- HTTP Resource & Envelope Shapes (DATA_CONTRACTS.md & API_CONTRACT.md) ---


class NetworkWarehouse(StrictContractModel):
    """Warehouse node metadata in GET /v1/network."""

    id: IdStr
    name: str = Field(min_length=1, max_length=120)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    geography_source: Source


class NetworkJunction(StrictContractModel):
    """Transit junction node metadata in GET /v1/network."""

    id: IdStr
    name: str = Field(min_length=1, max_length=120)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    geography_source: Source


class NetworkDefaults(StrictContractModel):
    """Seeded operational defaults in GET /v1/network."""

    available_stock_kg: float = Field(ge=0.0, le=1_000_000_000.0)
    dispatch_capacity_kg: float = Field(ge=0.0, le=1_000_000_000.0)
    dispatch_window_days: Annotated[JsonInt, Field(ge=1, le=7)]
    planning_horizon_days: Annotated[JsonInt, Field(ge=1, le=90)]
    minimum_coverage_target: float = Field(ge=0.0, le=1.0)
    warehouse_operational_source: Source


class NetworkSeed(StrictContractModel):
    """Response payload for GET /v1/network."""

    warehouse: NetworkWarehouse
    junctions: list[NetworkJunction] = Field(min_length=0, max_length=30)
    communities: list[Community] = Field(min_length=1, max_length=12)
    roads: list[Road] = Field(min_length=0, max_length=80)
    defaults: NetworkDefaults


class WeatherHourlyPoint(StrictContractModel):
    """Single hourly weather observation/forecast point in UTC."""

    timestamp_utc: str
    temperature_c: float | None
    snowfall_cm: float | None

    @field_validator("timestamp_utc")
    @classmethod
    def _check_timestamp_utc(cls, v: str) -> str:
        checked = _validate_rfc3339_datetime_value(v)
        assert checked is not None
        return checked


class WeatherLocation(StrictContractModel):
    """Weather forecast series for a single Zanskar location."""

    location_id: IdStr
    name: str = Field(min_length=1, max_length=120)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    hourly: list[WeatherHourlyPoint]


class WeatherResource(StrictContractModel):
    """Response payload for GET /v1/weather."""

    id: IdStr | None
    provider: Literal["open-meteo"]
    retrieved_at: str | None
    valid_from: str | None
    valid_to: str | None
    status: WeatherStatus
    locations: list[WeatherLocation]
    source_reference: str
    advisory_note: str

    @field_validator("retrieved_at", "valid_from", "valid_to")
    @classmethod
    def _check_weather_datetimes(cls, v: str | None) -> str | None:
        return _validate_rfc3339_datetime_value(v)


class HealthResponse(StrictContractModel):
    """Response payload for GET /health."""

    status: Literal["ok"]
    schema_version: Literal["0.1"]
    solver_version: str = Field(min_length=1)


class SimulateRequest(StrictContractModel):
    """Request body for POST /v1/simulate."""

    request: OptimizationRequest
    allocations: list[Allocation] = Field(min_length=1, max_length=12)


class ErrorDetail(StrictContractModel):
    """Single field/path error entry inside API error envelopes."""

    path: str
    reason: str


class ApiError(StrictContractModel):
    """Structured error object returned inside ApiErrorEnvelope."""

    code: ErrorCode
    message: str
    details: list[ErrorDetail]


PayloadT = TypeVar("PayloadT")


class ApiSuccessEnvelope(StrictContractModel, Generic[PayloadT]):
    """Standard HTTP success wrapper { data, request_id }."""

    data: PayloadT
    request_id: str = Field(min_length=1)


class ApiErrorEnvelope(StrictContractModel):
    """Standard HTTP error wrapper { error, request_id }."""

    error: ApiError
    request_id: str = Field(min_length=1)
