"""Canonical JSON Schema 0.1 loading and Draft 2020-12 structural validation utilities."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

import rfc3339_validator
from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry
from referencing.jsonschema import DRAFT202012


CONTRACTS_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = CONTRACTS_DIR.parent
CANONICAL_SCHEMA_PATH = CONTRACTS_DIR / "schema" / "wintervault.0.1.schema.json"
CANONICAL_SCHEMA_ID = "urn:wintervault:contract:0.1"


def build_format_checker() -> FormatChecker:
    """Create a Draft 2020-12 FormatChecker with rfc3339-validator date-time support."""
    checker = FormatChecker()
    for fmt_name, func in Draft202012Validator.FORMAT_CHECKER.checkers.items():
        checker.checks(fmt_name)(func)

    @checker.checks("date-time")
    def _check_date_time(value: object) -> bool:
        if not isinstance(value, str):
            return True
        return bool(rfc3339_validator.validate_rfc3339(value))

    return checker


@lru_cache(maxsize=1)
def load_canonical_schema(schema_path: Path = CANONICAL_SCHEMA_PATH) -> dict[str, Any]:
    """Load the generated canonical JSON Schema 0.1 artifact."""
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return schema


def get_schema_validator(def_name: str | None = None) -> Draft202012Validator:
    """Return a Draft 2020-12 validator for the root schema or a named $defs entry."""
    schema = load_canonical_schema()
    resource = DRAFT202012.create_resource(schema)
    registry = Registry().with_resource(CANONICAL_SCHEMA_ID, resource)
    target: dict[str, Any] = (
        schema if def_name is None else {"$ref": f"{CANONICAL_SCHEMA_ID}#/$defs/{def_name}"}
    )
    return Draft202012Validator(
        target,
        registry=registry,
        format_checker=build_format_checker(),
    )


def format_json_pointer(path_segments: list[str | int] | tuple[str | int, ...]) -> str:
    """Convert jsonschema error path segments into a JSON Pointer string."""
    if not path_segments:
        return "/"
    escaped = [str(seg).replace("~", "~0").replace("/", "~1") for seg in path_segments]
    return "/" + "/".join(escaped)


def iter_schema_errors(payload: Any, def_name: str | None = None) -> list[tuple[str, str]]:
    """Validate payload structurally against the canonical JSON Schema 0.1 artifact."""
    validator = get_schema_validator(def_name=def_name)
    errors = sorted(
        validator.iter_errors(payload),
        key=lambda err: (list(err.path), err.message),
    )
    return [(format_json_pointer(list(err.path)), err.message) for err in errors]
