"""Deterministic read-only loaders for Zanskar seed network and scenario templates (WP02).

Frozen module interface per architecture/DATA_PIPELINE.md:
  - SeedLoadError
  - load_seed_network(seed_path: Path | None = None) -> NetworkSeed
  - load_scenario_templates(seed_path: Path | None = None) -> list[Scenario]

Paths resolve relative to the repository's packaged `datasets/` directory by default,
independent of the current working directory.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import rfc3339_validator
from pydantic import ValidationError as PydanticValidationError

from contracts.python.models import (
    NetworkSeed,
    OptimizationRequest,
    Scenario,
    Source,
)
from tools.engine.validation import (
    STRICT_UTC_DATETIME_RE,
    ValidationError as ContractValidationError,
    validate_request,
)


DEFAULT_DATASET_DIR = Path(__file__).resolve().parents[2] / "datasets"
DEFAULT_NETWORK_FILENAME = "zanskar_network.json"
DEFAULT_SCENARIOS_FILENAME = "zanskar_scenarios.json"


class SeedLoadError(Exception):
    """Raised when a seed dataset file is missing, unreadable, malformed, or invalid."""


def _reject_non_finite_json(token: str) -> Any:
    raise SeedLoadError(f"Non-finite JSON numeric constant is not allowed: {token!r}")


def _read_json_file(path: Path) -> Any:
    if not path.is_file():
        raise SeedLoadError(f"Seed file not found: {path}")
    try:
        raw_text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise SeedLoadError(f"Unable to read seed file {path}: {exc}") from exc

    try:
        return json.loads(raw_text, parse_constant=_reject_non_finite_json)
    except SeedLoadError:
        raise
    except json.JSONDecodeError as exc:
        raise SeedLoadError(f"Malformed JSON in seed file {path}: {exc}") from exc


def _require_strict_utc_source(source: Source, path: str) -> None:
    if source.as_of is None:
        return
    if not rfc3339_validator.validate_rfc3339(source.as_of) or not STRICT_UTC_DATETIME_RE.match(
        source.as_of
    ):
        raise SeedLoadError(
            f"{path}.as_of must be a strict ISO 8601 UTC timestamp ending in 'Z' or '+00:00', "
            f"got {source.as_of!r}"
        )


def _validate_network_integrity(network: NetworkSeed) -> None:
    _require_strict_utc_source(network.warehouse.geography_source, "warehouse.geography_source")
    _require_strict_utc_source(
        network.defaults.warehouse_operational_source,
        "defaults.warehouse_operational_source",
    )

    warehouse_id = network.warehouse.id

    community_ids: set[str] = set()
    for idx, community in enumerate(network.communities):
        if community.id in community_ids:
            raise SeedLoadError(f"Duplicate community id in network seed: {community.id!r}")
        if community.id == warehouse_id:
            raise SeedLoadError(
                f"Community id {community.id!r} collides with warehouse id {warehouse_id!r}"
            )
        if community.current_stock_kg > community.storage_capacity_kg:
            raise SeedLoadError(
                f"Community {community.id!r} current_stock_kg ({community.current_stock_kg}) "
                f"exceeds storage_capacity_kg ({community.storage_capacity_kg})"
            )
        _require_strict_utc_source(
            community.geography_source, f"communities[{idx}].geography_source"
        )
        _require_strict_utc_source(
            community.population_source, f"communities[{idx}].population_source"
        )
        _require_strict_utc_source(
            community.operational_source, f"communities[{idx}].operational_source"
        )
        community_ids.add(community.id)

    junction_ids: set[str] = set()
    for idx, junction in enumerate(network.junctions):
        if junction.id in junction_ids:
            raise SeedLoadError(f"Duplicate junction id in network seed: {junction.id!r}")
        if junction.id == warehouse_id or junction.id in community_ids:
            raise SeedLoadError(
                f"Junction id {junction.id!r} must be disjoint from warehouse and community ids"
            )
        _require_strict_utc_source(
            junction.geography_source, f"junctions[{idx}].geography_source"
        )
        junction_ids.add(junction.id)

    all_node_ids = {warehouse_id} | community_ids | junction_ids
    road_ids: set[str] = set()
    for idx, road in enumerate(network.roads):
        if road.id in road_ids:
            raise SeedLoadError(f"Duplicate road id in network seed: {road.id!r}")
        if road.from_id not in all_node_ids:
            raise SeedLoadError(
                f"Road {road.id!r} from_id {road.from_id!r} does not reference any known node"
            )
        if road.to_id not in all_node_ids:
            raise SeedLoadError(
                f"Road {road.id!r} to_id {road.to_id!r} does not reference any known node"
            )
        if road.from_id == road.to_id:
            raise SeedLoadError(
                f"Road {road.id!r} cannot be a self-loop ({road.from_id!r} -> {road.to_id!r})"
            )
        _require_strict_utc_source(road.geography_source, f"roads[{idx}].geography_source")
        _require_strict_utc_source(road.operational_source, f"roads[{idx}].operational_source")
        road_ids.add(road.id)


def _resolve_network_path(seed_path: Path | None) -> Path:
    if seed_path is None:
        return DEFAULT_DATASET_DIR / DEFAULT_NETWORK_FILENAME
    path = Path(seed_path)
    if path.is_dir():
        return path / DEFAULT_NETWORK_FILENAME
    return path


def _resolve_scenarios_and_network_paths(seed_path: Path | None) -> tuple[Path, Path | None]:
    if seed_path is None:
        return (
            DEFAULT_DATASET_DIR / DEFAULT_SCENARIOS_FILENAME,
            DEFAULT_DATASET_DIR / DEFAULT_NETWORK_FILENAME,
        )
    path = Path(seed_path)
    if path.is_dir():
        sibling_network = path / DEFAULT_NETWORK_FILENAME
        return (
            path / DEFAULT_SCENARIOS_FILENAME,
            sibling_network if sibling_network.exists() else None,
        )
    sibling_network = path.parent / DEFAULT_NETWORK_FILENAME
    return (
        path,
        sibling_network if sibling_network.exists() else None,
    )


def load_seed_network(seed_path: Path | None = None) -> NetworkSeed:
    """Load and validate the packaged (or specified) Zanskar NetworkSeed JSON."""
    target = _resolve_network_path(seed_path)
    raw = _read_json_file(target)
    try:
        network = NetworkSeed.model_validate(raw)
    except PydanticValidationError as exc:
        raise SeedLoadError(f"Invalid NetworkSeed schema in {target}: {exc}") from exc

    _validate_network_integrity(network)
    return network


def build_default_optimization_request(
    network: NetworkSeed | None = None,
    scenarios: list[Scenario] | None = None,
    weather_snapshot_id: str | None = None,
) -> OptimizationRequest:
    """Assemble and contract-validate a default OptimizationRequest from seed data."""
    net = network if network is not None else load_seed_network()
    scns = scenarios if scenarios is not None else load_scenario_templates()

    payload: dict[str, Any] = {
        "schema_version": "0.1",
        "warehouse_id": net.warehouse.id,
        "warehouse_operational_source": net.defaults.warehouse_operational_source.model_dump(),
        "available_stock_kg": net.defaults.available_stock_kg,
        "dispatch_capacity_kg": net.defaults.dispatch_capacity_kg,
        "dispatch_window_days": net.defaults.dispatch_window_days,
        "planning_horizon_days": net.defaults.planning_horizon_days,
        "minimum_coverage_target": net.defaults.minimum_coverage_target,
        "communities": [c.model_dump() for c in net.communities],
        "junction_ids": [j.id for j in net.junctions],
        "roads": [r.model_dump() for r in net.roads],
        "scenarios": [s.model_dump() for s in scns],
        "baseline_allocations": None,
        "weather_snapshot_id": weather_snapshot_id,
    }
    try:
        return validate_request(payload).data
    except ContractValidationError as exc:
        detail_summary = "; ".join(f"{d.path}: {d.reason}" for d in exc.details)
        raise SeedLoadError(
            f"Assembled OptimizationRequest failed WP03 contract validation: {detail_summary}"
        ) from exc


def load_scenario_templates(seed_path: Path | None = None) -> list[Scenario]:
    """Load and contract-validate scenario templates against the corresponding NetworkSeed."""
    scenarios_path, network_path = _resolve_scenarios_and_network_paths(seed_path)
    raw = _read_json_file(scenarios_path)
    if not isinstance(raw, list):
        raise SeedLoadError(
            f"Scenario templates file {scenarios_path} must contain a JSON array of Scenario objects"
        )
    if len(raw) == 0 or len(raw) > 20:
        raise SeedLoadError(
            f"Scenario templates file {scenarios_path} must contain 1..20 scenarios, got {len(raw)}"
        )

    scenarios: list[Scenario] = []
    for idx, item in enumerate(raw):
        try:
            scenarios.append(Scenario.model_validate(item))
        except PydanticValidationError as exc:
            raise SeedLoadError(
                f"Invalid Scenario schema at index {idx} in {scenarios_path}: {exc}"
            ) from exc

    network = load_seed_network(network_path)
    # Cross-validate scenario IDs, weight sum, community keys, horizon, closed roads, and UTC timestamps
    build_default_optimization_request(network=network, scenarios=scenarios)
    return scenarios
