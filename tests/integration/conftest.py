"""Shared pytest fixtures for WinterVault integration suites (WP12-A)."""

from __future__ import annotations

import pytest

from contracts.python.models import NetworkSeed, OptimizationRequest, Scenario
from tests.integration.helpers import (
    InMemoryWeatherCache,
    build_zanskar_request,
    load_zanskar_seed_bundle,
    make_synthetic_weather_snapshot,
    prepare_graph_and_lp,
    probe_available_modules,
)
from tools.engine import DispatchNetwork, PhysicalLPSystem, ValidationResult


@pytest.fixture(scope="session")
def available_pipeline_modules() -> dict[str, bool]:
    """Session-scoped map of WinterVault pipeline module availability."""
    return probe_available_modules()


@pytest.fixture(scope="session")
def zanskar_seed_bundle() -> tuple[NetworkSeed, list[Scenario]]:
    """Canonical WP02 Zanskar NetworkSeed and Scenario[] templates."""
    return load_zanskar_seed_bundle()


@pytest.fixture(scope="session")
def zanskar_default_validation() -> ValidationResult[OptimizationRequest]:
    """Validated default Zanskar OptimizationRequest paired with input_sha256."""
    return build_zanskar_request()


@pytest.fixture(scope="session")
def zanskar_default_request(
    zanskar_default_validation: ValidationResult[OptimizationRequest],
) -> OptimizationRequest:
    """Validated default Zanskar OptimizationRequest."""
    return zanskar_default_validation.data


@pytest.fixture(scope="session")
def zanskar_graph_and_lp(
    zanskar_default_request: OptimizationRequest,
) -> tuple[DispatchNetwork, PhysicalLPSystem]:
    """WP04 DispatchNetwork and PhysicalLPSystem for the default Zanskar seed."""
    return prepare_graph_and_lp(zanskar_default_request)


@pytest.fixture()
def fresh_weather_cache() -> InMemoryWeatherCache:
    """Fresh in-memory WeatherCache test double populated with Zanskar snapshot."""
    return InMemoryWeatherCache(initial=make_synthetic_weather_snapshot(status="fresh", age_hours=1.0))
