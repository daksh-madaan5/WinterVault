"""Cross-language parity runner comparing Python jsonschema and Node/TS Ajv 2020-12."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path


PROBE_ROOT = Path(__file__).resolve().parent


def run_step(cmd: list[str], cwd: Path) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(
        cmd,
        cwd=cwd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"Command failed ({proc.returncode}): {' '.join(cmd)}\n"
            f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
        )
    return proc


def main() -> int:
    tsc_bin = PROBE_ROOT / "node_modules" / ".bin" / ("tsc.cmd" if sys.platform == "win32" else "tsc")
    run_step([str(tsc_bin), "-p", "tsconfig.json"], cwd=PROBE_ROOT)

    node_proc = run_step(["node", "dist/smoke.js"], cwd=PROBE_ROOT)
    py_proc = run_step([sys.executable, "verify_python.py"], cwd=PROBE_ROOT)

    node_report = json.loads(node_proc.stdout)
    py_report = json.loads(py_proc.stdout)

    if node_report["status"] != "PASS" or py_report["status"] != "PASS":
        raise AssertionError("One or more validators reported FAIL status")

    node_by_name = {item["name"]: item for item in node_report["results"]}
    py_by_name = {item["name"]: item for item in py_report["results"]}

    if set(node_by_name.keys()) != set(py_by_name.keys()):
        raise AssertionError("Test case sets differ between Node/TS and Python validators")

    comparisons = []
    for name in node_by_name:
        n_item = node_by_name[name]
        p_item = py_by_name[name]
        agree = (
            n_item["root_valid"] == p_item["root_valid"]
            and n_item["request_valid"] == p_item["request_valid"]
            and n_item["expected_valid"] == p_item["expected_valid"]
        )
        if not agree:
            raise AssertionError(f"Cross-language validation mismatch for '{name}': node={n_item}, python={p_item}")

        comparisons.append(
            {
                "name": name,
                "category": n_item["category"],
                "expected_valid": n_item["expected_valid"],
                "ajv_valid": n_item["request_valid"],
                "python_valid": p_item["request_valid"],
                "agree": agree,
            }
        )

    summary = {
        "status": "PASS",
        "total_cases": len(comparisons),
        "all_agree": all(c["agree"] for c in comparisons),
        "node_versions": node_report["versions"],
        "python_versions": py_report["versions"],
        "comparisons": comparisons,
    }
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
