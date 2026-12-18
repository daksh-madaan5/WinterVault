# WinterVault

**Deterministic Winter Food-Grain Prepositioning Decision-Support Engine for Zanskar**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-AWS%20Amplify-2563eb)](https://main.d3olljn9xw65m8.amplifyapp.com)
[![Contract Version](https://img.shields.io/badge/Schema%20Contract-v0.1-0f766e)](GEMINI.md)
[![Python](https://img.shields.io/badge/Python-3.12-3776ab)](pyproject.toml)
[![Frontend](https://img.shields.io/badge/React%20%2B%20TypeScript-Vite-646cff)](frontend/package.json)

WinterVault helps regional supply officers plan advance food-grain prepositioning before winter road closures isolate mountain communities in the Zanskar region of Ladakh. Given depot inventory, road capacities, community demand, storage limits, and operator-defined isolation scenarios, it computes a feasible, auditable allocation plan using deterministic linear programming (`SciPy HiGHS`) and compares it against baseline allocation heuristics.

> **Live Public Demo:** [https://main.d3olljn9xw65m8.amplifyapp.com](https://main.d3olljn9xw65m8.amplifyapp.com)
>
> *Public demo with seeded data. Scenario changes and optimization runs are ephemeral and are not persisted.*

---

## Table of Contents

- [1. Project Overview](#1-project-overview)
- [2. Key Capabilities & Scope](#2-key-capabilities--scope)
- [3. Demo & Screenshots](#3-demo--screenshots)
- [4. Technology Stack](#4-technology-stack)
- [5. Architecture](#5-architecture)
- [6. Repository Structure](#6-repository-structure)
- [7. Local Development Guide (Clean Machine)](#7-local-development-guide-clean-machine)
- [8. Testing & Verification](#8-testing--verification)
- [9. API Reference](#9-api-reference)
- [10. Production Deployment Architecture](#10-production-deployment-architecture)
- [11. Development Workflow & Contribution Guidelines](#11-development-workflow--contribution-guidelines)
- [12. Documentation Index](#12-documentation-index)

---

## 1. Project Overview

### The Problem
High-altitude valleys such as Zanskar experience prolonged winter isolation when snowfall closes mountain passes and feeder roads. Supply officers must decide **before** road closures how much grain to dispatch from a central warehouse to each community—balancing:
- Available warehouse stock and dispatch-window transport capacity.
- Shared bottleneck corridors and junction capacities across the road network.
- Existing community stock and local storage capacity caps.
- Uncertain isolation durations across multiple winter scenarios.

### What WinterVault Does
WinterVault is a **decision-support prototype** (not an automated dispatch system) that:
1. Models the Zanskar depot, junctions, communities, and undirected roads with explicit source provenance (`historical`, `forecast`, `operator`, `synthetic`, `derived`).
2. Lets an officer configure isolation-day scenarios, scenario planning weights, stock/demand assumptions, and a hard minimum coverage target.
3. Solves a deterministic multi-scenario linear program (`SciPy HiGHS`) that minimizes weighted unmet grain demand while enforcing conservation of flow, storage limits, and equitable minimum coverage across all selected scenarios.
4. Evaluates operator-entered allocations (`/v1/simulate`) and iterative water-filling baselines (`population`, `equal`, `gap`) using the same independent physical evaluator.
5. Surfaces unavoidable shortages, exact infeasibility diagnostics (`maximum_feasible_minimum_coverage`), stale-state locks, and client-side CSV exports.

---

## 2. Key Capabilities & Scope

### Implemented Capabilities (P0)
- **Interactive Zanskar Network & Terrain Map:** MapLibre GL visualization of the warehouse (`WH_PADUM`), junctions, communities, and road capacities with graceful non-WebGL fallback.
- **Scenario Builder & Provenance:** Editable stock, demand, road open/closed status, and seeded scenario templates (`GET /v1/scenario/templates`) with explicit source metadata.
- **Weather Context with Graceful Fallback:** Live Open-Meteo integration (`GET /v1/weather`) backed by an S3 cache in AWS and automatic `stale` / `unavailable` fallback when offline or unconfigured.
- **Deterministic Optimization (`POST /v1/optimize`):** SciPy HiGHS LP solver with NetworkX graph construction, strict input SHA-256 hashing (`input_sha256`), and bounded 10s solver budget.
- **Operator Simulation (`POST /v1/simulate`):** Physical feasibility validation and scenario outcome evaluation for custom operator allocations.
- **Baseline Comparison & Analytics:** Side-by-side Recharts comparisons against `population`, `equal`, and `gap` water-filling baselines.
- **Infeasibility Diagnostics:** Reports `status: "infeasible"` and `maximum_feasible_minimum_coverage` honestly without silently relaxing constraints.
- **Client-Side CSV Export:** Exports verified plans with formula-injection escaping and automatic locking when inputs become stale.
- **Strict Contract Validation:** Shared JSON Schema Draft 2020-12 (`GEMINI.md` `0.1`) enforced by Pydantic v2 (backend) and Ajv (frontend).

### Frozen P0 Scope & Invariants
| Invariant | P0 Specification |
|---|---|
| **Region & Scale** | Representative Zanskar region, **1 warehouse**, **1 grain commodity**, **1–12 communities** |
| **Determinism** | Purely deterministic `SciPy HiGHS` + `NetworkX` math; **no LLM-based allocation or safety certification** |
| **Honest Provenance** | Missing data is unknown (never zero); scenario weights are planning weights, not calibrated probabilities |
| **Read-Only Planning** | No physical dispatch, inventory mutation, or authentication required in P0 |

### Deferred Out of P0 (`WP13`)
- Persistence endpoints (`GET /v1/plans/{id}`, `GET /v1/plans/{id}/export`), DynamoDB, EventBridge, SQS, and optional Bedrock/Claude extraction remain deferred out of P0.

---

## 3. Demo & Screenshots

- **Live Deployed Application:** [https://main.d3olljn9xw65m8.amplifyapp.com](https://main.d3olljn9xw65m8.amplifyapp.com)
- **Demo Materials:** See [DEMO_SCRIPT.md](submission/DEMO_SCRIPT.md) and [SUBMISSION_CHECKLIST.md](submission/SUBMISSION_CHECKLIST.md) under `submission/`.

---

## 4. Technology Stack

| Layer | Declared Dependencies & Versions |
|---|---|
| **Frontend** | React `^18.3.1`, TypeScript `^5.7.3`, Vite `^6.2.0`, Tailwind CSS `^3.4.17`, MapLibre GL `^5.1.0`, Recharts `^2.15.1`, Ajv `8.20.0`, `ajv-formats` `3.0.1`, Lucide React `^0.475.0` |
| **Frontend Testing** | Vitest `^3.0.7`, React Testing Library `^16.2.0`, Playwright `^1.66.1`, `@axe-core/playwright` `^4.14.1` |
| **Backend & Engine** | Python `>=3.12,<3.13` (`3.12.10`), SciPy `1.18.1` (HiGHS), NumPy `2.5.5`, NetworkX `3.7`, Pydantic `2.14.4`, `jsonschema` `4.26.0`, `rfc3339-validator` `0.1.4`, `boto3` `1.43.127` (Lambda container) |
| **Backend Testing** | `pytest` `9.2.0` |
| **Infrastructure** | Docker (`linux/amd64`, `public.ecr.aws/lambda/python:3.12`), AWS SAM, AWS Lambda (container image), Amazon API Gateway HTTP API v2, Amazon S3, Amazon ECR, Amazon CloudWatch Logs, AWS Amplify Classic Hosting |

---

## 5. Architecture

### Production AWS Architecture (`ap-southeast-2`)

```mermaid
flowchart LR
    Browser["User Browser"] --> Amplify["AWS Amplify Classic Hosting (React SPA)"]
    Browser -->|"HTTPS + CORS"| APIGW["Amazon API Gateway HTTP API v2"]
    APIGW -->|"AWS_PROXY (v2.0)"| Lambda["AWS Lambda Python 3.12 Container"]
    Lambda -->|"Dispatch & Validation"| Engine["SciPy HiGHS / NetworkX Engine"]
    Lambda -->|"weather/latest.json"| S3["Private S3 Weather Cache (AES256)"]
    Lambda -->|"Open-Meteo HTTPS"| OpenMeteo["Open-Meteo API"]
    Lambda -->|"Structured JSON Logs"| CW["Amazon CloudWatch Logs (7-day retention)"]
```



### Local Development Architecture

```mermaid
flowchart LR
    Browser["Browser (localhost:5173)"] -->|"Vite Dev Server"| Vite["React Frontend (VITE_USE_MOCK_API=false)"]
    Browser -->|"HTTP (127.0.0.1:8000)"| SAM["SAM Local API"]
    SAM -->|"Docker Container"| Container["wintervaultfunction:wp11-local (linux/amd64)"]
    Container -->|"Python Backend"| Engine["backend/ + tools/engine/ (SciPy HiGHS / NetworkX)"]
```

**Local vs. Production Differences:**
- **Frontend serving:** Vite dev server (`localhost:5173`) locally vs. AWS Amplify Classic CDN in production.
- **API transport:** `sam local start-api` (`127.0.0.1:8000`) locally vs. Amazon API Gateway HTTP API v2 in production.
- **Weather cache:** When `WEATHER_CACHE_BUCKET` is unset locally, `S3WeatherCache` disables S3 cleanly and `GET /v1/weather` queries Open-Meteo directly (falling back to `"unavailable"` if offline).

---

## 6. Repository Structure

```text
WinterVault/
├── backend/                 # AWS Lambda HTTP API v2 handler, router, config, and S3 weather cache
│   ├── handler.py           # Lambda entrypoint (`lambda_handler`)
│   ├── router.py            # Framework-agnostic HTTP router (`dispatch_request`, OPTIONS 204, lazy engine loading)
│   ├── config.py            # Constants, metadata-based solver version, sanitized JSON logging
│   └── s3_cache.py          # Graceful S3 weather-cache adapter
├── frontend/                # React + TypeScript + Vite SPA
│   ├── src/app/             # App shell, WorkspaceContext state, and 5 route views
│   ├── src/features/        # MapLibre terrain map, scenario builder, results analytics
│   ├── src/services/        # Typed API client, config, validation, CSV export, dev mock adapter
│   └── tests/e2e/           # Playwright browser E2E suites
├── tools/
│   ├── data/                # Zanskar seed loader (`seed.py`) and Open-Meteo adapter (`weather.py`)
│   ├── engine/              # Deterministic validation, graph, HiGHS optimizer, evaluator, baselines
│   └── link/                # Phase L verification probes
├── contracts/               # Generated JSON Schema 0.1, Pydantic/TS models, and canonical fixtures
├── datasets/                # Versioned Zanskar network seed and scenario templates
├── infrastructure/          # SAM `template.yaml`, `Dockerfile`, `samconfig.toml`, and AWS runbooks
├── tests/                   # Python unit (`tests/unit/`) and integration (`tests/integration/`) suites
├── architecture/            # Frozen Blueprint 0.1 specs (API, data, engine, frontend, AWS, testing)
├── management/              # ADRs, work packages, team execution plan, and Link reports
├── submission/              # Hackathon demo script and submission checklist
├── start-local.ps1          # Windows PowerShell full-stack local launcher
├── stop-local.ps1           # Windows PowerShell session-scoped local stopper
├── cleanup-local.ps1        # Safe Docker image dry-run / interactive cleanup utility
└── LOCAL_DEVELOPMENT.md     # Concise Windows local development quick reference
```

---

## 7. Local Development Guide (Clean Machine)

### A. Prerequisites

| Tool | UI-Only (`dev:mock`) | Native Python Tests (`pytest`) | Full-Stack Local (`SAM + Vite`) | Official Link |
|---|---|---|---|---|
| **Git** | Required | Required | Required | [git-scm.com](https://git-scm.com/) |
| **Node.js & npm** | Required | — | Required | [nodejs.org](https://nodejs.org/) |
| **Python 3.12 (`>=3.12,<3.13`)** | — | Required | Optional (for `pytest`) | [python.org](https://www.python.org/) |
| **uv** (recommended) | — | Recommended | Optional | [docs.astral.sh/uv](https://docs.astral.sh/uv/) |
| **Docker Desktop / Engine** | — | — | Required | [docker.com](https://www.docker.com/products/docker-desktop/) |
| **AWS SAM CLI** | — | — | Required | [AWS SAM CLI Docs](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) |

> **No AWS account or AWS credentials are needed** for ordinary local development, unit tests, mock mode, or `sam local start-api`. AWS CLI credentials are only needed by maintainers performing AWS deployments.
>
> **Playwright browsers:** On Windows, [playwright.config.ts](frontend/playwright.config.ts) automatically uses Microsoft Edge if Playwright's bundled Chromium is not installed; on macOS/Linux (or to install Chromium), run `npx playwright install chromium` in `frontend/`.

### B. Clone the Repository

```bash
git clone https://github.com/daksh-madaan5/WinterVault.git
cd WinterVault
```

### C. Install Frontend Dependencies

```bash
cd frontend
npm ci
npm run typecheck
cd ..
```

### D. Set Up Python Dependencies

From the **repository root** (`WinterVault/`), `pyproject.toml` requires Python `>=3.12,<3.13`. Using `uv` (recommended; note `uv` virtualenvs do not require `pip`):

```powershell
# Install uv on Windows PowerShell if not already installed:
# irm https://astral.sh/uv/install.ps1 | iex

uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -e ".[dev]"
.venv\Scripts\python.exe -c "import backend.handler, tools.engine; print('Python imports OK')"
.venv\Scripts\python.exe -m pytest
```

*(On macOS/Linux, use `.venv/bin/python` instead of `.venv\Scripts\python.exe`.)*

### E. Prepare Docker and SAM for Local Backend Execution (One-Time Build)

Ensure Docker Desktop is running, then build the local `linux/amd64` Lambda container image from `infrastructure/`:

```powershell
Set-Location infrastructure
sam build --use-buildkit --template-file template.yaml
```

This creates `infrastructure\.aws-sam\build\template.yaml` and the local `wintervaultfunction:wp11-local` Docker image. **This is strictly local and does not deploy anything to AWS.**

### F. Environment Configuration

| Variable | Component | Scope | Default / Local Example |
|---|---|---|---|
| `VITE_API_BASE_URL` | Frontend | Required for non-mock mode | `http://127.0.0.1:8000` (local SAM) |
| `VITE_USE_MOCK_API` | Frontend | Optional (`false` in prod builds) | `"false"` (real API) or `"true"` (mock dev) |
| `WEATHER_CACHE_BUCKET` | Backend | AWS-only (optional locally) | Unset locally (disables S3 cache cleanly) |

Never commit `.env`, `.env.local`, AWS credentials, or account identifiers. See [frontend/.env.example](frontend/.env.example) for a template.

### G. Running Frontend and Backend Individually

- **Frontend only — mock mode** (`http://localhost:5173`, fixture-backed, no Docker/backend needed):
  ```bash
  cd frontend
  npm run dev:mock
  ```
- **Frontend only — connected to a deployed backend:** Set `VITE_API_BASE_URL` to your authorized backend endpoint and `VITE_USE_MOCK_API=false`, then run `npm run dev` (note: requests to a live AWS backend invoke cloud services).
- **Backend only — native Python:** There is no standalone native HTTP server (`server.py` / `uvicorn`) in `backend/`; run logic and API tests natively with `pytest` from the repository root.
- **Backend HTTP API — local SAM** (`http://127.0.0.1:8000`, stop with `Ctrl+C`):
  ```powershell
  Set-Location infrastructure
  sam local start-api --template-file .aws-sam\build\template.yaml --port 8000
  ```

### H. Full-Stack Local Development — Manual Method (Two Terminals)

**Terminal 1 (Backend on `http://127.0.0.1:8000`):**
```powershell
# Ensure Docker Desktop is running
Set-Location infrastructure
sam build --use-buildkit --template-file template.yaml   # first time or after backend/ changes
sam local start-api --template-file .aws-sam\build\template.yaml --port 8000
```

**Terminal 2 (Frontend on `http://localhost:5173`):**
```powershell
Set-Location frontend
$env:VITE_API_BASE_URL = "http://127.0.0.1:8000"
$env:VITE_USE_MOCK_API = "false"
npm run dev
```

*(macOS/Linux equivalent for Terminal 2: `VITE_API_BASE_URL=http://127.0.0.1:8000 VITE_USE_MOCK_API=false npm run dev`.)*

Press `Ctrl+C` in each terminal to stop.

### I. Full-Stack Local Development — Windows PowerShell Automation Scripts

For convenience on Windows, three scripts live at the repository root (see also [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md)):

```powershell
# Start SAM Local API (127.0.0.1:8000) + Vite Frontend (localhost:5173, mock disabled)
.\start-local.ps1

# Stop only the WinterVault processes & session Lambda containers (leaves Docker Desktop & images intact)
.\stop-local.ps1

# Preview obsolete local Docker images (READ-ONLY dry run by default)
.\cleanup-local.ps1

# Interactively remove candidate images (prompts for exact Repository:Tag per image)
.\cleanup-local.ps1 -Execute
```

- **How `start-local.ps1` works:** Verifies Docker (launching Docker Desktop if stopped and waiting up to 90s), checks ports `8000` and `5173` without killing unrelated processes, starts SAM Local and Vite with `VITE_USE_MOCK_API=false`, verifies `GET /health` and `http://localhost:5173`, and writes session/log files under `%LOCALAPPDATA%\WinterVault\local-dev\`.
- **How `stop-local.ps1` works:** Verifies exact PIDs, start times, and command lines from `session.json` before stopping process trees and session containers; safe to run multiple times.
- **Docker cleanup safety:** `stop-local.ps1` never deletes images. `cleanup-local.ps1` protects `public.ecr.aws/lambda/python:3.12`, `wintervaultfunction:wp11-local`, SAM-referenced/ECR tags, and container-referenced images. **Never** run broad commands like `docker system prune -a` if you want to preserve base/rollback images.

### J. Troubleshooting

| Issue | Cause & Safe Resolution |
|---|---|
| **Docker Desktop not running** | Start Docker Desktop (or let `.\start-local.ps1` launch it) and wait until `docker info` succeeds. |
| **`sam` not found in PATH** | Reopen your terminal after installing AWS SAM CLI or add its `bin\` directory to `PATH`. |
| **Missing `.aws-sam\build\template.yaml`** | Run `sam build --use-buildkit --template-file template.yaml` inside `infrastructure\`. |
| **Port `8000` or `5173` in use** | Identify the owning PID (`Get-NetTCPConnection -LocalPort 8000,5173 -State Listen`) and stop only the conflicting session cleanly; do not kill unrelated processes blindly. |
| **Frontend cannot reach backend / CORS** | Confirm backend is listening on `127.0.0.1:8000`, `VITE_API_BASE_URL=http://127.0.0.1:8000`, and `template.yaml` `AllowedCorsOrigins` includes `http://localhost:5173`. |
| **Unexpected mock data** | Ensure you ran `npm run dev` (not `npm run dev:mock`) with `VITE_USE_MOCK_API=false`, and check that no `"Dev Mock Mode"` badge appears in the UI. |
| **Weather returns `unavailable`** | Open-Meteo is unreachable offline; this is expected graceful fallback behavior and does not block optimization. |
| **Stale `session.json`** | Run `.\stop-local.ps1` (or `.\start-local.ps1`, which detects and clears stale session metadata automatically). |
| **Docker architecture mismatch** | Rebuild with `sam build --use-buildkit --template-file template.yaml` so `wintervaultfunction:wp11-local` targets `linux/amd64`. |

---

## 8. Testing & Verification

| Check | Command | Prerequisites |
|---|---|---|
| **Backend Python suite** | `python -m pytest` (from repo root) | Python 3.12 env + project deps |
| **Schema drift check** | `python contracts/scripts/generate_schema.py --check` | Python 3.12 env |
| **Frontend typecheck** | `npm run typecheck` (from `frontend/`) | `node_modules` |
| **Frontend Vitest suite** | `npm test` (from `frontend/`) | `node_modules` |
| **Frontend production build** | `npm run build` (from `frontend/`) | `node_modules` + `VITE_API_BASE_URL` |
| **Playwright mock E2E** | `npm run test:e2e:mock` (from `frontend/`) | `node_modules` + Edge/Chromium |
| **Playwright HTTP contract E2E** | `npm run test:e2e:contract` (from `frontend/`) | `node_modules` + Edge/Chromium |
| **Playwright production preview** | `npm run test:e2e:prod` (from `frontend/`) | `node_modules` + built `dist/` + Edge/Chromium |
| **Playwright live smoke** | PowerShell: `$env:WINTERVAULT_LIVE_URL = "https://your-frontend-url"; npm run test:e2e:live`<br>Bash: `WINTERVAULT_LIVE_URL=https://your-frontend-url npm run test:e2e:live` | Running backend + live/local frontend URL + Edge/Chromium |

**Verify local backend health (PowerShell):**
```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
```

**Verify frontend -> local backend in Chrome DevTools:** Open **Network**, load `http://localhost:5173`, and confirm `/health`, `/v1/network`, `/v1/weather`, `/v1/scenario/templates`, and `POST /v1/optimize` target `http://127.0.0.1:8000` (with HTTP `204` `OPTIONS` preflight and `200` responses).

---

## 9. API Reference

All JSON API responses use the following envelopes. CORS preflight requests (`OPTIONS`) return `204 No Content` with an empty body:
- **Success:** `{ "data": <payload>, "request_id": "<string>" }`
- **Error:** `{ "error": { "code": "<ERROR_CODE>", "message": "<string>", "details": [{ "path": "<string>", "reason": "<string>" }] }, "request_id": "<string>" }`

| Method & Path | Purpose | Request Body | Success & Key Errors |
|---|---|---|---|
| `GET /health` | Liveness & solver version check | None | `200` `{ status: "ok", schema_version: "0.1", solver_version }` |
| `GET /v1/network` | Seeded Zanskar warehouse, communities, junctions, roads | None | `200` `NetworkSeed` (`Cache-Control: public, max-age=300`) |
| `GET /v1/weather` | Live Open-Meteo or cached weather snapshot | None | `200` `WeatherResource` (`fresh`, `stale`, or `unavailable`) |
| `GET /v1/scenario/templates` | Seeded isolation scenario templates | None | `200` `Scenario[]` |
| `POST /v1/optimize` | Multi-scenario HiGHS optimization + baselines + bounds | `OptimizationRequest` (`GEMINI.md` `0.1`) | `200` `OptimizationResult` (bounded `optimal`, `infeasible`, `timeout`, or `error` outcomes); `400 MALFORMED_JSON`, `413 PAYLOAD_TOO_LARGE`, `422 INVALID_INPUT`, `500 INTERNAL_ERROR` (unhandled failures) |
| `POST /v1/simulate` | Physical evaluation of operator allocations | `{ "request": OptimizationRequest, "allocations": Allocation[] }` (top-level `allocations` is authoritative; `request.baseline_allocations` is ignored) | `200` `Plan` (`strategy: "operator"`); `400 MALFORMED_JSON`, `413 PAYLOAD_TOO_LARGE`, `422 INVALID_INPUT`, `503 SOLVER_TIMEOUT` (bounded solver timeout), `500 INTERNAL_ERROR` |
| `OPTIONS /*` | CORS preflight for browser `POST` requests | None | `204 No Content` (empty body; CORS headers supplied by API Gateway) |

See [API_CONTRACT.md](architecture/API_CONTRACT.md) and [GEMINI.md](GEMINI.md) for complete payload schemas and error codes.

---

## 10. Production Deployment Architecture

WinterVault is deployed in **AWS Region `ap-southeast-2` (Asia Pacific (Sydney))**:
- **Public Frontend:** [https://main.d3olljn9xw65m8.amplifyapp.com](https://main.d3olljn9xw65m8.amplifyapp.com) hosted on **AWS Amplify Classic Hosting** (`WEB` platform, manual artifact deployment).
- **Backend API:** **Amazon API Gateway HTTP API v2** (rate-limited at `10` req/s, burst `20`, strict CORS restricted to the Amplify origin) fronting an **AWS Lambda** Python 3.12 `x86_64` container image (`2048` MB, `25` s timeout) stored in **Amazon ECR**.
- **Weather Cache & Observability:** Private AES256-encrypted **Amazon S3** bucket (`weather/latest.json`, all public access blocked) and **Amazon CloudWatch Logs** (7-day retention, sanitized single-line JSON).

> **Maintainer Note:** Ordinary local development uses `sam local start-api` (`http://127.0.0.1:8000`) and requires no AWS access. Live AWS deployments, ECR pushes, and stack updates are restricted to authorized maintainers following [DEPLOY_RUNBOOK.md](infrastructure/DEPLOY_RUNBOOK.md), [ROLLBACK_RUNBOOK.md](infrastructure/ROLLBACK_RUNBOOK.md), and [CLEANUP_RUNBOOK.md](infrastructure/CLEANUP_RUNBOOK.md).

---

## 11. Development Workflow & Contribution Guidelines

1. Clone the repository and install dependencies (`npm ci` and `uv` Python environment).
2. Create a scoped branch from `main` (never force-push shared history).
3. Start local servers (`.\start-local.ps1` or manual two-terminal setup).
4. Keep changes aligned with [CLAUDE.md](CLAUDE.md) invariants and [GEMINI.md](GEMINI.md) (`0.1`) contracts.
5. Run `python -m pytest`, `npm run typecheck`, and `npm test` before committing.
6. Inspect `git status` and `git diff --check`—never commit `.env`, `.env.local`, AWS credentials, `.aws-sam/`, `node_modules/`, `.venv/`, or local `%LOCALAPPDATA%` logs.
7. Commit, push your feature branch, and open a Pull Request for review.

---

## 12. Documentation Index

| Document | Purpose |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Project constitution and non-negotiable invariants |
| [GEMINI.md](GEMINI.md) | Canonical JSON Schema (`0.1`) for `OptimizationRequest` & `OptimizationResult` |
| [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md) | Quick reference for `start-local.ps1`, `stop-local.ps1`, and `cleanup-local.ps1` |
| [API_CONTRACT.md](architecture/API_CONTRACT.md) | HTTP endpoints, envelopes, timeouts, and retry policy |
| [DATA_CONTRACTS.md](architecture/DATA_CONTRACTS.md) | Field semantics, provenance, and cross-record constraints |
| [DATA_PIPELINE.md](architecture/DATA_PIPELINE.md) | Zanskar seed loader and Open-Meteo weather adapter spec |
| [OPTIMIZATION_ENGINE.md](architecture/OPTIMIZATION_ENGINE.md) | Mathematical LP formulation, fairness, and water-filling baselines |
| [SYSTEM_ARCHITECTURE.md](architecture/SYSTEM_ARCHITECTURE.md) | High-level system architecture |
| [AWS_INFRASTRUCTURE.md](architecture/AWS_INFRASTRUCTURE.md) | P0 AWS infrastructure specification |
| [TESTING_PROTOCOL.md](architecture/TESTING_PROTOCOL.md) | Verification and regression protocol |
| [WORK_PACKAGES.md](management/WORK_PACKAGES.md) | Package definitions and file ownership |
| [TEAM_EXECUTION_PLAN.md](management/TEAM_EXECUTION_PLAN.md) | Team queues and execution milestones |
| [INTEGRATION_PLAN.md](management/INTEGRATION_PLAN.md) | Integration gates and handoff rules |
| [DECISIONS.md](management/DECISIONS.md) | Accepted ADRs (`001`–`013`) and process amendments |
| [AWS_FOUNDATION.md](management/link/AWS_FOUNDATION.md) | WP01 local Docker/SAM/Python foundation verification |
| [DEPLOY_RUNBOOK.md](infrastructure/DEPLOY_RUNBOOK.md) | Gated AWS backend deployment procedure |
| [ROLLBACK_RUNBOOK.md](infrastructure/ROLLBACK_RUNBOOK.md) | CloudFormation & ECR rollback procedure |
| [CLEANUP_RUNBOOK.md](infrastructure/CLEANUP_RUNBOOK.md) | AWS resource teardown procedure |
