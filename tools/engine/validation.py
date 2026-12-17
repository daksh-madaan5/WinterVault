"""Pure semantic validation and canonical SHA-256 hashing for WinterVault 0.1.

Frozen module interface per architecture/DATA_CONTRACTS.md:
  - validate_request(raw: dict) -> ValidationResult[OptimizationRequest]
  - validate_operator_allocations(req: OptimizationRequest, allocations: list[dict]) -> list[Allocation]
  - compute_input_sha256(req: OptimizationRequest) -> str

Zero network or disk I/O at call time.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from dataclasses import dataclass, field
from typing import Any, Generic, TypeVar

import rfc3339_validator
from pydantic import ValidationError as PydanticValidationError

from contracts.python.models import (
    Allocation,
    ErrorDetail,
    OptimizationRequest,
    Source,
)


T = TypeVar("T")

SCENARIO_WEIGHT_SUM_TOLERANCE = 1e-8
STRICT_UTC_DATETIME_RE = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$"
)


class ValidationError(Exception):
    """Raised when structural or cross-record semantic validation fails (maps to HTTP 422)."""

    def __init__(
        self,
        details: list[ErrorDetail],
        message: str = "Input validation failed",
    ) -> None:
        self.details = list(details)
        self.message = message
        super().__init__(f"{message} ({len(self.details)} error(s))")


@dataclass(frozen=True, slots=True)
class ValidationResult(Generic[T]):
    """Validated payload paired with its canonical SHA-256 digest."""

    data: T
    input_sha256: str
    warnings: list[str] = field(default_factory=list)

    @property
    def value(self) -> T:
        return self.data

    @property
    def request(self) -> T:
        return self.data


def _format_pointer(segments: list[str | int] | tuple[str | int, ...]) -> str:
    if not segments:
        return "/"
    escaped = [str(seg).replace("~", "~0").replace("/", "~1") for seg in segments]
    return "/" + "/".join(escaped)


def _clean_pydantic_loc(loc: tuple[Any, ...]) -> list[str | int]:
    """Strip internal Pydantic union-type markers from error locations."""
    cleaned: list[str | int] = []
    for seg in loc:
        if isinstance(seg, int):
            cleaned.append(seg)
        elif isinstance(seg, str):
            if seg.startswith("list[") or seg == "None" or seg.startswith("function-"):
                continue
            cleaned.append(seg)
        else:
            cleaned.append(str(seg))
    return cleaned


def _collect_non_finite_errors(
    obj: Any,
    path: list[str | int],
    errors: list[ErrorDetail],
) -> None:
    if isinstance(obj, float) and not math.isfinite(obj):
        errors.append(
            ErrorDetail(
                path=_format_pointer(path),
                reason="Non-finite numeric value (NaN/Infinity) is not allowed",
            )
        )
        return
    if isinstance(obj, dict):
        for key, value in obj.items():
            _collect_non_finite_errors(value, [*path, str(key)], errors)
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            _collect_non_finite_errors(item, [*path, idx], errors)


def _pydantic_error_to_details(
    exc: PydanticValidationError,
    prefix: list[str | int] | None = None,
) -> list[ErrorDetail]:
    details: list[ErrorDetail] = []
    base = list(prefix) if prefix else []
    for err in exc.errors():
        loc = [*base, *_clean_pydantic_loc(tuple(err.get("loc", ())))]
        details.append(
            ErrorDetail(
                path=_format_pointer(loc),
                reason=str(err.get("msg", "Invalid value")),
            )
        )
    return details


def _check_strict_utc_source(
    source: Source,
    source_path: str,
    errors: list[ErrorDetail],
) -> None:
    if source.as_of is None:
        return
    if not rfc3339_validator.validate_rfc3339(source.as_of) or not STRICT_UTC_DATETIME_RE.match(
        source.as_of
    ):
        errors.append(
            ErrorDetail(
                path=f"{source_path}/as_of",
                reason=(
                    "Source.as_of must be a strict ISO 8601 UTC timestamp with 'T' separator "
                    "ending in 'Z' or '+00:00'"
                ),
            )
        )


def _check_operator_allocation_coverage(
    expected_community_ids: set[str],
    allocations: list[Allocation],
    base_path: str,
    errors: list[ErrorDetail],
) -> None:
    seen_ids: set[str] = set()
    for idx, alloc in enumerate(allocations):
        cid = alloc.community_id
        if cid in seen_ids:
            errors.append(
                ErrorDetail(
                    path=f"{base_path}/{idx}/community_id",
                    reason=f"Duplicate allocation for community_id {cid!r}",
                )
            )
        seen_ids.add(cid)
        if cid not in expected_community_ids:
            errors.append(
                ErrorDetail(
                    path=f"{base_path}/{idx}/community_id",
                    reason=f"Unknown community_id {cid!r} not present in request.communities",
                )
            )

    missing = sorted(expected_community_ids - seen_ids)
    if missing:
        errors.append(
            ErrorDetail(
                path=base_path,
                reason=f"Allocations must cover every community_id exactly once; missing: {missing}",
            )
        )


def _norm_float(value: float) -> float:
    f = float(value)
    return 0.0 if f == 0.0 else f


def _norm_source(source: Source) -> dict[str, Any]:
    return {
        "kind": str(source.kind),
        "reference": str(source.reference),
        "as_of": None if source.as_of is None else str(source.as_of),
    }


def _normalize_request_for_hash(req: OptimizationRequest) -> dict[str, Any]:
    """Normalize validated OptimizationRequest fields to canonical JSON Schema types."""
    return {
        "schema_version": str(req.schema_version),
        "warehouse_id": str(req.warehouse_id),
        "warehouse_operational_source": _norm_source(req.warehouse_operational_source),
        "available_stock_kg": _norm_float(req.available_stock_kg),
        "dispatch_capacity_kg": _norm_float(req.dispatch_capacity_kg),
        "dispatch_window_days": int(req.dispatch_window_days),
        "planning_horizon_days": int(req.planning_horizon_days),
        "minimum_coverage_target": _norm_float(req.minimum_coverage_target),
        "communities": [
            {
                "id": str(c.id),
                "name": str(c.name),
                "latitude": _norm_float(c.latitude),
                "longitude": _norm_float(c.longitude),
                "population": int(c.population),
                "daily_demand_kg": _norm_float(c.daily_demand_kg),
                "current_stock_kg": _norm_float(c.current_stock_kg),
                "storage_capacity_kg": _norm_float(c.storage_capacity_kg),
                "geography_source": _norm_source(c.geography_source),
                "population_source": _norm_source(c.population_source),
                "operational_source": _norm_source(c.operational_source),
            }
            for c in req.communities
        ],
        "junction_ids": [str(jid) for jid in req.junction_ids],
        "roads": [
            {
                "id": str(r.id),
                "from_id": str(r.from_id),
                "to_id": str(r.to_id),
                "distance_km": _norm_float(r.distance_km),
                "dispatch_capacity_kg": _norm_float(r.dispatch_capacity_kg),
                "dispatch_open": bool(r.dispatch_open),
                "geography_source": _norm_source(r.geography_source),
                "operational_source": _norm_source(r.operational_source),
            }
            for r in req.roads
        ],
        "scenarios": [
            {
                "id": str(s.id),
                "label": str(s.label),
                "weight": _norm_float(s.weight),
                "isolation_days_by_community": {
                    str(cid): int(days)
                    for cid, days in s.isolation_days_by_community.items()
                },
                "post_dispatch_closed_road_ids": [
                    str(rid) for rid in s.post_dispatch_closed_road_ids
                ],
                "source": _norm_source(s.source),
            }
            for s in req.scenarios
        ],
        "baseline_allocations": (
            None
            if req.baseline_allocations is None
            else [
                {
                    "community_id": str(a.community_id),
                    "quantity_kg": _norm_float(a.quantity_kg),
                }
                for a in req.baseline_allocations
            ]
        ),
        "weather_snapshot_id": (
            None if req.weather_snapshot_id is None else str(req.weather_snapshot_id)
        ),
    }


def compute_input_sha256(req: OptimizationRequest) -> str:
    """Compute canonical SHA-256 hex digest over validated OptimizationRequest."""
    normalized = _normalize_request_for_hash(req)
    serialized = json.dumps(
        normalized,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")
    return hashlib.sha256(serialized).hexdigest()


def validate_operator_allocations(
    req: OptimizationRequest,
    allocations: list[dict[str, Any]],
) -> list[Allocation]:
    """Validate operator allocation payloads structurally and for exact community coverage.

    Does not run physical feasibility LP checks (handled in graph/baseline packages).
    """
    if not isinstance(allocations, list):
        raise ValidationError(
            [ErrorDetail(path="/allocations", reason="allocations must be a list")]
        )

    non_finite_errors: list[ErrorDetail] = []
    _collect_non_finite_errors(allocations, ["allocations"], non_finite_errors)
    if non_finite_errors:
        raise ValidationError(non_finite_errors)

    if len(allocations) == 0:
        raise ValidationError(
            [
                ErrorDetail(
                    path="/allocations",
                    reason="allocations must contain at least 1 entry",
                )
            ]
        )
    if len(allocations) > 12:
        raise ValidationError(
            [
                ErrorDetail(
                    path="/allocations",
                    reason="allocations must contain at most 12 entries",
                )
            ]
        )

    parsed: list[Allocation] = []
    errors: list[ErrorDetail] = []
    for idx, item in enumerate(allocations):
        if isinstance(item, Allocation):
            parsed.append(item)
            continue
        if not isinstance(item, dict):
            errors.append(
                ErrorDetail(
                    path=f"/allocations/{idx}",
                    reason="Each allocation must be an object",
                )
            )
            continue
        try:
            parsed.append(Allocation.model_validate(item))
        except PydanticValidationError as exc:
            errors.extend(_pydantic_error_to_details(exc, prefix=["allocations", idx]))

    if errors:
        raise ValidationError(errors)

    expected_ids = {c.id for c in req.communities}
    _check_operator_allocation_coverage(
        expected_community_ids=expected_ids,
        allocations=parsed,
        base_path="/allocations",
        errors=errors,
    )
    if errors:
        raise ValidationError(errors)

    return parsed


def validate_request(raw: dict[str, Any]) -> ValidationResult[OptimizationRequest]:
    """Validate structural schema 0.1 and all cross-record semantic rules on OptimizationRequest."""
    if not isinstance(raw, dict):
        raise ValidationError(
            [ErrorDetail(path="/", reason="OptimizationRequest payload must be a JSON object")]
        )

    non_finite_errors: list[ErrorDetail] = []
    _collect_non_finite_errors(raw, [], non_finite_errors)
    if non_finite_errors:
        raise ValidationError(non_finite_errors)

    try:
        req = OptimizationRequest.model_validate(raw)
    except PydanticValidationError as exc:
        raise ValidationError(_pydantic_error_to_details(exc)) from exc

    errors: list[ErrorDetail] = []

    # 1. Required provenance strict UTC timestamp check on warehouse
    _check_strict_utc_source(
        req.warehouse_operational_source,
        "/warehouse_operational_source",
        errors,
    )

    # 2. Community IDs: uniqueness, disjoint from warehouse_id, stock <= storage, provenance UTC
    community_ids: set[str] = set()
    for idx, community in enumerate(req.communities):
        if community.id in community_ids:
            errors.append(
                ErrorDetail(
                    path=f"/communities/{idx}/id",
                    reason=f"Duplicate community id {community.id!r}",
                )
            )
        community_ids.add(community.id)

        if community.id == req.warehouse_id:
            errors.append(
                ErrorDetail(
                    path=f"/communities/{idx}/id",
                    reason=(
                        f"Community id {community.id!r} must be disjoint from "
                        f"warehouse_id {req.warehouse_id!r}"
                    ),
                )
            )

        if community.current_stock_kg > community.storage_capacity_kg:
            errors.append(
                ErrorDetail(
                    path=f"/communities/{idx}/current_stock_kg",
                    reason=(
                        f"current_stock_kg ({community.current_stock_kg}) exceeds "
                        f"storage_capacity_kg ({community.storage_capacity_kg})"
                    ),
                )
            )

        _check_strict_utc_source(
            community.geography_source,
            f"/communities/{idx}/geography_source",
            errors,
        )
        _check_strict_utc_source(
            community.population_source,
            f"/communities/{idx}/population_source",
            errors,
        )
        _check_strict_utc_source(
            community.operational_source,
            f"/communities/{idx}/operational_source",
            errors,
        )

    # 3. Junction IDs: disjoint from warehouse_id and communities[].id (uniqueness enforced by schema)
    junction_id_set: set[str] = set()
    for idx, jid in enumerate(req.junction_ids):
        junction_id_set.add(jid)
        if jid == req.warehouse_id:
            errors.append(
                ErrorDetail(
                    path=f"/junction_ids/{idx}",
                    reason=(
                        f"Junction id {jid!r} must be disjoint from "
                        f"warehouse_id {req.warehouse_id!r}"
                    ),
                )
            )
        if jid in community_ids:
            errors.append(
                ErrorDetail(
                    path=f"/junction_ids/{idx}",
                    reason=f"Junction id {jid!r} must be disjoint from community ids",
                )
            )

    all_node_ids = {req.warehouse_id} | junction_id_set | community_ids

    # 4. Roads: unique IDs, valid endpoints, no self-loops, provenance UTC
    road_ids: set[str] = set()
    for idx, road in enumerate(req.roads):
        if road.id in road_ids:
            errors.append(
                ErrorDetail(
                    path=f"/roads/{idx}/id",
                    reason=f"Duplicate road id {road.id!r}",
                )
            )
        road_ids.add(road.id)

        if road.from_id not in all_node_ids:
            errors.append(
                ErrorDetail(
                    path=f"/roads/{idx}/from_id",
                    reason=f"Road from_id {road.from_id!r} does not reference any known node",
                )
            )
        if road.to_id not in all_node_ids:
            errors.append(
                ErrorDetail(
                    path=f"/roads/{idx}/to_id",
                    reason=f"Road to_id {road.to_id!r} does not reference any known node",
                )
            )
        if road.from_id == road.to_id:
            errors.append(
                ErrorDetail(
                    path=f"/roads/{idx}",
                    reason=f"Road {road.id!r} cannot be a self-loop ({road.from_id!r} -> {road.to_id!r})",
                )
            )

        _check_strict_utc_source(
            road.geography_source,
            f"/roads/{idx}/geography_source",
            errors,
        )
        _check_strict_utc_source(
            road.operational_source,
            f"/roads/{idx}/operational_source",
            errors,
        )

    # 5. Scenarios: unique IDs, exact community coverage, isolation <= planning_horizon_days,
    #    valid post_dispatch_closed_road_ids, weight sum == 1.0 +/- 1e-8, non-zero total demand, UTC
    scenario_ids: set[str] = set()
    any_positive_requirement = False
    for idx, scenario in enumerate(req.scenarios):
        if scenario.id in scenario_ids:
            errors.append(
                ErrorDetail(
                    path=f"/scenarios/{idx}/id",
                    reason=f"Duplicate scenario id {scenario.id!r}",
                )
            )
        scenario_ids.add(scenario.id)

        scenario_keys = set(scenario.isolation_days_by_community.keys())
        missing_cids = sorted(community_ids - scenario_keys)
        extra_cids = sorted(scenario_keys - community_ids)
        if missing_cids:
            errors.append(
                ErrorDetail(
                    path=f"/scenarios/{idx}/isolation_days_by_community",
                    reason=(
                        "isolation_days_by_community missing entries for community IDs: "
                        f"{missing_cids}"
                    ),
                )
            )
        for extra_cid in extra_cids:
            errors.append(
                ErrorDetail(
                    path=f"/scenarios/{idx}/isolation_days_by_community/{extra_cid}",
                    reason=(
                        f"Unknown community id {extra_cid!r} in "
                        "isolation_days_by_community"
                    ),
                )
            )

        for cid, days in scenario.isolation_days_by_community.items():
            if days > req.planning_horizon_days:
                errors.append(
                    ErrorDetail(
                        path=f"/scenarios/{idx}/isolation_days_by_community/{cid}",
                        reason=(
                            f"Isolation days ({days}) exceeds planning_horizon_days "
                            f"({req.planning_horizon_days})"
                        ),
                    )
                )
            if days > 0 and cid in community_ids:
                any_positive_requirement = True

        for r_idx, closed_rid in enumerate(scenario.post_dispatch_closed_road_ids):
            if closed_rid not in road_ids:
                errors.append(
                    ErrorDetail(
                        path=f"/scenarios/{idx}/post_dispatch_closed_road_ids/{r_idx}",
                        reason=(
                            f"post_dispatch_closed_road_ids references unknown road id "
                            f"{closed_rid!r}"
                        ),
                    )
                )

        _check_strict_utc_source(
            scenario.source,
            f"/scenarios/{idx}/source",
            errors,
        )

    weight_sum = math.fsum(s.weight for s in req.scenarios)
    if abs(weight_sum - 1.0) > SCENARIO_WEIGHT_SUM_TOLERANCE:
        errors.append(
            ErrorDetail(
                path="/scenarios",
                reason=(
                    f"Scenario weights must sum to 1.0 within {SCENARIO_WEIGHT_SUM_TOLERANCE} "
                    f"(got {weight_sum!r})"
                ),
            )
        )

    if not any_positive_requirement:
        errors.append(
            ErrorDetail(
                path="/scenarios",
                reason=(
                    "All (community, scenario) demand requirements are zero; at least one "
                    "community must have isolation_days > 0"
                ),
            )
        )

    # 6. Operator baseline allocations coverage if provided
    if req.baseline_allocations is not None:
        _check_operator_allocation_coverage(
            expected_community_ids=community_ids,
            allocations=req.baseline_allocations,
            base_path="/baseline_allocations",
            errors=errors,
        )

    if errors:
        raise ValidationError(errors)

    return ValidationResult(
        data=req,
        input_sha256=compute_input_sha256(req),
    )
