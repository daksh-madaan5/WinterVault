<div align="center">

# WinterVault

**Planning food security before winter cuts communities off.**

A deterministic winter food-grain prepositioning decision-support platform for Zanskar, Ladakh — helping regional supply planners allocate limited depot inventory across mountain communities before seasonal road closures isolate them.

[![Live Application](https://img.shields.io/badge/Live%20Application-wintervault.amplify.app-267B7A)](https://wintervault.amplify.app/)
[![Watch Demo](https://img.shields.io/badge/Watch%20Demo-YouTube-A12626?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=fvqp7uN5Jf0)
[![Schema Contract](https://img.shields.io/badge/Schema%20Contract-v0.1-1A3A3A)](GEMINI.md)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB)](pyproject.toml)
[![Frontend](https://img.shields.io/badge/React%20%2B%20TypeScript-Vite-111111)](frontend/package.json)

**[Live Application](https://wintervault.amplify.app/)** · **[Watch Demo](https://www.youtube.com/watch?v=fvqp7uN5Jf0)** · [Architecture](#architecture) · [Optimization Methodology](#optimization-methodology) · [Benchmark Report](management/benchmarks/WP12B_BENCHMARK_REPORT.md) · [Documentation](#documentation)

<br />

<img src="docs/assets/optimize-results.png" alt="WinterVault Optimize view displaying verified HiGHS allocation flows over the Zanskar relief map alongside weighted unmet demand and minimum coverage metrics" width="900" />

<sub><i>Live application capture (<code>run_bfaf43af5a7d47dc976fa715</code>, synthetic operational defaults). Public demo sessions are read-only and ephemeral.</i></sub>

</div>

---

## Overview

High-altitude valleys in Zanskar, Ladakh face prolonged winter isolation when snowfall closes mountain passes and feeder corridors. Before closures take hold, regional supply officers must decide how much food grain to preposition from a central depot to each community under tight constraints:

- **Finite warehouse stock and fleet dispatch capacity** across a short pre-closure dispatch window.
- **Shared corridor bottlenecks and pre-dispatch closures** across the regional road network.
- **Existing community stocks and local storage caps** that limit how much grain can be held locally.
- **Uncertain isolation durations** across competing winter severity scenarios.

**WinterVault** is an advisory decision-support prototype built around deterministic mathematical optimization (`SciPy HiGHS`) rather than heuristics or LLM guesswork. Planners inspect the modeled Zanskar network, configure explicit isolation scenarios and fairness floors, solve for an auditable allocation and corridor-flow plan, compare it side by side against standard heuristics and custom operator allocations, inspect unavoidable shortages or infeasibility honestly, and export verified plans as client-side CSV files.

> **Important scope notice:** WinterVault is an advisory planning tool using representative Zanskar data (historical Census 2011 populations, OpenStreetMap geography, and synthetic operational defaults). It is **not** an official government deployment, an autonomous dispatch system, a safety-certified operational platform, or an LLM-powered allocation engine.

---

## Demo Video

[![Watch the WinterVault demo](https://img.youtube.com/vi/fvqp7uN5Jf0/hqdefault.jpg)](https://www.youtube.com/watch?v=fvqp7uN5Jf0)

Watch the WinterVault application walkthrough on YouTube.

---

## Key Capabilities

- **Interactive network and terrain visualization** — MapLibre GL map over Mapzen / AWS Open Data Terrarium elevation tiles showing the Padum depot, transit junction, five modeled communities, parallel corridors, pre-dispatch closures, and contextual post-dispatch closures, with a keyboard-accessible corridor selector and non-WebGL fallback.
- **Scenario configuration** — Edit warehouse stock, dispatch capacity, dispatch window, planning horizon, minimum coverage target, community demand/storage, pre-dispatch road availability, and weighted isolation scenarios against the live `0.1` schema validator without silent weight normalization.
- **Weather context and graceful fallback** — Fetches live Open-Meteo temperature and snowfall context via `/v1/weather` (cached in Amazon S3 in AWS deployments) with explicit `fresh`, `stale`, and `unavailable` states. Weather data is strictly contextual and never predicts road closures or calculates isolation days.
- **Deterministic multi-scenario optimization** — Runs a three-stage lexicographic linear program (`SciPy HiGHS` + `NetworkX`) under a shared 10-second monotonic deadline, returning optimal allocations, directed corridor flows, `input_sha256`, `run_id`, solver version, and runtime.
- **Operator allocation simulation** — Evaluates custom operator-entered allocations via `POST /v1/simulate` against the exact same physical flow and storage constraints, returning `422 INVALID_INPUT` when physically infeasible and allowing feasible plans to be attached as a comparison baseline.
- **Baseline comparisons** — Compares the optimized plan against `population`, `equal`, and `gap` (demand-gap) iterative water-filling baselines (plus an optional `operator` baseline) using the same physical constraints, highlighting fairness-floor violations and honest solver-tolerance ties.
- **Infeasibility diagnostics and stale-state locks** — When a hard minimum coverage target cannot be met across all scenarios, reports `status: "infeasible"` with `maximum_feasible_minimum_coverage` instead of silently relaxing constraints. Editing inputs after a solve marks results stale and disables export until re-solved.
- **Client-side CSV plan export** — Previews and downloads RFC 4180 CSV plans with verbatim unrounded backend numbers, provenance metadata, advisory disclaimers, and formula-injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`) on user-controlled text cells.
- **Shared schema validation and data provenance** — A single Draft 2020-12 JSON Schema (`GEMINI.md` `0.1`) drives generated Python/Pydantic and TypeScript/Ajv validators, paired with explicit `historical`, `forecast`, `operator`, `synthetic`, and `derived` source labels on records.

---

## Product Walkthrough

All five workflow views are client-side state-switched views served at `/` in [`AppShell.tsx`](frontend/src/app/layout/AppShell.tsx) (the browser URL stays `https://wintervault.amplify.app/` while `document.title` updates per view).

| Step | View Label | Page Title | Purpose |
|---|---|---|---|
| `01` | **Overview** | `Overview \| WinterVault` | Inspect seeded depot stock, dispatch cap, network topology, live weather context, and per-community/corridor provenance. |
| `02` | **Scenario Builder** | `Scenario Builder \| WinterVault` | Configure scenarios, planning weights, isolation durations, physical capacities, road closures, and optional manual operator allocations. |
| `03` | **Optimize** | `Optimize \| WinterVault` | Review the immutable draft snapshot, run deterministic HiGHS optimization, inspect directed corridor flows, resource balance, and infeasibility/timeout states. |
| `04` | **Compare** | `Compare \| WinterVault` | Compare the optimized plan against `population`, `equal`, `gap`, and optional `operator` baselines with zero-based charts and community-level coverage tables. |
| `05` | **Supply Plan** | `Supply Plan \| WinterVault` | Audit community deliveries, directed corridor flows, scenario outcomes, technical metadata (`run_id`, `input_sha256`, `solver_version`), and export verified CSV. |

### 1. Overview & regional baseline (`01 Overview`)

Operators start on **Winter Readiness**, reviewing the modeled dispatch budget (`38,000 kg` over a `4`-day window out of `42,000 kg` depot stock), `45`-day planning horizon, `60%` hard fairness floor, live weather freshness, and provenance notices.

<img src="docs/assets/overview.png" alt="WinterVault Overview dashboard showing winter readiness KPIs, scenario selectors, clay-relief vignette, Padum depot reserve panel, and weather freshness indicator" width="900" />

### 2. Network & terrain map (`01 Overview`, scrolled)

The MapLibre terrain view renders the representative Zanskar network from `WH_PADUM` through `COM_UPTI_PIBITING`, `COM_KARSHA`, `COM_SANI`, `COM_STONGDE_KUMIK`, and `JNC_RINAM` to `COM_ZANGLA`, visually separating open roads, pre-dispatch closed links (`RD_SANI_KARSHA_WINTER`), zero-capacity blocks, and contextual post-dispatch closures.

<img src="docs/assets/network-map.png" alt="Zanskar relief map displaying all seven modeled nodes, open and closed corridors, legend, and the Karsha community inspector with historical Census 2011 population and pre-delivery coverage" width="900" />

### 3. Scenario configuration (`02 Scenario Builder`)

Planners adjust isolation durations and planning weights across scenarios (three seeded templates: moderate, extended, and severe), confirm weights sum to `1.0` within `1e-8`, edit community or road assumptions, or test manual allocations in the sandbox before solving.

<img src="docs/assets/scenario-builder.png" alt="WinterVault Scenario Builder showing three winter isolation scenarios with planning weights summing to 100%, per-community isolation days, contextual post-dispatch closures, and Schema 0.1 validation summary" width="900" />

### 4. Optimization results (`03 Optimize`)

Running **Run Optimization** invokes `POST /v1/optimize` and displays the verified HiGHS solution, directed corridor flows, remaining depot stock, worst-scenario unmet demand, and per-community minimum coverage. In the live capture at the top of this README (`run_bfaf43af5a7d47dc976fa715`, `scipy-highs-1.18.1`, `62.9 ms`), allocating `38,000 kg` yields `8,299.3 kg` weighted unmet demand, `25,905 kg` worst-scenario unmet demand, and `60.0%` minimum coverage (`4,000 kg` depot stock held above the dispatch cap).

### 5. Baseline comparison (`04 Compare`)

**Strategy Comparison** evaluates every strategy under the same physical constraints and scenario set using zero-based bar charts and a coverage ledger. It reports ties honestly — for the canonical Zanskar seed, `optimized` and `gap` tie on weighted unmet demand (`8,299.3 kg` within solver tolerance, while `gap` achieves `63.3%` min coverage), whereas `population` (`50.9%`) and `equal` (`47.5%`) fall below the `60%` fairness floor.

<img src="docs/assets/compare-strategies.png" alt="WinterVault Strategy Comparison view displaying weighted unmet demand and minimum coverage bar charts across Optimized, Population, Equal, and Demand-Gap strategies with an explicit tie disclosure" width="900" />

### 6. Auditable supply plan & CSV export (`05 Supply Plan`)

Once an optimal, non-stale plan matches the active snapshot, **Preview CSV payload** and **Download verified CSV** are enabled alongside community delivery allocations, storage utilization, active directed corridor flows (`7` edges in the canonical run), scenario outcomes, and expandable audit metadata.

<img src="docs/assets/supply-plan.png" alt="WinterVault Advisory Supply Plan displaying enabled CSV preview and download buttons, recommended community deliveries with synthetic provenance tags, and directed corridor flow mini-map" width="900" />

---

## Architecture

Implemented production architecture for the deployed WinterVault P0 stack (detailed specifications in [`SYSTEM_ARCHITECTURE.md`](architecture/SYSTEM_ARCHITECTURE.md) and [`AWS_INFRASTRUCTURE.md`](architecture/AWS_INFRASTRUCTURE.md); local Docker/SAM workflow in [`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md)):

```mermaid
flowchart LR
    Browser["User Browser"] -->|"HTTPS"| Amplify["AWS Amplify (React + TypeScript SPA)"]
    Browser -->|"HTTPS + CORS"| APIGW["Amazon API Gateway (HTTP API v2)"]
    APIGW -->|"AWS_PROXY v2.0"| Lambda["AWS Lambda (Python 3.12 Container)"]
    Lambda --> Engine["Optimization Engine (SciPy HiGHS + NetworkX)"]
    Lambda -->|"weather/latest.json"| S3["Amazon S3 (Weather Cache, AES256)"]
    Lambda -->|"HTTPS (contextual)"| OpenMeteo["Open-Meteo Forecast API"]
    Lambda -->|"Sanitized JSON logs"| CW["Amazon CloudWatch Logs"]
```

- **No deferred services shown:** Persistence (`DynamoDB`), asynchronous queues (`SQS`), schedules (`EventBridge`), and LLM services (`Claude` / `Amazon Bedrock`) are deferred out of P0 and are not part of the implemented runtime.
- **No duplicate solver logic:** `backend/router.py` orchestrates requests and delegates all validation, graph modeling, optimization, baseline generation, and evaluation to `tools/engine/` and `tools/data/`.

---

## Optimization Methodology

The mathematical formulation is implemented in [`tools/engine/graph.py`](tools/engine/graph.py), [`tools/engine/optimizer.py`](tools/engine/optimizer.py), [`tools/engine/baselines.py`](tools/engine/baselines.py), and [`tools/engine/evaluator.py`](tools/engine/evaluator.py), and specified in [`architecture/OPTIMIZATION_ENGINE.md`](architecture/OPTIMIZATION_ENGINE.md).

### Model formulation

For warehouse $w$, communities $i \in \mathcal{C}$, open positive-capacity undirected roads $e = (u, v) \in \mathcal{E}_{\text{open}}$, and scenarios $s \in \mathcal{S}$:

- **Decision variables:** retained delivered grain $x_i \ge 0$, directed edge flows $f_{uv,e}, f_{vu,e} \ge 0$, and scenario unmet demand $u_{is} \ge 0$ (all in `kg`).
- **Scenario requirement:** $D_{is} = d_i \cdot T_{is}$, where $d_i > 0$ is daily demand (`kg/day`) and $T_{is} \in [0, H]$ is operator-entered isolation duration (days).
- **Physical constraints:**
  - **Flow conservation:** net inflow equals $x_i$ at each community $i$, $0$ at transit junctions, and $-\sum_i x_i$ at warehouse $w$.
  - **Road capacity:** $f_{uv,e} + f_{vu,e} \le C_e$ on open roads (roads with `dispatch_open == false` or `dispatch_capacity_kg == 0` are excluded and emit no flows). Parallel edges retain distinct IDs.
  - **Reachability:** communities unreachable from $w$ over open positive-capacity edges are fixed to $x_i = 0$ (exact `0.0` in serialized output).
  - **Global dispatch budget:** $\sum_i x_i \le B = \min(\text{available\_stock\_kg}, \text{dispatch\_capacity\_kg})$.
  - **Community storage capacity:** $x_i \le K_i - b_i$, where $b_i$ is initial stock and $K_i$ is local storage capacity.
  - **Shortfall definition:** $u_{is} \ge D_{is} - b_i - x_i$ and $u_{is} \ge 0$.
  - **Hard minimum coverage floor:** $b_i + x_i \ge \alpha \cdot D_{is}$ for every $(i, s)$ with $D_{is} > 0$, where $\alpha \in [0, 1]$ is `minimum_coverage_target`.

### Three-stage lexicographic objective

All LP stages use `scipy.optimize.linprog(method="highs")` over sparse CSC matrices and share a single `10.0s` monotonic deadline with ULP-safe lexicographic tolerance $\epsilon_{\text{lex}}(Z^*) = \max(10^{-7}, \min(10^{-2}, 10^{-9} \cdot |Z^*|))\text{ kg}$ (ADR 012):

1. **Minimize weighted unmet demand:** $Z_1 = \sum_s p_s \sum_i u_{is}$
2. **Eliminate surplus shipping:** subject to $Z_1 \le Z_1^* + \epsilon_{\text{lex}}(Z_1^*)$, minimize $Z_2 = \sum_i x_i$
3. **Eliminate cycles and minimize haul distance:** subject to both prior bounds, minimize $Z_3 = \sum_e \text{distance}_e (f_{uv,e} + f_{vu,e})$

> **Planning weights are not probabilities:** Scenario weights $p_s \in (0, 1]$ (validated to satisfy $|\sum_s p_s - 1| \le 10^{-8}$) represent operator planning priorities, not calibrated meteorological or road-closure probabilities.

### Infeasibility diagnostics, independent evaluator, and baselines

- **Infeasibility diagnostic:** If Stage 1 is primal infeasible under $\alpha$, a diagnostic LP maximizes $\alpha \in [0, 1]$ subject to physical constraints alone and returns `status: "infeasible"`, `plan: null`, and `maximum_feasible_minimum_coverage`. The solver never silently relaxes $\alpha$.
- **Independent evaluator (`evaluator.py`):** Nets bidirectional edge flows, omits flows $\le 10^{-7}\text{ kg}$, computes all `Plan` metrics once, and independently verifies physical feasibility, hard $\alpha$ (for `optimized`), and objective consistency on the final serialized output.
- **Baselines (`baselines.py`, ADR 013):** `population`, `equal`, and `gap` (weighted requirement gap) allocate budget $B$ across reachable communities using deterministic iterative water-filling in sorted community-ID order, followed by a two-stage L1 projection and minimum-distance flow tie-break. `operator` fixes user-supplied allocations and solves a minimum-distance feasible flow LP (`422 INVALID_INPUT` if infeasible). Baselines respect identical physical constraints but do **not** enforce the hard $\alpha$ fairness floor.

---

## Benchmark and Evaluation

Evidence below is extracted directly from [`WP12B_BENCHMARK_REPORT.md`](management/benchmarks/WP12B_BENCHMARK_REPORT.md), [`wp12b_benchmark_results.json`](management/benchmarks/wp12b_benchmark_results.json), and [`wp12b_holdout_comparison.csv`](management/benchmarks/wp12b_holdout_comparison.csv), produced by [`tests/integration/benchmark_runner.py`](tests/integration/benchmark_runner.py) on `2026-12-17T15:24:54Z` (`input_sha256`: `dbe8a797ca90deb3db58ecd9e6c621367f34312a9dbba978b46421689b1e41ae`).

- **Recorded benchmark environment:** Python `3.13.5`, SciPy `1.17.0`, NumPy `2.4.1` (distinct from the pinned runtime environment Python `3.12`, SciPy `1.18.1`, NumPy `2.5.5` in `pyproject.toml`).
- **Data distinction:** Geographic coordinates use historical/derived OpenStreetMap features and village populations use historical Census PCA 2011 values. All operational capacities, stocks, the `3` training scenarios (`38,000 kg` dispatch budget, $\alpha = 0.60$, max `40` isolation days), and the `300` holdout scenarios (`seed=20261217`, 4 severity strata spanning `0–45` days) are **synthetic planning inputs**.
- **Scope caveat:** These are offline simulation benchmarks, **not** field validation, historical impact measurements, or real-world deployment outcomes.

### In-sample training set (3 synthetic Zanskar scenarios)

| Strategy | Allocated (kg) | Weighted Unmet (kg) | Worst Unmet (kg) | Min Coverage | Fairness Violations | Distance (kg-km) |
|---|---:|---:|---:|---:|---:|---:|
| `optimized` | 38,000.0 | 8,299.25 | 25,905.00 | 0.6000 | 0/15 | 506,713.9 |
| `gap` | 38,000.0 | 8,299.25 | 25,905.00 | 0.6325 | 0/15 | 538,782.6 |
| `operator` | 38,000.0 | 8,574.25 | 25,905.00 | 0.5211 | 1/15 | 481,980.0 |
| `population` | 38,000.0 | 8,692.50 | 25,905.00 | 0.5086 | 1/15 | 477,404.0 |
| `equal` | 38,000.0 | 9,554.25 | 25,905.00 | 0.4750 | 3/15 | 466,012.5 |

### Out-of-sample synthetic holdout (300 scenarios, zero reoptimization)

Frozen plans solved once on the 3 training scenarios were evaluated offline across 300 distinct synthetic holdout scenarios (weighted demand: `47,738.13 kg`; worst unmet: `46,975.00 kg` across all strategies):

| Strategy | Weighted Unmet (kg) | Mean Unmet (kg) | Weighted Fulfilled | Min Coverage | Fairness Violations |
|---|---:|---:|---:|---:|---:|
| `operator` | 8,694.85 | 10,477.58 | 0.8179 | 0.4632 | 162/1,481 |
| `population` | 8,716.04 | 10,494.88 | 0.8174 | 0.4521 | 174/1,481 |
| `optimized` | 8,727.56 | 10,514.85 | 0.8172 | 0.4138 | 189/1,481 |
| `gap` | 8,909.23 | 10,652.28 | 0.8134 | 0.4151 | 203/1,481 |
| `equal` | 9,176.83 | 10,900.75 | 0.8078 | 0.4222 | 193/1,481 |

**Unfavorable holdout observation:** Without reoptimization, `operator` (`8,694.85 kg`) and `population` (`8,716.04 kg`) achieved slightly lower weighted unmet demand and higher minimum coverage than `optimized` (`8,727.56 kg`) on the synthetic 300-scenario holdout, and every strategy incurred fairness violations below `0.60` because the frozen plans were constrained only on the 3 training scenarios (max `40` days) while holdout scenarios extended to `45` days with different relative isolation patterns.

### Solver runtime & stress checks

Measured on `n=20` warm runs after 1 cold-start run (monotonic timing):

| Component | Cold (ms) | Median (ms) | Mean (ms) | P95 (ms) | Max (ms) |
|---|---:|---:|---:|---:|---:|
| Full 5-strategy engine + evaluator | 147.25 | 137.42 | 145.72 | 194.97 | 196.89 |
| Optimizer (3-stage LP) | 44.05 | 39.90 | 41.00 | 53.15 | 58.19 |
| System baselines (3× 2-stage L1 LP) | 74.31 | 79.44 | 86.27 | 133.13 | 139.07 |

- Offline holdout evaluation (`5` strategies × `300` scenarios = `1,500` evaluations): `254.61 ms`.
- Stress checks recorded in [`WP12B_BENCHMARK_REPORT.md`](management/benchmarks/WP12B_BENCHMARK_REPORT.md): unreachable `COM_SANI` received exact `0.0 kg` across all four system strategies; tight `20,000 kg` dispatch bottleneck ($\alpha = 0.35$) solved optimally; infeasible $\alpha = 0.95$ returned `status: "infeasible"` with `plan: null` and `max_feasible_alpha: 0.6485`; expired deadline returned `timeout` and raised `SolverTimeoutError`.

---

## Technology Stack

Verified against [`frontend/package.json`](frontend/package.json), [`pyproject.toml`](pyproject.toml), [`requirements.txt`](requirements.txt), [`infrastructure/requirements-lambda.txt`](infrastructure/requirements-lambda.txt), [`infrastructure/Dockerfile`](infrastructure/Dockerfile), [`infrastructure/template.yaml`](infrastructure/template.yaml), and [`amplify.yml`](amplify.yml).

| Category | Technologies |
|---|---|
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, Lucide React, self-hosted `@fontsource` fonts (SIL OFL 1.1) |
| **Mapping & Charts** | MapLibre GL (AWS Open Data / Mapzen Terrarium elevation tiles), Recharts |
| **Backend** | Python 3.12, Pydantic v2, framework-agnostic HTTP router (`backend/router.py`), AWS Lambda adapter (`backend/handler.py`), `boto3` (container runtime) |
| **Optimization** | SciPy HiGHS (`linprog`), NumPy, NetworkX (`MultiGraph`) |
| **Validation** | JSON Schema Draft 2020-12 (`GEMINI.md` `0.1`), `jsonschema`, `rfc3339-validator`, Ajv, `ajv-formats` |
| **Testing** | `pytest`, Vitest, React Testing Library, Playwright, `@axe-core/playwright` |
| **Cloud Infrastructure** | AWS Amplify, Amazon API Gateway HTTP API v2, AWS Lambda (`linux/amd64` container image, `2048 MB`, `25s` timeout), Amazon ECR, Amazon S3 (AES256 weather cache), Amazon CloudWatch Logs (`7`-day retention), Docker, AWS SAM |

---

## Quick Start

### Clone and run the frontend in fixture-backed mock mode

Mock mode requires only **Node.js and npm** (no Python, Docker, or AWS credentials). It serves static `contracts/fixtures/` data during local development so you can explore the UI; it is **not** connected to the live HiGHS solver or backend API. Production builds (`npm run build`) forcibly disable mock mode.

```bash
git clone https://github.com/daksh-madaan5/WinterVault.git
cd WinterVault/frontend
npm ci
npm run dev:mock
```

Open `http://localhost:5173`. Unmatched edits in mock mode intentionally lock CSV export to match contract consistency rules.

### Set up Python tests (optional)

[`pyproject.toml`](pyproject.toml) requires Python `>=3.12,<3.13`. Using [`uv`](https://docs.astral.sh/uv/) from the repository root:

```powershell
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -e ".[dev]"
.venv\Scripts\python.exe contracts\scripts\generate_schema.py --check
.venv\Scripts\python.exe -m pytest
```

*(On macOS/Linux, replace `.venv\Scripts\python.exe` with `.venv/bin/python`.)*

### Full-stack local development (real backend)

There is no standalone native Python HTTP server (`uvicorn` / `server.py`) in `backend/`. To run the real backend HTTP API locally alongside Vite, use Docker Desktop and AWS SAM CLI (`sam local start-api` on `http://127.0.0.1:8000`). See [`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md) for Windows PowerShell automation (`start-local.ps1`, `stop-local.ps1`, `cleanup-local.ps1`), environment variables, and troubleshooting.

---

## API Overview

Routes verified against [`backend/router.py`](backend/router.py) and [`architecture/API_CONTRACT.md`](architecture/API_CONTRACT.md). All JSON responses use `{ "data": ..., "request_id": "..." }` on success or `{ "error": { "code", "message", "details" }, "request_id": "..." }` on failure.

| Method & Path | Purpose | Key Status Codes |
|---|---|---|
| `GET /health` | Liveness check, `schema_version` (`"0.1"`), and `solver_version` | `200` |
| `GET /v1/network` | Seeded Zanskar warehouse, junction, communities, roads, and defaults (`Cache-Control: public, max-age=300`) | `200`, `500` |
| `GET /v1/weather` | Open-Meteo / S3-cached contextual weather (`fresh`, `stale`, or `unavailable`) | `200`, `500` |
| `GET /v1/scenario/templates` | Seeded winter isolation scenario templates | `200`, `500` |
| `POST /v1/optimize` | Multi-scenario HiGHS solve, baselines, and infeasibility diagnostic (`128 KiB` cap, `Cache-Control: no-store`) | `200` (`optimal` / `infeasible` / `timeout` / `error`), `400`, `413`, `422`, `500` |
| `POST /v1/simulate` | Physical evaluation of operator-supplied allocations (`strategy: "operator"`, `Cache-Control: no-store`) | `200`, `400`, `413`, `422`, `503` (`SOLVER_TIMEOUT`), `500` |
| `OPTIONS /*` | CORS preflight | `204` |

Persistence endpoints (`GET /v1/plans/{id}` and `GET /v1/plans/{id}/export`) are deferred out of P0 and return `404 NOT_FOUND`. See [`architecture/API_CONTRACT.md`](architecture/API_CONTRACT.md) for complete envelopes, error codes, timeout budgets, and retry rules.

---

## Repository Structure

```text
WinterVault/
├── architecture/            # Blueprint 0.1 specs (PRD, API, data, engine, frontend, AWS, testing)
├── backend/                 # Lambda handler, HTTP router, config, and S3 weather-cache adapter
├── contracts/               # Generated JSON Schema 0.1, Pydantic/TS models, scripts, and fixtures
├── datasets/                # Representative Zanskar network seed, scenarios, and PROVENANCE.md
├── docs/
│   └── assets/              # Verified desktop screenshots used in README.md
├── frontend/                # React + TypeScript + Vite SPA, unit tests, and Playwright E2E suites
├── infrastructure/          # SAM template.yaml, Dockerfile, samconfig.toml, and AWS runbooks
├── management/              # ADRs, work packages, team plans, Link reports, handoffs, and benchmarks/
├── submission/              # Hackathon demo storyboard and submission checklist
├── tests/                   # Python unit (tests/unit/) and integration (tests/integration/) suites
├── tools/
│   ├── data/                # Zanskar seed loader and Open-Meteo weather adapter
│   ├── engine/              # Validation, graph, HiGHS optimizer, baselines, and evaluator
│   └── link/                # Phase L verification probes
├── AGENTS.md                # System Pilot workflow instructions
├── CLAUDE.md                # Project constitution and non-negotiable invariants
├── DESIGN.md                # Alpine Field Manual design specification
├── GEMINI.md                # Canonical JSON Schema Draft 2020-12 (0.1)
├── LOCAL_DEVELOPMENT.md     # Local Docker/SAM + Vite PowerShell workflow guide
├── amplify.yml              # AWS Amplify monorepo build configuration
├── findings.md              # Research sources and verification notes
├── progress.md              # Execution journal
├── pyproject.toml           # Python >=3.12,<3.13 project metadata and pytest config
├── requirements.txt         # Pinned root Python dependencies
├── start-local.ps1          # Windows PowerShell full-stack local launcher
├── stop-local.ps1           # Windows PowerShell session-scoped local stopper
├── cleanup-local.ps1        # Read-only dry-run / interactive Docker image cleanup helper
└── task_plan.md             # Master discovery and phase-gate record
```

*(Note: `management/benchmarks/` is kept at its original path because [`tests/integration/benchmark_runner.py`](tests/integration/benchmark_runner.py) writes directly to `REPO_ROOT / "management" / "benchmarks"`. `management/` governance records, `submission/`, and root control files are retained in place to preserve active references in `AGENTS.md`, `CLAUDE.md`, `DESIGN.md`, `datasets/PROVENANCE.md`, `infrastructure/Dockerfile.dockerignore`, and depth-2 relative links in historical reports.)*

---

## Data Provenance and Limitations

### Source attribution

- **Population (`historical`):** Census of India 2011 PCA TV (Kargil District `004`, Zanskar Subdistrict `00015`) — `© ORGI Digital Library, All Rights Reserved`. Historical baseline only; not current population.
- **Geography (`historical` / `derived`):** `© OpenStreetMap contributors` ([ODbL 1.0](http://opendatacommons.org/licenses/odbl/1-0/)).
- **Elevation relief tiles:** Mapzen / AWS Open Data Registry Terrain Tiles (SRTM, GMTED, ASTER).
- **Weather (`forecast`):** Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC-BY 4.0 non-commercial).
- **Operational defaults (`synthetic`):** Warehouse stock, dispatch capacity, community daily demand, initial stock, storage capacity, road capacities, road open/closed flags, and seeded isolation scenarios are synthetic planning assumptions.
- **Self-hosted typography:** `Bebas Neue`, `Inter`, `IBM Plex Mono`, and `Source Serif 4` via `@fontsource/*` under SIL OFL 1.1 ([`FONTS_OFL.md`](frontend/public/licenses/FONTS_OFL.md)).

See [`datasets/PROVENANCE.md`](datasets/PROVENANCE.md) for village-level Census/OSM matching decisions and simplifications.

### Known scope limitations

- **Representative region & scale:** One Zanskar case study (`5` communities, `1` warehouse, `1` junction, `9` roads). Schema `0.1` supports `1–12` communities, `0–30` junctions, `0–80` roads, and `1–20` scenarios per API request.
- **Single depot and single commodity:** Models one central warehouse (`WH_PADUM`) and one aggregate food-grain commodity, with no replenishment during an isolation window.
- **Static dispatch capacity & undirected roads:** `dispatch_capacity_kg` covers the entire dispatch window (not multiplied by `dispatch_window_days`). Roads model aggregate corridor flow, not truck routing or scheduling.
- **Weather & post-dispatch closures are contextual:** Open-Meteo may return `stale` or `unavailable` when upstream calls fail. Neither weather data nor `post_dispatch_closed_road_ids` predicts closures or computes isolation days.
- **Ephemeral demo & read-only planning:** Public demo runs are unauthenticated and not persisted. No physical dispatch, inventory mutation, or messaging is performed.
- **No safety certification or nutritional guidance:** Ration-program planning aid only; not certified for operational emergency safety decisions or complete nutritional planning.

---

## Documentation

| Document | Purpose |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | Project constitution and non-negotiable invariants |
| [`GEMINI.md`](GEMINI.md) | Canonical JSON Schema Draft 2020-12 (`0.1`) |
| [`DESIGN.md`](DESIGN.md) | Alpine Field Manual visual and interaction specification |
| [`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md) | Full-stack local Docker/SAM + Vite guide (Windows PowerShell) |
| [`architecture/SYSTEM_ARCHITECTURE.md`](architecture/SYSTEM_ARCHITECTURE.md) | System boundaries and end-to-end data flow |
| [`architecture/API_CONTRACT.md`](architecture/API_CONTRACT.md) | HTTP endpoints, envelopes, timeouts, and retry policy |
| [`architecture/DATA_CONTRACTS.md`](architecture/DATA_CONTRACTS.md) | Field semantics, provenance, and cross-record rules |
| [`architecture/OPTIMIZATION_ENGINE.md`](architecture/OPTIMIZATION_ENGINE.md) | LP formulation, tolerances, diagnostics, and baselines |
| [`architecture/AWS_INFRASTRUCTURE.md`](architecture/AWS_INFRASTRUCTURE.md) | AWS P0 infrastructure specification |
| [`architecture/TESTING_PROTOCOL.md`](architecture/TESTING_PROTOCOL.md) | Verification and regression protocol |
| [`datasets/PROVENANCE.md`](datasets/PROVENANCE.md) | Census/OSM matching, attribution, and synthetic assumptions |
| [`management/DECISIONS.md`](management/DECISIONS.md) | Accepted ADRs (`001`–`013`) and process amendments |
| [`management/benchmarks/WP12B_BENCHMARK_REPORT.md`](management/benchmarks/WP12B_BENCHMARK_REPORT.md) | Full `WP12-B` benchmark and 300-scenario holdout report |
| [`infrastructure/DEPLOY_RUNBOOK.md`](infrastructure/DEPLOY_RUNBOOK.md) | Gated AWS backend deployment procedure |
| [`infrastructure/ROLLBACK_RUNBOOK.md`](infrastructure/ROLLBACK_RUNBOOK.md) | CloudFormation and ECR rollback procedure |
| [`infrastructure/CLEANUP_RUNBOOK.md`](infrastructure/CLEANUP_RUNBOOK.md) | AWS resource teardown procedure |

---

## Contributors and Licensing

### Contributors

Verified from repository Git history and [`management/TEAM_EXECUTION_PLAN.md`](management/TEAM_EXECUTION_PLAN.md):

- **Daksh Madaan** (`daksh-madaan5`) — Shared contracts and validation (`WP03`), graph/LP modeling (`WP04`), Zanskar data and weather pipeline (`WP02`), Python integration (`WP12-A`).
- **Aryan Bagchi** (`Aryan1736`) — Independent evaluator (`WP06-A`), HiGHS optimizer (`WP05`), iterative water-filling baselines (`WP06-B`), reproducible benchmarking (`WP12-B`).
- **Srinivash Panda** (`srinivash`) — AWS/Docker/SAM foundation (`WP01`), backend API and S3 cache (`WP07`), AWS infrastructure (`WP11`), backend integration (`WP12-C`), Amplify deployment config.
- **Pankaj** (`PKSMR`) — Frontend shell and API client (`WP10`), scenario builder and map (`WP08`), comparison analytics and CSV export (`WP09`), Playwright E2E and accessibility (`WP12-D`), release/submission (`WP14`).

### License

No repository `LICENSE` file is currently present. Licensing is a **pending maintainer decision**; third-party data and bundled fonts retain their respective licenses listed under [Data Provenance and Limitations](#data-provenance-and-limitations).
