"""Deterministically extract canonical JSON Schema 0.1 from GEMINI.md.

Usage:
    python contracts/scripts/generate_schema.py
    python contracts/scripts/generate_schema.py --check
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from jsonschema import Draft202012Validator


REPO_ROOT = Path(__file__).resolve().parents[2]
GEMINI_PATH = REPO_ROOT / "GEMINI.md"
OUTPUT_SCHEMA_PATH = REPO_ROOT / "contracts" / "schema" / "wintervault.0.1.schema.json"
CANONICAL_SCHEMA_ID = "urn:wintervault:contract:0.1"


def extract_canonical_schema(gemini_path: Path = GEMINI_PATH) -> dict:
    """Extract the canonical 0.1 JSON Schema object from GEMINI.md."""
    text = gemini_path.read_text(encoding="utf-8")
    blocks = re.findall(r"```json\s*\r?\n(.*?)\r?\n```", text, flags=re.DOTALL)
    if not blocks:
        raise ValueError(f"No ```json``` fenced block found in {gemini_path}")

    for block in blocks:
        parsed = json.loads(block)
        if isinstance(parsed, dict) and parsed.get("$id") == CANONICAL_SCHEMA_ID:
            Draft202012Validator.check_schema(parsed)
            return parsed

    raise ValueError(
        f"Canonical schema with $id {CANONICAL_SCHEMA_ID!r} not found in {gemini_path}"
    )


def serialize_schema(schema: dict) -> str:
    """Serialize schema deterministically with LF line endings and trailing newline."""
    return json.dumps(schema, indent=2, ensure_ascii=False) + "\n"


def generate_schema(
    gemini_path: Path = GEMINI_PATH,
    output_path: Path = OUTPUT_SCHEMA_PATH,
    *,
    check_only: bool = False,
) -> bool:
    """Generate or verify the schema artifact. Returns True when in sync (or written)."""
    schema = extract_canonical_schema(gemini_path)
    expected_text = serialize_schema(schema)

    if check_only:
        if not output_path.exists():
            return False
        actual_text = output_path.read_text(encoding="utf-8")
        return actual_text == expected_text

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(expected_text)
    return True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Generate or check contracts/schema/wintervault.0.1.schema.json from GEMINI.md."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Check whether the generated schema matches GEMINI.md without writing.",
    )
    args = parser.parse_args(argv)

    ok = generate_schema(check_only=args.check)
    if args.check:
        if not ok:
            print(
                f"DRIFT DETECTED: {OUTPUT_SCHEMA_PATH} does not match {GEMINI_PATH}. "
                "Run `python contracts/scripts/generate_schema.py` to regenerate.",
                file=sys.stderr,
            )
            return 1
        print(f"OK: {OUTPUT_SCHEMA_PATH} matches {GEMINI_PATH} ({CANONICAL_SCHEMA_ID}).")
        return 0

    print(f"Wrote {OUTPUT_SCHEMA_PATH} from {GEMINI_PATH} ({CANONICAL_SCHEMA_ID}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
