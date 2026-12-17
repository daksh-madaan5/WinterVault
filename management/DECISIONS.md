# Architecture decision records
Status: **ACCEPTED (Blueprint 0.1 frozen 2026-12-17; Process Amendment PROC-001 approved 2026-12-17)**. Recorded human approvals apply to ADRs `001`–`013` (with the explicit resolutions and amendments below) and Process Amendment `PROC-001`.

| ADR | Decision | Reason / consequence | Status |
|---|---|---|---|
| 001 | Single Zanskar region, one warehouse, one food grain; no replenishment during scenario | Limits P0 scope; advisory prototype, not full operations system | Accepted (2026-12-17) |
| 002 | SciPy HiGHS LP + explicit bidirectional edge flow | Native `linux/amd64` deployment required; aggregate flows, not truck routes | Accepted (2026-12-17) |
| 003 | Operator-entered isolation days/weights; weather and post-dispatch closures contextual only | No calibrated road-closure predictions; weather/post-dispatch roads never infer isolation days | Accepted (2026-12-17) |
| 004 | Hard minimum coverage across scenarios; diagnostic max feasible target | No silent relaxation; returns explicit `infeasible` with diagnostic bound | Accepted (2026-12-17) |
| 005 | Lexicographic unmet, shipment quantity, kg-km objectives (up to 10 LPs sharing `10s` deadline) | Avoid surplus and cycles; exact tolerances pinned in ADR 012 | Accepted (2026-12-17) |
| 006 | P0 AWS: Lambda Python 3.12 container (`linux/amd64`), API Gateway HTTP API, ECR, SAM, Amplify Hosting, CloudWatch, S3 weather cache (graceful fallback); DynamoDB, EventBridge, SQS deferred | Meaningful AWS computation; account, region, concurrency quota, and Docker verification required in Phase L | Accepted (2026-12-17) |
| 007 | Public read-only seeded judge mode, ephemeral compute, client-side CSV export | No anonymous mutable inventory; no authentication requirement in P0 | Accepted (2026-12-17) |
| 008 | Claude API and Amazon Bedrock deferred / disabled for P0 | Zero mandatory LLM or core runtime AI dependency | Accepted (2026-12-17) |
| 009 | Canonical JSON Schema `0.1` in `GEMINI.md` (solver payload), semantics in `DATA_CONTRACTS.md`, HTTP/resource contracts in `API_CONTRACT.md` | Contract-first; shared Pydantic/TypeScript models and fixtures generated from `0.1` | Accepted (2026-12-17) |
| 010 | Baselines use L1 physical-feasibility projection + min-distance flow, no hard equity constraint | Honest comparison under identical resources; target allocation rule pinned in ADR 013 | Accepted (2026-12-17) |
| 011 | **Option 1 Accepted:** Required `warehouse_operational_source` (`Source`) on `OptimizationRequest` | Self-contained provenance in `input_sha256`, exports, and UI; preserve mixed/unchanged provenance honestly | Accepted — Option 1 (2026-12-17) |
| 012 | **Amended Option 3 Accepted:** ULP-safe lexicographic tolerance $\max(10^{-7}, \min(10^{-2}, 10^{-9} \cdot |Z^*|))\text{ kg}$, per-constraint feasibility tolerance $\max(10^{-6}, \min(10^{-3}, 10^{-9} \cdot \text{scale}))\text{ kg}$, ratio tolerance $10^{-8}$, flow omission $10^{-7}\text{ kg}$ | Prevents food sacrifice and float64 ULP collapse; final serialized plan verified after clamping/netting/omission; requires solver verification in implementation | Accepted — Amended Option 3 (2026-12-17) |
| 013 | **Option 2 Accepted:** Deterministic iterative water-filling for `population`, `equal`, and `gap` baseline targets + L1 projection & min-distance flow | Redistributes capped surplus across eligible reachable communities in sorted ID order; documents unused stock honestly | Accepted — Option 2 (2026-12-17) |

---

## Detailed accepted ADR resolutions (`011`–`013`)

### ADR 011 — Warehouse-level operational provenance (`ACCEPTED — Option 1`)
- **Owner / Date:** Blueprint Finalization / 2026-12-17 | **Status:** Accepted (Option 1) | **Approval ref:** User authorization (2026-12-17)
- **Context:** `PRD.md` and `DATA_PIPELINE.md` require visible source badges (`historical`, `forecast`, `operator`, `synthetic`, `derived`) for all operational inputs, including warehouse stock and dispatch capacity. `GEMINI.md` `0.1-draft` lacked a `Source` object on `OptimizationRequest` for `available_stock_kg` and `dispatch_capacity_kg`.
- **Decision (Option 1):** Add required `warehouse_operational_source` of type `Source` to `OptimizationRequest` in `GEMINI.md` (`0.1`).
  - Preserve source information when operational values are edited. Never relabel unchanged `synthetic` or `historical` values as verified real operational data.
  - Where grouped fields have mixed provenance (such as `warehouse_operational_source` over `available_stock_kg`/`dispatch_capacity_kg`, `Community.operational_source` over `daily_demand_kg`/`current_stock_kg`/`storage_capacity_kg`, or `Road.operational_source` over `dispatch_capacity_kg`/`dispatch_open`), explicitly preserve or describe the constituent sources (e.g., citing both the operator-edited field and the preserved synthetic/historical seed fields in `reference`) instead of assigning a misleading provenance label.
- **Consequences:** Every `OptimizationRequest` snapshot is self-contained for `input_sha256` hashing, API logs, UI provenance display, and CSV export.
- **Affected contracts:** `GEMINI.md`, `architecture/DATA_CONTRACTS.md`, `architecture/API_CONTRACT.md`, `architecture/FRONTEND_SPEC.md`, `architecture/TESTING_PROTOCOL.md`, `contracts/`.
- **Required tests:** Updated `0.1` schema validation, `test_validation.py` fixtures (rejecting missing/invalid `warehouse_operational_source`), and provenance-preservation tests on partial edits.

### ADR 012 — Numerical tolerances for lexicographic stages and evaluator (`ACCEPTED — Amended Option 3`)
- **Owner / Date:** Blueprint Finalization / 2026-12-17 | **Status:** Accepted (Amended Option 3) | **Approval ref:** User authorization (2026-12-17)
- **Context:** A large relative tolerance (`1e-6 * Z1*`) inside Stage 2/3 would sacrifice `100 kg` of food at `Z1* = 1e8 kg`, while a strictly constant `1e-7 kg` vanishes below IEEE-754 `float64` ULP above `1e9 kg` ($\text{ulp}(1.08 \times 10^{10}) \approx 1.91 \times 10^{-6}\text{ kg}$).
- **Decision (Amended Option 3):** Adopt the following numerical policy:
  - **Lexicographic tolerance:** $\epsilon_{\text{lex}}(Z^*) = \max(10^{-7},\, \min(10^{-2},\, 10^{-9} \cdot |Z^*|))\text{ kg}$. (Note: weighted shortage tolerance limits degradation of the weighted objective; it does **not** guarantee the same unweighted delivery tolerance for every individual community.)
  - **Physical feasibility tolerance:** $\epsilon_{\text{feas}}(\text{scale}) = \max(10^{-6},\, \min(10^{-3},\, 10^{-9} \cdot \text{scale}))\text{ kg}$, where `scale` is defined **per physical constraint**, not globally.
  - **Dimensionless ratio tolerance:** $10^{-8}$ (for coverage ratios, $\alpha$ comparisons, and dimensionless scenario-weight sum verification).
  - **Flow omission threshold:** $10^{-7}\text{ kg}$ (emitted flows strictly $> 10^{-7}\text{ kg}$ after edge netting).
  - **Zero invariants:** Unreachable community allocations must be **exact `0.0`** in serialized output. Closed roads (`dispatch_open == false`) must **never** have emitted positive flows.
  - **Post-serialization verification:** Verify the **final serialized plan** after all clamping, netting, and omitted-flow transformations. If the final plan fails independent feasibility or objective verification, return an explicit solver error (`status = "error"`, `plan = null`, `baselines = []`, `maximum_feasible_minimum_coverage = null`). Never silently relax constraints or inflate tolerances.
  - **Implementation caveat:** These numerical policies require actual HiGHS solver verification during Architect implementation (`WP05`/`WP06`).
- **Affected contracts:** `architecture/OPTIMIZATION_ENGINE.md`, `architecture/TESTING_PROTOCOL.md`, `architecture/DATA_CONTRACTS.md`.
- **Required tests:** `test_optimizer.py` and `test_evaluator.py` regression cases covering tiny-scale (`0.01 kg`), large-scale (`1e8 kg` and max `1.08e10 kg` unmet), zero-objective (`Z1* = 0`), known-answer cases, unreachable exact `0.0`, closed-road zero flows, and post-transformation verification failure handling.

### ADR 013 — Baseline target allocation via iterative water-filling (`ACCEPTED — Option 2`)
- **Owner / Date:** Blueprint Finalization / 2026-12-17 | **Status:** Accepted (Option 2) | **Approval ref:** User authorization (2026-12-17)
- **Context:** `population`, `equal`, and `gap` baselines allocate a dispatch budget $B = \min(S_{\text{avail}}, C_{\text{disp}})$ under per-community caps. Single-pass capping leaves surplus budget unallocated when one community hits its cap, whereas iterative water-filling redistributes remaining budget to eligible uncapped communities.
- **Decision (Option 2):** Use **deterministic iterative water-filling** for `population`, `equal`, and `gap` (`forecast-gap`) baseline targets:
  - Exclude unreachable communities from delivery targets ($t_i = 0$).
  - Redistribute remaining budget among eligible uncapped communities according to the original strategy weights, removing capped communities from subsequent redistribution rounds.
  - For `gap`, do not allocate beyond the positive weighted requirement gap $g_i = \max(0, \sum_s p_s D_{is} - b_i)$ or useful storage capacity $K_i - b_i$. Explicitly handle zero-weight and zero-gap cases ($t_i = 0$ immediately if no eligible community has positive weight and positive ceiling).
  - Iterate over sorted community IDs with bounded termination ($\le |\mathcal{C}|$ rounds).
  - Retain two-stage L1 projection into the physically feasible flow network and minimum-distance tie-breaking.
  - Baselines respect identical physical resources and scenarios, but are not required to satisfy the optimized plan's hard equity target (`minimum_coverage_target`).
  - Document any remaining unused stock caused by physical constraints or projection behavior; never exaggerate improvements by comparing only against intentionally weak allocation strategies.
- **Affected contracts:** `architecture/OPTIMIZATION_ENGINE.md`, `architecture/TESTING_PROTOCOL.md`, `architecture/FRONTEND_SPEC.md`.
- **Required tests:** `test_baselines.py` known-answer water-filling redistribution, unreachable exclusion, `gap` positive-gap/storage capping, zero-weight/zero-gap, L1 projection, and unused-stock tests.

## ADR template
ID / date / owner / status (proposed, accepted, superseded) / context / decision / alternatives / consequences / affected contracts / required tests / explicit approval reference. Record only actual approval. Material changes require SOP update before code. Routine in-contract implementation does not require ADR.

---

## Approved process amendments

### PROC-001 — Dependency-aware implementation readiness gates (`ACCEPTED — 2026-12-17`)
- **Owner / Date:** Human Owner / 2026-12-17 | **Status:** Accepted (2026-12-17) | **Approval ref:** User authorization (2026-12-17, Dependency-Aware Implementation Gate Amendment)
- **Context:** The original Blueprint `0.1` global Architect implementation gate blocked all local work packages while unrelated AWS/Docker/SAM verification remained pending. Phase L data acquisition (`management/LINK_REPORT.md`), Python `3.12.10` scientific foundation (`management/link/PYTHON_FOUNDATION.md`, commit `49ac1b9` / PR `#1` merge `742e141`), and cross-language JSON Schema `0.1` verification (`management/link/CONTRACT_COMPATIBILITY.md`, commit `9be634d` / merge `67de208`) have now passed.
- **Decision:** Replace the global Architect implementation gate with **package-specific readiness gates**:
  - **`WP03` authorized immediately (assigned to Daksh):** Blueprint `0.1` approval, Python scientific verification, and cross-language JSON Schema `0.1` verification are complete.
  - **Dependency-aware local implementation:** Other local implementation packages (`WP02`, `WP04`–`WP10`) may begin when their actual package dependencies, frozen interfaces, and relevant Link prerequisites are satisfied. No engineer should wait for an unrelated work package.
  - **Mock-based local development:** Mock-based frontend (`WP08`–`WP10`) and backend (`WP07`) development does not require live AWS connectivity.
  - **Cloud lock preserved:** AWS deployment (`WP11`) and cloud-dependent verification (`WP12` live AWS smoke) remain **locked** until their specific Link checks (`WP01` AWS/Docker/SAM) pass and account-owner authorization is obtained.
  - **Honesty & autonomy:** No engineer may mark unperformed checks as passed. Routine in-contract engineering decisions do not require additional approval.
- **Preserved invariants:** Blueprint `0.1`, `GEMINI.md` (`0.1`), all accepted business logic, mathematical policies (`ADRs 001`–`013`), schema contracts, and AWS architecture remain unchanged. Historical audit, review, finalization, and Link verification reports remain unchanged.
- **Affected governance & SOP files:** `task_plan.md`, `AGENTS.md`, `CLAUDE.md`, `management/WORK_PACKAGES.md`, `management/DECISIONS.md`, `management/INTEGRATION_PLAN.md`, `architecture/SYSTEM_ARCHITECTURE.md`, `architecture/API_CONTRACT.md`, `architecture/DATA_PIPELINE.md`, `architecture/FRONTEND_SPEC.md`, `architecture/OPTIMIZATION_ENGINE.md`, `architecture/PRD.md`, `architecture/TESTING_PROTOCOL.md`, `README.md`, `progress.md`.