"""Phase L verification script for the WinterVault Python scientific foundation."""

from __future__ import annotations

import importlib.metadata
import json
import re
import sys
import time
from pathlib import Path

import networkx as nx
import numpy as np
import scipy
from jsonschema import Draft202012Validator
from scipy.optimize import linprog


REPO_ROOT = Path(__file__).resolve().parents[2]
GEMINI_PATH = REPO_ROOT / "GEMINI.md"


def extract_canonical_schema(markdown_path: Path) -> dict:
    """Extract the canonical JSON Schema block from GEMINI.md."""
    text = markdown_path.read_text(encoding="utf-8")
    matches = re.findall(r"```json\s*\n(.*?)\n```", text, flags=re.DOTALL)
    if not matches:
        raise ValueError(f"No ```json``` fenced block found in {markdown_path}")

    for block in matches:
        parsed = json.loads(block)
        if isinstance(parsed, dict) and parsed.get("$id") == "urn:wintervault:contract:0.1":
            return parsed

    raise ValueError(
        f"Canonical schema with $id 'urn:wintervault:contract:0.1' not found in {markdown_path}"
    )


def verify_numpy() -> dict:
    """Verify basic NumPy float64 array and linear algebra operations."""
    a = np.array([[2.0, 1.0], [1.0, 3.0]], dtype=np.float64)
    b = np.array([5.0, 10.0], dtype=np.float64)
    sol = np.linalg.solve(a, b)
    expected = np.array([1.0, 3.0], dtype=np.float64)
    assert np.allclose(sol, expected, atol=1e-12), f"Unexpected NumPy solve: {sol}"

    weights = np.array([0.6, 0.4], dtype=np.float64)
    values = np.array([100.0, 250.0], dtype=np.float64)
    weighted_sum = float(np.dot(weights, values))
    assert abs(weighted_sum - 160.0) < 1e-12, f"Unexpected dot product: {weighted_sum}"

    return {
        "solve_result": [float(v) for v in sol],
        "weighted_dot": weighted_sum,
    }


def verify_networkx() -> dict:
    """Verify NetworkX graph construction and connectivity queries."""
    graph = nx.MultiGraph()
    graph.add_nodes_from(["W1", "J1", "C1", "C2", "C3_ISOLATED"])
    graph.add_edge("W1", "J1", key="R1", capacity_kg=100.0)
    graph.add_edge("J1", "C1", key="R2", capacity_kg=60.0)
    graph.add_edge("J1", "C2", key="R3", capacity_kg=40.0)

    reachable = sorted(nx.node_connected_component(graph, "W1"))
    assert reachable == ["C1", "C2", "J1", "W1"], f"Unexpected reachable set: {reachable}"
    assert nx.has_path(graph, "W1", "C1")
    assert nx.has_path(graph, "W1", "C2")
    assert not nx.has_path(graph, "W1", "C3_ISOLATED")

    path_w1_c2 = nx.shortest_path(graph, "W1", "C2")
    assert path_w1_c2 == ["W1", "J1", "C2"], f"Unexpected path: {path_w1_c2}"

    return {
        "node_count": graph.number_of_nodes(),
        "edge_count": graph.number_of_edges(),
        "reachable_from_W1": reachable,
        "unreachable": ["C3_ISOLATED"],
        "shortest_path_W1_to_C2": path_w1_c2,
    }


def verify_highs_lp() -> dict:
    """Solve known-answer LP: max 3x + 2y s.t. x+y<=4, x<=2, x>=0, y>=0."""
    t0 = time.perf_counter()
    res = linprog(
        c=[-3.0, -2.0],
        A_ub=[[1.0, 1.0], [1.0, 0.0]],
        b_ub=[4.0, 2.0],
        bounds=[(0.0, None), (0.0, None)],
        method="highs",
    )
    runtime_ms = (time.perf_counter() - t0) * 1000.0

    assert res.success, f"HiGHS LP failed: status={res.status}, message={res.message}"
    x_val = float(res.x[0])
    y_val = float(res.x[1])
    obj_val = float(-res.fun)

    assert abs(x_val - 2.0) < 1e-8, f"Expected x=2.0, got {x_val}"
    assert abs(y_val - 2.0) < 1e-8, f"Expected y=2.0, got {y_val}"
    assert abs(obj_val - 10.0) < 1e-8, f"Expected obj=10.0, got {obj_val}"

    return {
        "success": bool(res.success),
        "status": int(res.status),
        "message": str(res.message),
        "x": x_val,
        "y": y_val,
        "objective": obj_val,
        "runtime_ms": round(runtime_ms, 3),
    }


def verify_json_schema() -> dict:
    """Extract canonical GEMINI.md schema, validate via Draft 2020-12, confirm v0.1."""
    schema = extract_canonical_schema(GEMINI_PATH)
    Draft202012Validator.check_schema(schema)

    schema_id = schema.get("$id")
    meta_schema = schema.get("$schema")
    defs = schema.get("$defs", {})
    req_version = defs.get("OptimizationRequest", {}).get("properties", {}).get("schema_version", {}).get("const")
    res_version = defs.get("OptimizationResult", {}).get("properties", {}).get("schema_version", {}).get("const")

    assert schema_id == "urn:wintervault:contract:0.1", f"Unexpected $id: {schema_id}"
    assert req_version == "0.1", f"Unexpected OptimizationRequest schema_version: {req_version}"
    assert res_version == "0.1", f"Unexpected OptimizationResult schema_version: {res_version}"

    return {
        "schema_path": str(GEMINI_PATH.relative_to(REPO_ROOT)),
        "meta_schema": meta_schema,
        "schema_id": schema_id,
        "defs_count": len(defs),
        "request_schema_version_const": req_version,
        "result_schema_version_const": res_version,
    }


def main() -> int:
    versions = {
        "python": sys.version.split()[0],
        "python_executable": sys.executable,
        "numpy": np.__version__,
        "scipy": scipy.__version__,
        "networkx": nx.__version__,
        "jsonschema": importlib.metadata.version("jsonschema"),
    }

    numpy_result = verify_numpy()
    networkx_result = verify_networkx()
    lp_result = verify_highs_lp()
    schema_result = verify_json_schema()

    report = {
        "status": "PASS",
        "versions": versions,
        "numpy": numpy_result,
        "networkx": networkx_result,
        "highs_lp": lp_result,
        "json_schema": schema_result,
    }
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(json.dumps({"status": "FAIL", "error": f"{type(exc).__name__}: {exc}"}, indent=2), file=sys.stderr)
        raise SystemExit(1)
