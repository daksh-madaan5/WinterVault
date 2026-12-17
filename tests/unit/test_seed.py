"""Unit tests for Zanskar seed dataset, provenance, and seed loaders (WP02)."""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pytest
from scipy.optimize import linprog

from contracts.python.schema_utils import get_schema_validator
from tools.data.seed import (
    DEFAULT_DATASET_DIR,
    SeedLoadError,
    build_default_optimization_request,
    load_scenario_templates,
    load_seed_network,
)
from tools.engine.graph import build_dispatch_graph, build_physical_flow_system
from tools.engine.validation import validate_request


def _copy_seed_dir(tmp_path: Path) -> tuple[dict, list[dict]]:
    network_raw = json.loads((DEFAULT_DATASET_DIR / "zanskar_network.json").read_text(encoding="utf-8"))
    scenarios_raw = json.loads((DEFAULT_DATASET_DIR / "zanskar_scenarios.json").read_text(encoding="utf-8"))
    (tmp_path / "zanskar_network.json").write_text(json.dumps(network_raw), encoding="utf-8")
    (tmp_path / "zanskar_scenarios.json").write_text(json.dumps(scenarios_raw), encoding="utf-8")
    return network_raw, scenarios_raw


def test_load_seed_network_and_scenarios_valid() -> None:
    network = load_seed_network()
    scenarios = load_scenario_templates()

    assert network.warehouse.id == "WH_PADUM"
    assert len(network.communities) == 5
    assert [c.id for c in network.communities] == [
        "COM_KARSHA",
        "COM_SANI",
        "COM_STONGDE_KUMIK",
        "COM_UPTI_PIBITING",
        "COM_ZANGLA",
    ]
    assert len(network.junctions) == 1
    assert network.junctions[0].id == "JNC_RINAM"
    assert len(network.roads) == 9
    assert len(scenarios) == 3
    assert math.isclose(sum(s.weight for s in scenarios), 1.0, abs_tol=1e-8)


def test_load_seed_independent_of_cwd(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.chdir(tmp_path)
    network = load_seed_network()
    scenarios = load_scenario_templates()
    assert network.warehouse.id == "WH_PADUM"
    assert len(scenarios) == 3


def test_load_seed_from_custom_directory_and_file(tmp_path: Path) -> None:
    _copy_seed_dir(tmp_path)
    net_from_dir = load_seed_network(tmp_path)
    net_from_file = load_seed_network(tmp_path / "zanskar_network.json")
    scns_from_dir = load_scenario_templates(tmp_path)
    scns_from_file = load_scenario_templates(tmp_path / "zanskar_scenarios.json")

    assert net_from_dir == net_from_file
    assert scns_from_dir == scns_from_file


def test_missing_seed_files_raise_seed_load_error(tmp_path: Path) -> None:
    with pytest.raises(SeedLoadError, match="not found"):
        load_seed_network(tmp_path / "missing_network.json")

    with pytest.raises(SeedLoadError, match="not found"):
        load_scenario_templates(tmp_path / "missing_scenarios.json")


def test_malformed_and_nonfinite_seed_files_raise_seed_load_error(tmp_path: Path) -> None:
    bad_json = tmp_path / "bad_network.json"
    bad_json.write_text("{not valid json", encoding="utf-8")
    with pytest.raises(SeedLoadError, match="Malformed JSON"):
        load_seed_network(bad_json)

    nan_json = tmp_path / "nan_network.json"
    raw_net = json.loads((DEFAULT_DATASET_DIR / "zanskar_network.json").read_text(encoding="utf-8"))
    raw_net["defaults"]["available_stock_kg"] = float("nan")
    # Write literal NaN manually
    nan_text = json.dumps(raw_net).replace("NaN", "NaN")
    nan_json.write_text(nan_text, encoding="utf-8")
    with pytest.raises(SeedLoadError, match="Non-finite"):
        load_seed_network(nan_json)

    non_list_scn = tmp_path / "bad_scenarios.json"
    non_list_scn.write_text('{"id": "not_a_list"}', encoding="utf-8")
    with pytest.raises(SeedLoadError, match="JSON array"):
        load_scenario_templates(non_list_scn)

    empty_scn = tmp_path / "empty_scenarios.json"
    empty_scn.write_text("[]", encoding="utf-8")
    with pytest.raises(SeedLoadError, match="1..20"):
        load_scenario_templates(empty_scn)


def test_duplicate_identifiers_and_node_collisions_rejected(tmp_path: Path) -> None:
    net_raw, scn_raw = _copy_seed_dir(tmp_path)

    # Duplicate community ID
    dup_comm = json.loads(json.dumps(net_raw))
    dup_comm["communities"][1]["id"] = dup_comm["communities"][0]["id"]
    (tmp_path / "zanskar_network.json").write_text(json.dumps(dup_comm), encoding="utf-8")
    with pytest.raises(SeedLoadError, match="Duplicate community id"):
        load_seed_network(tmp_path)

    # Community colliding with warehouse ID
    wh_collision = json.loads(json.dumps(net_raw))
    wh_collision["communities"][0]["id"] = wh_collision["warehouse"]["id"]
    (tmp_path / "zanskar_network.json").write_text(json.dumps(wh_collision), encoding="utf-8")
    with pytest.raises(SeedLoadError, match="collides with warehouse"):
        load_seed_network(tmp_path)

    # Duplicate road ID
    dup_road = json.loads(json.dumps(net_raw))
    dup_road["roads"][1]["id"] = dup_road["roads"][0]["id"]
    (tmp_path / "zanskar_network.json").write_text(json.dumps(dup_road), encoding="utf-8")
    with pytest.raises(SeedLoadError, match="Duplicate road id"):
        load_seed_network(tmp_path)

    # Restore valid network and test duplicate scenario ID
    (tmp_path / "zanskar_network.json").write_text(json.dumps(net_raw), encoding="utf-8")
    dup_scn = json.loads(json.dumps(scn_raw))
    dup_scn[1]["id"] = dup_scn[0]["id"]
    (tmp_path / "zanskar_scenarios.json").write_text(json.dumps(dup_scn), encoding="utf-8")
    with pytest.raises(SeedLoadError, match="Duplicate scenario id"):
        load_scenario_templates(tmp_path)


def test_invalid_road_references_and_scenario_mismatches_rejected(tmp_path: Path) -> None:
    net_raw, scn_raw = _copy_seed_dir(tmp_path)

    bad_endpoint = json.loads(json.dumps(net_raw))
    bad_endpoint["roads"][0]["to_id"] = "COM_NONEXISTENT"
    (tmp_path / "zanskar_network.json").write_text(json.dumps(bad_endpoint), encoding="utf-8")
    with pytest.raises(SeedLoadError, match="does not reference any known node"):
        load_seed_network(tmp_path)

    self_loop = json.loads(json.dumps(net_raw))
    self_loop["roads"][0]["to_id"] = self_loop["roads"][0]["from_id"]
    (tmp_path / "zanskar_network.json").write_text(json.dumps(self_loop), encoding="utf-8")
    with pytest.raises(SeedLoadError, match="self-loop"):
        load_seed_network(tmp_path)

    # Restore valid network; test bad scenario weight sum and unknown post-dispatch road
    (tmp_path / "zanskar_network.json").write_text(json.dumps(net_raw), encoding="utf-8")
    bad_weights = json.loads(json.dumps(scn_raw))
    bad_weights[0]["weight"] = 0.9
    (tmp_path / "zanskar_scenarios.json").write_text(json.dumps(bad_weights), encoding="utf-8")
    with pytest.raises(SeedLoadError, match="weights"):
        load_scenario_templates(tmp_path)

    bad_closed_road = json.loads(json.dumps(scn_raw))
    bad_closed_road[0]["post_dispatch_closed_road_ids"] = ["RD_UNKNOWN"]
    (tmp_path / "zanskar_scenarios.json").write_text(json.dumps(bad_closed_road), encoding="utf-8")
    with pytest.raises(SeedLoadError, match="unknown road id"):
        load_scenario_templates(tmp_path)


def test_historical_and_synthetic_provenance_preserved() -> None:
    network = load_seed_network()
    scenarios = load_scenario_templates()
    provenance = json.loads(
        (DEFAULT_DATASET_DIR / "zanskar_provenance.json").read_text(encoding="utf-8")
    )

    assert "ORGI" in provenance["sources"]["census_pca_2011"]["attribution"]
    assert "ODbL 1.0" in provenance["sources"]["openstreetmap"]["license"]
    assert network.defaults.warehouse_operational_source.kind == "synthetic"
    assert "OpenStreetMap" in network.warehouse.geography_source.reference
    assert "ODbL 1.0" in network.warehouse.geography_source.reference

    pop_by_id = {c.id: c for c in network.communities}
    # Verified Census PCA 2011 unsplit populations
    assert pop_by_id["COM_KARSHA"].population == 964
    assert pop_by_id["COM_SANI"].population == 614
    assert pop_by_id["COM_STONGDE_KUMIK"].population == 914
    assert pop_by_id["COM_UPTI_PIBITING"].population == 941
    assert pop_by_id["COM_ZANGLA"].population == 954

    for c in network.communities:
        assert c.population_source.kind == "historical"
        assert "Census" in c.population_source.reference
        assert c.operational_source.kind == "synthetic"
        assert c.geography_source.kind in {"historical", "derived"}
        assert "OpenStreetMap" in c.geography_source.reference

    assert pop_by_id["COM_STONGDE_KUMIK"].geography_source.kind == "derived"
    assert pop_by_id["COM_UPTI_PIBITING"].geography_source.kind == "derived"

    for r in network.roads:
        assert r.operational_source.kind == "synthetic"
        assert r.geography_source.kind in {"derived", "synthetic"}

    for s in scenarios:
        assert s.source.kind == "synthetic"


def test_default_optimization_request_passes_wp03_and_schema() -> None:
    req = build_default_optimization_request()
    raw = req.model_dump()

    # Validate against canonical JSON Schema 0.1
    validator = get_schema_validator()
    errors = list(validator.iter_errors(raw))
    assert errors == []

    # Validate via WP03 semantic validator
    validated = validate_request(raw)
    assert len(validated.input_sha256) == 64
    assert validated.data.warehouse_id == "WH_PADUM"


def test_default_request_builds_wp04_graph_and_is_lp_feasible() -> None:
    req = build_default_optimization_request()
    net = build_dispatch_graph(req)
    sys = build_physical_flow_system(net)

    assert net.reachable_community_ids == frozenset(net.community_ids)
    assert net.unreachable_community_ids == frozenset()
    assert "RD_SANI_KARSHA_WINTER" in net.edge_ids
    assert "RD_SANI_KARSHA_WINTER" not in net.open_edge_ids
    assert net.dispatch_budget_kg == 38000.0
    assert sys.n_communities == 5
    assert sys.n_open_edges == 8

    # Verify default minimum_coverage_target (0.60) is physically feasible across all scenarios
    c_idx = sys.x_index
    communities_by_id = {c.id: c for c in req.communities}
    bounds = list(sys.base_bounds)
    for s_idx in range(len(req.scenarios)):
        for i, cid in enumerate(net.community_ids):
            req_kg = float(net.requirement_matrix[i, s_idx])
            stock_kg = float(communities_by_id[cid].current_stock_kg)
            min_delivery = max(0.0, req.minimum_coverage_target * req_kg - stock_kg)
            lo, hi = bounds[c_idx[cid]]
            bounds[c_idx[cid]] = (max(lo, min_delivery), hi)

    # Objective: minimize total distance-weighted flow to verify feasibility + shortest-path routing
    c_obj = np.zeros(sys.n_base_vars, dtype=np.float64)
    for e_idx, rid in enumerate(net.open_edge_ids):
        dist = float(sys.edge_distances[e_idx])
        c_obj[sys.flow_fwd_index[rid]] = dist
        c_obj[sys.flow_rev_index[rid]] = dist

    res = linprog(
        c=c_obj,
        A_ub=sys.A_ub_phys,
        b_ub=sys.b_ub_phys,
        A_eq=sys.A_eq_flow,
        b_eq=sys.b_eq_flow,
        bounds=bounds,
        method="highs",
    )
    assert res.success, f"Default Zanskar seed should be feasible at alpha=0.60: {res.message}"
    # Closed winter road has no flow variables; parallel bypass only used if primary saturates
    assert res.x[sys.flow_fwd_index["RD_RINAM_ZANGLA_BYPASS"]] >= 0.0
