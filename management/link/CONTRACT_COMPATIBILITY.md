# WinterVault — Cross-Language Contract Compatibility Report

Date: 2026-12-17 (IST) | Engineer: Daksh | Branch: `link/contract-compatibility` | Blueprint: `0.1 (FROZEN)` | Phase L: `IN PROGRESS` | Architect Gate: **LOCKED**

> **Verdict:** **PASS** — Both Python `3.12.10` (`jsonschema` `4.26.0`, `Draft202012Validator`) and Node.js `v26.15.0` / TypeScript `7.0.2` (`ajv` `8.20.0`, `Ajv2020` + `ajv-formats` `3.0.1`) compile the canonical `GEMINI.md` JSON Schema (`urn:wintervault:contract:0.1`) directly without maintaining an independent schema copy, and agree `100%` (`10/10` test cases, `0` mismatches) across valid, structurally invalid, format-invalid, and semantic-boundary demonstration payloads.

---

## 1. Environment & Pinned Dependency Versions

### Python Runtime (Reused `.venv`, Unmodified)
| Component | Exact Observed Version | Source / Notes |
|---|---|---|
| Python | `3.12.10` | Existing `.\.venv\Scripts\python.exe` (reused without reinstallation) |
| `jsonschema` | `4.26.0` | Installed in `.venv` |
| `referencing` | `0.37.0` | Transitive dependency in `.venv` used for `$id`/`$defs` registry resolution |

### Node.js / TypeScript Probe (`tools/link/contract-probe/`)
| Component | Exact Pinned Version | Notes |
|---|---|---|
| Node.js | `v26.15.0` | System runtime |
| `npm` | `11.21.3` | Lockfile retained at `tools/link/contract-probe/package-lock.json` |
| `ajv` | `8.20.0` | Exact pin (`ajv/dist/2020` for Draft 2020-12) |
| `ajv-formats` | `3.0.1` | Exact pin (`mode: "full"`, `formats: ["date-time"]`) |
| `typescript` | `7.0.2` | Exact pin (`tsc -p tsconfig.json`) |
| `@types/node` | `26.6.12` | Exact pin (`"types": ["node"]` in `tsconfig.json`) |

---

## 2. Schema Compilation & Explicit Format Compatibility

- **Single Canonical Source:** Both [`tools/link/contract-probe/src/smoke.ts`](../../tools/link/contract-probe/src/smoke.ts) and [`tools/link/contract-probe/verify_python.py`](../../tools/link/contract-probe/verify_python.py) extract the ` ```json ` fenced block with `"$id": "urn:wintervault:contract:0.1"` directly from [`GEMINI.md`](../../GEMINI.md) at runtime (`$schema: https://json-schema.org/draft/2020-12/schema`, `12` `$defs`). No separate schema copy is stored.
- **Ajv Draft 2020-12 Configuration (`smoke.ts`):**
  - Instantiates `Ajv2020({ strict: true, allErrors: true, validateFormats: true })`.
  - Explicitly registers `addFormats(ajv, { mode: "full", formats: ["date-time"] })`.
  - Compiles the root schema (`oneOf` over `OptimizationRequest` and `OptimizationResult`) and resolves `urn:wintervault:contract:0.1#/$defs/OptimizationRequest`.
- **Python Draft 2020-12 Configuration (`verify_python.py`):**
  - Runs `Draft202012Validator.check_schema(schema)` (passes cleanly).
  - **Observed compatibility nuance:** In the unmodified `.venv` (`jsonschema==4.26.0` without optional `rfc3339-validator`), `Draft202012Validator.FORMAT_CHECKER.checkers.get("date-time")` is `None`. To enforce compatible `format: "date-time"` validation without mutating `.venv`, `verify_python.py` constructs a dedicated `FormatChecker`, copies existing Draft 2020-12 checkers, and explicitly registers an RFC 3339 `date-time` validator aligned with `ajv-formats` full mode (`YYYY-MM-DD[T|t]HH:MM:SS(.fraction)?(Z|z|[+-]HH:MM)` with calendar-date, time, and offset bounds checks).
  - **WP03 note:** When implementing production validation in `tools/engine/validation.py`, either retain an explicit `date-time` checker/Pydantic `AwareDatetime` plus the stricter `DATA_CONTRACTS.md` UTC (`Z` / `+00:00`) rule, or include `rfc3339-validator` in production dependencies if relying on `jsonschema` built-in format checkers.
- **TypeScript 7.0.2 Configuration Note:** TypeScript `7.0.2` removed `moduleResolution: "node10"` (`TS5108`) and defaults `types` to empty unless explicitly listed. [`tools/link/contract-probe/tsconfig.json`](../../tools/link/contract-probe/tsconfig.json) uses `"module": "nodenext"`, `"moduleResolution": "nodenext"`, `"types": ["node"]`, and `"strict": true`.

---

## 3. Commands Executed

1. Verify environment & Git state:
   ```powershell
   git status
   git branch --show-current
   node -v
   npm -v
   Test-Path .venv\Scripts\python.exe
   ```
   Observed: branch `link/contract-compatibility`, clean working tree, `v26.15.0`, `11.21.3`, `True`.

2. Install pinned dependencies inside `tools/link/contract-probe/`:
   ```powershell
   Set-Location d:\Projects\WinterVault\tools\link\contract-probe
   npm install --save-exact ajv ajv-formats typescript @types/node
   ```
   Observed exit code: `0` (`added 10 packages`, `0 vulnerabilities`, `package-lock.json` created).

3. Compile TypeScript & run Ajv Draft 2020-12 smoke test:
   ```powershell
   Set-Location d:\Projects\WinterVault\tools\link\contract-probe
   npm run verify
   ```
   Observed exit code: `0` (`tsc -p tsconfig.json` succeeded; `node dist/smoke.js` output `"status": "PASS"`, `10/10` cases, `0` mismatches).

4. Run Python Draft 2020-12 validator:
   ```powershell
   .\.venv\Scripts\python.exe tools\link\contract-probe\verify_python.py
   ```
   Observed exit code: `0` (`"status": "PASS"`, `10/10` cases, `0` mismatches).

5. Run cross-language parity runner:
   ```powershell
   .\.venv\Scripts\python.exe tools\link\contract-probe\verify_cross_language.py
   ```
   Observed exit code: `0` (`"status": "PASS"`, `"total_cases": 10`, `"all_agree": true`).

---

## 4. Cross-Language Validation Results (`10/10` Agreement)

All payloads in [`tools/link/contract-probe/test_cases.json`](../../tools/link/contract-probe/test_cases.json) were evaluated against both the root `GEMINI.md` `oneOf` schema and `#/$defs/OptimizationRequest` in both engines:

| Test Case | Category | Expected Valid | Ajv `2020-12` | Python `2020-12` | Agree | Observed Failure Path / Keyword |
|---|---|---:|---:|---:|---:|---|
| `valid_minimal_optimization_request` | `valid` | `true` | `true` | `true` | Yes | — |
| `invalid_missing_required_field` | `invalid_structural` | `false` | `false` | `false` | Yes | `/` (`required`: `available_stock_kg`) |
| `invalid_schema_version` | `invalid_structural` | `false` | `false` | `false` | Yes | `/schema_version` (`const`: `"0.1"`) |
| `invalid_negative_inventory` | `invalid_structural` | `false` | `false` | `false` | Yes | `/available_stock_kg` (`minimum`: `0`) |
| `invalid_identifier` | `invalid_structural` | `false` | `false` | `false` | Yes | `/warehouse_id` (`pattern`: `^[A-Za-z0-9_-]{1,64}$`) |
| `invalid_unknown_property` | `invalid_structural` | `false` | `false` | `false` | Yes | `/` (`additionalProperties`) |
| `invalid_field_type` | `invalid_structural` | `false` | `false` | `false` | Yes | `/dispatch_window_days` (`type`: `integer`) |
| `invalid_missing_warehouse_operational_source` | `invalid_structural` | `false` | `false` | `false` | Yes | `/` (`required`: `warehouse_operational_source`) |
| `invalid_date_time_format` | `invalid_format` | `false` | `false` | `false` | Yes | `/warehouse_operational_source/as_of` (`format`: `date-time`) |
| `structurally_valid_semantically_invalid` | `semantic_boundary_demo` | `true` | `true` | `true` | Yes | — (passes schema; semantic rules deferred to WP03) |

---

## 5. Structural JSON Schema vs. Cross-Record Semantic Validation Boundary

As required by `GEMINI.md` and `architecture/DATA_CONTRACTS.md`, this Phase L probe verifies **structural JSON Schema `0.1` compatibility only**. Production semantic validation (`tools/engine/validation.py`), canonical `input_sha256` hashing, and generated Pydantic/TypeScript models remain deferred to Architect (`WP03`) after the Architect gate opens.

- **Enforced by JSON Schema `0.1` (both Ajv and `jsonschema`):** object shapes, `additionalProperties: false`, required properties (including `warehouse_operational_source`), `schema_version` `const: "0.1"`, identifier regex `^[A-Za-z0-9_-]{1,64}$`, numeric bounds and types, array cardinality bounds, `Source.kind` enum, and `date-time` format on `Source.as_of`.
- **Deferred to WP03 (`tools/engine/validation.py`):** disjoint node IDs (`warehouse_id`, `junction_ids`, `communities[].id`), unique IDs across roads/scenarios/baseline allocations, road endpoint existence and `from_id != to_id`, `isolation_days_by_community` exact community key coverage and `<= planning_horizon_days`, scenario weights summing to `1.0` within `1e-8`, valid `post_dispatch_closed_road_ids`, non-zero total `(community, scenario)` demand, `current_stock_kg <= storage_capacity_kg`, strict UTC (`Z` or `+00:00`) enforcement on `Source.as_of`, `NaN`/`Infinity` rejection on HTTP JSON parse, and `baseline_allocations` coverage/feasibility.
- **Verified Boundary Example:** `structurally_valid_semantically_invalid` intentionally sets scenario weight to `0.5`, road `from_id` to `"UNKNOWN_NODE"`, and `current_stock_kg > storage_capacity_kg`. Both Ajv and Python `jsonschema` return `valid: true`, confirming identical structural boundaries.

---

## 6. Reproduction Instructions

From the repository root on Windows PowerShell (reusing the existing `.venv`):

```powershell
Set-Location tools\link\contract-probe
npm ci
npm run verify
Set-Location ..\..\..
.\.venv\Scripts\python.exe tools\link\contract-probe\verify_python.py
.\.venv\Scripts\python.exe tools\link\contract-probe\verify_cross_language.py
```

---

## 7. Remaining Blockers

- **Contract compatibility scope (`link/contract-compatibility`):** None.
- **Project-wide Phase L checks (outside this package scope, per `management/LINK_REPORT.md` & `task_plan.md`):** Docker Desktop (`linux/amd64`) + `public.ecr.aws/lambda/python:3.12` container smoke test, AWS CLI v2 / AWS SAM CLI (`sam local invoke`), authorized AWS account/region/concurrency/budget checks, and owner-approved cloud smoke deployment remain pending before unlocking the Architect implementation gate.
