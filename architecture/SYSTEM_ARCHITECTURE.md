# System architecture — A.N.T.
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; package-specific readiness gates active (`PROC-001`: `WP03` authorized; local packages gated by dependencies, interfaces, and relevant Link checks; AWS deployment locked pending AWS Link & owner authorization).

```mermaid
flowchart LR
  U[React UI on Amplify] --> A[API Gateway HTTP API]
  A --> H[Lambda Python 3.12 Container]
  H --> V[Validate request]
  V --> G[Deterministic graph tools]
  G --> O[HiGHS optimization -> RawSolution]
  G --> B[Baselines -> RawSolution]
  O --> E[Independent evaluator -> Verified Plan]
  B --> E
  E --> H
  H --> S[S3 weather cache with fallback]
  H --> W[Weather adapter]
  W --> M[Open-Meteo]
  H --> C[CloudWatch]
```

Architecture layer is this directory (`architecture/`). Navigation layer is System Pilot and human planning, plus ordinary orchestration in `backend/`; tools layer is deterministic Python in `tools/`. No AI in the decision path. Each tool accepts validated typed data, returns explicit outputs, and avoids I/O except dedicated adapters in `tools/data/` and `backend/`. No import-time cloud calls.

## Code layout (package-specific readiness gates per `management/WORK_PACKAGES.md`)
- `contracts/`: generated JSON Schema (`0.1`), Pydantic/TypeScript models, and shared valid/invalid/edge fixtures derived from `GEMINI.md` and `API_CONTRACT.md` (`WP03` authorized via `PROC-001`).
- `tools/link/`: post-approval isolated handshake scripts only during Phase L (`Link`).
- `tools/engine/`: pure, locally testable Python modules (`validation.py`, `graph.py` including `DispatchNetwork`/`PhysicalLPSystem`, `optimizer.py`, `baselines.py`, `evaluator.py`). Zero AWS/HTTP imports.
- `tools/data/`: `seed.py` (network & templates loader), `weather.py` (Open-Meteo adapter + S3 cache/graceful fallback), cleaning scripts; scratch in `.tmp/`.
- `backend/`: Lambda handler, HTTP router, config, S3 weather cache adapter; delegates all validation, solving, and evaluation to `tools/engine/` without duplicating math or metric calculations.
- `frontend/`: React + TS (`src/app/`, `src/services/`, `src/features/scenarios/`, `src/features/maps/`, `src/features/results/`).
- `datasets/`: small licensed prepared Zanskar data + provenance manifests; bundled in Lambda image with optional S3 override; no private data.
- `infrastructure/`: SAM template (`template.yaml`), `Dockerfile` (`linux/amd64` via ECR), and deploy/rollback docs.
- `tests/`: `tests/unit/` (per-module unit tests) and `tests/integration/` (end-to-end & benchmark harness).

## Data flow
Load `NetworkSeed` (`GET /v1/network`) and `Scenario[]` templates (`GET /v1/scenario/templates`); fetch weather independently (`GET /v1/weather` with S3 cache + graceful fallback); assemble immutable `OptimizationRequest` snapshot (including `warehouse_operational_source`) in browser; validate structural schema (`0.1`) and semantic rules (`validation.py`) and hash `input_sha256`; build `DispatchNetwork` and `PhysicalLPSystem` (`graph.py`).

For `POST /v1/optimize`, all LP calls (up to 10 LPs) share a single `10.0s` monotonic deadline (never restarted per stage):
1. If `baseline_allocations` is non-null, validate its physical feasibility first via `validate_and_solve_operator_raw` (`baselines.py`, returning `422 INVALID_INPUT` on infeasibility even if `minimum_coverage_target` is also infeasible).
2. Solve 3-stage lexicographic LP + diagnostic LP if infeasible (`optimizer.py`) returning `RawSolveOutcome` (`RawSolution` without computing `Plan` metrics).
3. Generate & project remaining iterative water-filling baselines (`baselines.py`) returning `RawSolution`s.
4. Call `evaluator.py` (`materialize_and_verify_plan`) to apply clamping/netting/flow omission (`1e-7 kg`), compute all `Plan` metrics once, and verify physical feasibility, hard $\alpha$, and objective consistency on every final serialized `Plan`. If verification fails, return explicit `OptimizationResult` `status="error"`.
5. Return `OptimizationResult`. Weather failure never blocks manual optimization. No plan updates physical stock.

For `POST /v1/simulate`, validate `SimulateRequest`, solve operator flow LP (`baselines.py`), materialize & verify `Plan` via `evaluator.py` (`check_alpha=False`), returning `200` (`Plan`), `422 INVALID_INPUT` if physically infeasible, `503 SOLVER_TIMEOUT` on bounded solver timeout, or `500 INTERNAL_ERROR` on unhandled failure.

## P0 AWS stack vs deferred services (ADR 006 & ADR 008)
- **P0 stack:** React/TypeScript/Vite, Tailwind, MapLibre and Recharts; Python 3.12, Pydantic v2, SciPy (HiGHS), NumPy, NetworkX, boto3; AWS Lambda Python 3.12 container (`linux/amd64`), API Gateway HTTP API (v2), ECR, AWS SAM, Amplify Hosting, CloudWatch, and S3 weather cache with graceful fallback. Pin versions at Link.
- **Deferred (out of P0 scope):** DynamoDB, EventBridge, SQS, Claude API, and Amazon Bedrock are deferred and disabled in P0.
