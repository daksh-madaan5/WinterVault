# HTTP API contract
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; canonical payload schema: `../GEMINI.md` (`0.1`).

JSON UTF-8, ISO 8601 UTC timestamps, `schema_version` pinned to `"0.1"`. Resource routes live under base `/v1`; `/health` is mounted at root (`/health`).

## Envelopes and error format
- Normal JSON response: `{ "data": <payload>, "request_id": "<string>" }`
- Error JSON response: `{ "error": { "code": "<ERROR_CODE>", "message": "<string>", "details": [{ "path": "<string>", "reason": "<string>" }] }, "request_id": "<string>" }` (no stack traces or secrets).
- Standard error codes:
  - `400` -> `MALFORMED_JSON` (unparseable JSON or `NaN`/`Infinity`)
  - `401` -> `UNAUTHORIZED` (if auth enabled in P1)
  - `403` -> `FORBIDDEN` (if auth enabled in P1)
  - `404` -> `NOT_FOUND` (unknown route or disabled P1 endpoint)
  - `413` -> `PAYLOAD_TOO_LARGE` (request body > `128 KiB`)
  - `422` -> `INVALID_INPUT` (schema, semantic, missing/invalid `warehouse_operational_source`, or infeasible operator-allocation failure)
  - `429` -> `RATE_LIMITED`
  - `500` -> `INTERNAL_ERROR` (unhandled internal failure)
  - `503` -> `SOLVER_TIMEOUT` (bounded deterministic solver timeout on `POST /v1/simulate`; distinct from `504 GATEWAY_TIMEOUT`)
  - `503` -> `SERVICE_UNAVAILABLE` (transient upstream/dependency failure with no fallback)
  - `504` -> `GATEWAY_TIMEOUT` (API Gateway 29s timeout; infrastructure/transport failure)

## Endpoints

| Route | Auth (P0) | Request | Success response (`200` wrapped in `{data, request_id}`) | Notes / failures |
|---|---|---|---|---|
| `GET /health` | Public | none | `{ "status": "ok", "schema_version": "0.1", "solver_version": "<string>" }` | Root path (not `/v1/health`) |
| `GET /v1/network` | Public | none | `NetworkSeed` (`DATA_CONTRACTS.md`: `warehouse`, `junctions`, `communities`, `roads`, `defaults` with `warehouse_operational_source`) | Read-only seed; `Cache-Control: public, max-age=300` |
| `GET /v1/weather` | Public | none | `WeatherResource` (`DATA_CONTRACTS.md`) | Always `200` (with `status: "stale"` or `"unavailable"` if Open-Meteo fails) |
| `GET /v1/scenario/templates` | Public | none | `Scenario[]` (`GEMINI.md` shape) matching network IDs | Read-only seeded templates |
| `POST /v1/optimize` | Public (ephemeral) | `OptimizationRequest` (includes required `warehouse_operational_source`) | `OptimizationResult` (includes `plan`, `baselines`, `maximum_feasible_minimum_coverage`, `warnings`, `input_sha256`, `runtime_ms`) | `200` for bounded `optimal`, `infeasible`, `timeout`, and `error` outcomes; `422` on invalid input or infeasible `baseline_allocations`; `500` on unhandled internal failure; `Cache-Control: no-store` |
| `POST /v1/simulate` | Public (ephemeral) | `SimulateRequest`: `{ "request": OptimizationRequest, "allocations": Allocation[] }` (`additionalProperties: false`, both keys required) | `Plan` with `strategy: "operator"` | `allocations` field is authoritative (`request.baseline_allocations` ignored); `422 INVALID_INPUT` if invalid or physically infeasible; `503 SOLVER_TIMEOUT` on bounded solver timeout; `500 INTERNAL_ERROR` on unhandled failure; `200` even if `minimum_coverage_ratio < minimum_coverage_target`; `Cache-Control: no-store` |
| `GET /v1/plans/{id}` | P1 (Deferred) | run ID | Persisted `OptimizationResult` | **Disabled in P0** (returns `404 NOT_FOUND`) |
| `GET /v1/plans/{id}/export` | P1 (Deferred) | run ID | Raw CSV (`text/csv`) | **Disabled in P0** (`404 NOT_FOUND`). P0 browser exports CSV client-side |

Diagnostics (`maximum_feasible_minimum_coverage`) and baseline comparisons (`baselines[]`) are returned directly inside `POST /v1/optimize` (`OptimizationResult`), requiring no separate diagnostic or baseline endpoints.

## Timeout, retry, and access rules
- **Timeouts:** Solver budget <= `10s` (single shared monotonic deadline across up to 10 LP calls; never restarted per stage, and never starts a new stage if remaining budget has expired); Lambda timeout `25s`; API Gateway integration timeout `29s`; client fetch timeout `28–30s`.
  - Bounded `POST /v1/optimize` solver timeout returns HTTP `200` with `status: "timeout", plan: null, baselines: [], maximum_feasible_minimum_coverage: null`.
  - Bounded `POST /v1/simulate` solver timeout returns HTTP `503` with `error.code: "SOLVER_TIMEOUT"` (distinct from infrastructure `504 GATEWAY_TIMEOUT`).
  - Transport timeout (`504`/abort) is an explicit error; UI must not claim completion.
- **Retries:** Client NEVER automatically retries `400`, `401`, `403`, `404`, `413`, `422`, `200 status="infeasible"`, `200 status="timeout"`, `200 status="error"`, or `503 SOLVER_TIMEOUT` (deterministic solver timeouts must not be auto-retried). Client MAY retry read-only `GET` endpoints and transient transport/infrastructure errors (`429`, `502`, `503 SERVICE_UNAVAILABLE`, `504`, or network drops) at most 2 times with bounded exponential backoff (e.g., 500 ms, 1500 ms), disabling duplicate manual submits while in flight.
- **Public judge mode:** Read-only seed, ephemeral runs, `128 KiB` body cap, API Gateway rate/burst throttling, restricted CORS to approved Amplify origin + local dev origin (CORS is not authentication). No shared mutable inventory and no authentication requirement in P0.

## Frozen module interface: API orchestration (`WP07`)
- **Module:** `backend/handler.py`, `backend/router.py`, `backend/config.py`
- **Signature:** `lambda_handler(event: dict, context: Any) -> dict` and framework-agnostic `dispatch_request(method: str, path: str, body_bytes: bytes, request_id: str) -> HttpResponse`
- **Dependencies:** `tools/engine/validation.py`, `graph.py`, `optimizer.py`, `baselines.py`, `evaluator.py`, `tools/data/weather.py`, `tools/data/seed.py`. Zero duplicated solver, metric, or validation math in `backend/`.
- **Tests:** `tests/unit/test_api.py` (using mocked `tools/data/weather.py` and real local solver against `contracts/fixtures/`).

## Integration gate & fixtures specification (`contracts/fixtures/`)
Under Blueprint `0.1` and Process Amendment `PROC-001` (`WP03` authorized after Python scientific and cross-language JSON Schema verification), generate shared Pydantic/TypeScript models and canonical fixtures in `contracts/` from `GEMINI.md` (`0.1`) and this API contract:
- `contracts/fixtures/` must include: valid `optimal` (with and without `baseline_allocations`), `infeasible` (with `maximum_feasible_minimum_coverage`), `timeout` (`200` for `/optimize` and `503 SOLVER_TIMEOUT` for `/simulate`), `simulate` (`200`), `422` invalid payloads (including missing/invalid `warehouse_operational_source` and infeasible operator allocations), plus tiny-scale, large-scale, zero-objective, and known-answer regression fixtures.
- Backend (Python Pydantic / JSON Schema Draft 2020-12) and frontend (TypeScript) must validate against the exact same fixture suite.
