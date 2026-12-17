# WinterVault — Master task plan
Updated: 2026-12-17 | Blueprint approval: APPROVED (v0.1, 2026-12-17) | Phase L: IN PROGRESS (Data, Python & Contract Schema PASS; AWS/Docker/SAM PENDING — Srinivash) | Architect gate: DEPENDENCY-AWARE (`PROC-001` & `PROC-002` ACTIVE: `WP03` tests verified on `feature/wp03-contracts`, pending merge to `main`; 4-engineer parallel execution authorized; AWS deployment LOCKED)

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
- Architect / implementation gate (**Process Amendments `PROC-001` & `PROC-002`, approved 2026-12-17**): Global Architect gate replaced by **package-specific readiness gates** (`management/DECISIONS.md` `PROC-001`, `PROC-002`, `management/WORK_PACKAGES.md`, `management/TEAM_EXECUTION_PLAN.md`). Blueprint `0.1`, all accepted business logic, mathematical policies, schema contracts (`GEMINI.md` `0.1`), and AWS architecture remain preserved.
  - **`WP03` (Daksh):** Implemented and unit/schema/TS-verified on `feature/wp03-contracts` (`58ec58b`), pending merge into `main`.
  - **Team allocation (`PROC-002`):** Daksh (`WP03`, `WP04`, `WP02`, `WP12-A`), Aryan (`WP06-A`, `WP05`, `WP06-B`, `WP12-B`), Srinivash (`WP01`, `WP07`, `WP11`, `WP12-C`), and Pankaj (`WP10`, `WP08`, `WP09`, `WP12-D`, `WP14`); `WP13` deferred. Local packages begin as soon as their start dependencies / frozen interfaces are satisfied (no engineer waits for unrelated work or live AWS connectivity; routine in-contract decisions require no extra approval).
  - **AWS deployment (`WP11`) & cloud-dependent verification (`WP12-C` live AWS smoke):** Remain **LOCKED** until `WP01` AWS/Docker/SAM Link checks pass and explicit account-owner authorization is obtained (AWS account ownership is separate from package ownership). No engineer may mark unperformed checks as passed.

## Phases and exit gates
- [x] Protocol 0: initialize memory and constitution; prepare draft documents.
- [x] B: confirm discovery, reduced P0 scope, formulas and payload (`GEMINI.md` `0.1`, ADRs `001`–`013` resolved, 9 targeted corrections); freeze Blueprint `0.1`.
- [ ] L: verify AWS identity/region/credits/`get-account-settings` (with owner confirmation before creating cloud resources), Python 3.12 (PASS), Docker `linux/amd64` + SAM CLI, SciPy native Lambda smoke, Open-Meteo request/units and Census/OSM data sources (PASS), and cross-language JSON Schema `0.1` compatibility (PASS); record sanitized evidence. Specific AWS/Docker/SAM Link checks and account-owner authorization must pass before unlocking AWS deployment (`WP11`) and cloud-dependent verification; completed Python/schema/data Link checks already satisfy prerequisites for eligible local packages (`PROC-001`).
- [ ] A: approved `0.1` schemas/fixtures, deterministic graph, solver, baselines, independent evaluator, API, integration tests; P0 end-to-end local and cloud flow.
- [ ] S: scenario UX, map provenance, error/stale/race states, comparison charts, CSV export, accessibility and browser tests.
- [ ] T: deployed demo, observability, rollback and cleanup plan, submission proof.

## Internal milestone targets (IST, not guaranteed)
- Dec 17: Integrate `WP03` into `main`; all four engineers actively developing (`WP04`, `WP06-A`, `WP01`/`WP07` local mocks, `WP10`); prioritize graph and frontend interfaces; start AWS Link checks and mocked local backend work.
- Dec 18: Target working graph, optimizer, evaluator, baselines, prepared Zanskar seed, local API, and connected frontend; target AWS MVP deployment subject to `WP01` prerequisites and account-owner approval.
- Dec 19: Complete P0 functionality, integrate and benchmark, resolve regression issues, freeze demo scenario and release candidate, and free Pankaj from coding responsibilities (redistributing any unfinished coding beforehand).
- Dec 20: Video (`< 3 min`), writeup, signed-out verification, and submission by internal target 21:00 IST (other engineers handle only release-blocking issues). Official cutoff midnight at end of Dec 20; verify portal.

## Scope protection
One representative Zanskar region, one warehouse, one commodity, up to 12 communities; no real dispatch, no calibrated closure prediction, no integer vehicle routing, no auth requirement, no mandatory AI; DynamoDB/EventBridge/SQS/Claude/Bedrock deferred (`WP13`). Work packages follow package-specific readiness gates and final `PROC-002` ownership in `management/WORK_PACKAGES.md` and `management/TEAM_EXECUTION_PLAN.md`.
