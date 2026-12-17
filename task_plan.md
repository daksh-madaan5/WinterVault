# WinterVault — Master task plan
Updated: 2026-12-17 | Blueprint approval: APPROVED (v0.1, 2026-12-17) | Phase L: IN PROGRESS (Data, Python & Contract Schema PASS; AWS/Docker/SAM PENDING) | Architect gate: DEPENDENCY-AWARE (PROC-001: WP03 AUTHORIZED — Daksh; AWS deployment LOCKED)

## Discovery (approved 2026-12-17 under reduced P0 scope)
| Question | Approved answer | Status |
|---|---|---|
| North Star | Give a regional supply officer a feasible, auditable winter food-grain prepositioning plan (representative Zanskar region, 1 warehouse, 1 commodity, up to 12 communities) that minimizes weighted shortages while respecting equitable coverage and transport/storage constraints. | Approved |
| Integrations | P0 AWS: Lambda Python 3.12 container (`linux/amd64`), API Gateway HTTP API, ECR, AWS SAM, Amplify Hosting, CloudWatch, S3 weather cache with graceful fallback; Open-Meteo, Census/OSM. DynamoDB, EventBridge, SQS, Claude API, and Bedrock are deferred out of P0. AWS access, budget, region, Python, Docker, SAM CLI, and weather connection remain unverified until Phase L. | Approved (P0 scope) |
| Source of truth | Versioned public geography and historical population; operator-confirmed/synthetic operational inputs with `warehouse_operational_source`; immutable submitted request snapshot is authoritative for each run (`input_sha256`); bundled `datasets/` seed + S3 weather cache with graceful fallback. | Approved |
| Delivery payload | Public judge demo with immutable seed data, ephemeral computations, browser dashboard (map, scenarios, allocations, iterative water-filling baseline comparison, explanations, CSV export disabled when stale); public repo, short writeup and YouTube demo under 3 minutes. | Approved |
| Behavioral rules | Deterministic SciPy HiGHS, no guessed stock/closures, no live closure predictions, weather & post-dispatch road closures never calculate isolation days, one commodity, hard minimum coverage target with explicit infeasibility diagnostics, no automatic dispatch, no auth requirement, no mandatory LLM, bounded costs/retries, SOP first. | Approved |

## Approval record (human only)
- Discovery answers approved by: Team / Human owner (2026-12-17, subject to reduced P0 scope)
- `GEMINI.md` payload version approved: `0.1` (2026-12-17, with `ADR 011` Option 1 `warehouse_operational_source`)
- Blueprint/SOPs approved: `Blueprint 0.1` (2026-12-17, ADRs `001`–`013` accepted with `ADR 011` Option 1, `ADR 012` Amended Option 3, `ADR 013` Option 2, and 9 targeted corrections)
- Explicit permission to unlock Phase L: **AUTHORIZED (IN PROGRESS — Partial Link checks complete 2026-12-17; Open-Meteo, Census PCA 2011, OSM Zanskar, Python scientific foundation, and cross-language JSON Schema `0.1` compatibility PASS; Docker, SAM CLI, and AWS auth BLOCKED/NOT RUN; see `management/LINK_REPORT.md`, `management/link/PYTHON_FOUNDATION.md`, and `management/link/CONTRACT_COMPATIBILITY.md`)** (AWS resource creation and paid smoke deployment require separate account-owner confirmation)
- Architect / implementation gate (**Process Amendment `PROC-001`, approved 2026-12-17**): Global Architect gate replaced by **package-specific readiness gates** (`management/DECISIONS.md` `PROC-001`, `management/WORK_PACKAGES.md`). Blueprint `0.1`, all accepted business logic, mathematical policies, schema contracts (`GEMINI.md` `0.1`), and AWS architecture remain preserved.
  - **`WP03` — AUTHORIZED immediately (assigned to Daksh):** Blueprint `0.1` approval, Python scientific verification, and cross-language JSON Schema `0.1` verification are complete.
  - **Other local implementation packages (`WP02`, `WP04`–`WP10`):** May begin when their actual package dependencies, frozen interfaces, and relevant Link prerequisites are satisfied (no engineer should wait for an unrelated work package; mock-based frontend and backend development does not require live AWS connectivity; routine in-contract decisions require no additional approval).
  - **AWS deployment (`WP11`) & cloud-dependent verification (`WP12` live AWS smoke):** Remain **LOCKED** until their specific AWS/Docker/SAM Link checks (`WP01`) pass and account-owner authorization is obtained. No engineer may mark unperformed checks as passed.

## Phases and exit gates
- [x] Protocol 0: initialize memory and constitution; prepare draft documents.
- [x] B: confirm discovery, reduced P0 scope, formulas and payload (`GEMINI.md` `0.1`, ADRs `001`–`013` resolved, 9 targeted corrections); freeze Blueprint `0.1`.
- [ ] L: verify AWS identity/region/credits/`get-account-settings` (with owner confirmation before creating cloud resources), Python 3.12 (PASS), Docker `linux/amd64` + SAM CLI, SciPy native Lambda smoke, Open-Meteo request/units and Census/OSM data sources (PASS), and cross-language JSON Schema `0.1` compatibility (PASS); record sanitized evidence. Specific AWS/Docker/SAM Link checks and account-owner authorization must pass before unlocking AWS deployment (`WP11`) and cloud-dependent verification; completed Python/schema/data Link checks already satisfy prerequisites for eligible local packages (`PROC-001`).
- [ ] A: approved `0.1` schemas/fixtures, deterministic graph, solver, baselines, independent evaluator, API, integration tests; P0 end-to-end local and cloud flow.
- [ ] S: scenario UX, map provenance, error/stale/race states, comparison charts, CSV export, accessibility and browser tests.
- [ ] T: deployed demo, observability, rollback and cleanup plan, submission proof.

## Suggested milestone targets (IST, not guaranteed)
- Dec 17: Blueprint approval, connectivity proof, frozen schemas and initial fixture.
- Dec 18: working solver and integrated cloud MVP; prioritize this over visual polish.
- Dec 19: finish P0, benchmark, regression tests, freeze demo scenario and record assets.
- Dec 20: video, signed-out verification, writeup and submission by internal target 21:00 IST. Official cutoff midnight at end of Dec 20; verify portal.

## Scope protection
One representative Zanskar region, one warehouse, one commodity, up to 12 communities; no real dispatch, no calibrated closure prediction, no integer vehicle routing, no auth requirement, no mandatory AI; DynamoDB/EventBridge/SQS/Claude/Bedrock deferred. Work packages follow package-specific readiness gates and assignments in `management/WORK_PACKAGES.md` (`WP03` authorized and assigned to Daksh; remaining packages assigned as their readiness gates open).
