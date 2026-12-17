"""Phase L Python Draft 2020-12 structural validation probe against GEMINI.md."""

from __future__ import annotations

import datetime as dt
import importlib.metadata
import json
import re
import sys
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry
from referencing.jsonschema import DRAFT202012


PROBE_ROOT = Path(__file__).resolve().parent
REPO_ROOT = PROBE_ROOT.parents[2]
GEMINI_PATH = REPO_ROOT / "GEMINI.md"
CASES_PATH = PROBE_ROOT / "test_cases.json"

# RFC 3339 date-time pattern aligned with ajv-formats full mode:
# YYYY-MM-DD[T|t]HH:MM:SS(.fraction)?(Z|z|[+-]HH:MM)
RFC3339_DATETIME_RE = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(\.\d+)?([Zz]|([+-])(\d{2}):(\d{2}))$"
)


def is_valid_rfc3339_datetime(value: object) -> bool:
    """Validate RFC 3339 date-time strings compatibly with ajv-formats."""
    if not isinstance(value, str):
        return True

    match = RFC3339_DATETIME_RE.match(value)
    if not match:
        return False

    year, month, day = int(match.group(1)), int(match.group(2)), int(match.group(3))
    hour, minute, second = int(match.group(4)), int(match.group(5)), int(match.group(6))

    try:
        dt.date(year, month, day)
    except ValueError:
        return False

    if not (0 <= hour <= 23 and 0 <= minute <= 59 and 0 <= second <= 60):
        return False

    tz_sign = match.group(9)
    if tz_sign is not None:
        tz_hour, tz_min = int(match.group(10)), int(match.group(11))
        if not (0 <= tz_hour <= 23 and 0 <= tz_min <= 59):
            return False

    return True


def build_compatible_format_checker() -> FormatChecker:
    """Create a FormatChecker preserving Draft 2020-12 checks plus explicit date-time."""
    checker = FormatChecker()
    for fmt_name, func in Draft202012Validator.FORMAT_CHECKER.checkers.items():
        checker.checks(fmt_name)(func)
    checker.checks("date-time")(is_valid_rfc3339_datetime)
    return checker


def extract_canonical_schema(markdown_path: Path) -> dict:
    """Extract the canonical JSON Schema block directly from GEMINI.md."""
    text = markdown_path.read_text(encoding="utf-8")
    matches = re.findall(r"```json\s*\r?\n(.*?)\r?\n```", text, flags=re.DOTALL)
    if not matches:
        raise ValueError(f"No ```json``` fenced block found in {markdown_path}")

    for block in matches:
        parsed = json.loads(block)
        if isinstance(parsed, dict) and parsed.get("$id") == "urn:wintervault:contract:0.1":
            return parsed

    raise ValueError(
        f"Canonical schema with $id 'urn:wintervault:contract:0.1' not found in {markdown_path}"
    )


def main() -> int:
    schema = extract_canonical_schema(GEMINI_PATH)
    Draft202012Validator.check_schema(schema)

    format_checker = build_compatible_format_checker()
    resource = DRAFT202012.create_resource(schema)
    registry = Registry().with_resource(schema["$id"], resource)

    root_validator = Draft202012Validator(
        schema,
        registry=registry,
        format_checker=format_checker,
    )
    request_validator = Draft202012Validator(
        {"$ref": "urn:wintervault:contract:0.1#/$defs/OptimizationRequest"},
        registry=registry,
        format_checker=format_checker,
    )

    test_cases = json.loads(CASES_PATH.read_text(encoding="utf-8"))["cases"]
    results = []
    mismatches = 0

    for case in test_cases:
        payload = case["payload"]
        root_errors = sorted(root_validator.iter_errors(payload), key=lambda e: list(e.path))
        req_errors = sorted(request_validator.iter_errors(payload), key=lambda e: list(e.path))

        root_valid = len(root_errors) == 0
        request_valid = len(req_errors) == 0

        if root_valid != request_valid or root_valid != case["expected_valid"]:
            mismatches += 1

        results.append(
            {
                "name": case["name"],
                "category": case["category"],
                "expected_valid": case["expected_valid"],
                "root_valid": root_valid,
                "request_valid": request_valid,
                "errors": [
                    {
                        "instancePath": "/" + "/".join(str(p) for p in err.path) if err.path else "/",
                        "validator": err.validator,
                        "message": err.message,
                    }
                    for err in req_errors[:5]
                ],
            }
        )

    output = {
        "validator": "python-jsonschema-2020-12",
        "versions": {
            "python": sys.version.split()[0],
            "jsonschema": importlib.metadata.version("jsonschema"),
            "referencing": importlib.metadata.version("referencing"),
        },
        "schema": {
            "source": "GEMINI.md",
            "id": schema.get("$id"),
            "meta_schema": schema.get("$schema"),
            "defs_count": len(schema.get("$defs", {})),
            "format_validation": "explicit RFC 3339 date-time FormatChecker",
        },
        "total_cases": len(results),
        "mismatches": mismatches,
        "status": "PASS" if mismatches == 0 else "FAIL",
        "results": results,
    }
    print(json.dumps(output, indent=2))
    return 0 if mismatches == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
