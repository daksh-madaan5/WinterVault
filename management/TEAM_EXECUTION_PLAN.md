# WinterVault — Team Execution Plan (`PROC-002`)
Status: ACTIVE (2026-12-17) | Blueprint `0.1` Frozen | Authority: `PROC-001` + `PROC-002` (`management/DECISIONS.md`)

Concise authoritative reference for team ownership, parallel execution queues, dependency readiness, non-idling rules, and Dec 17–20 internal milestones. Canonical schemas remain in `GEMINI.md` (`0.1`) and detailed per-package specs remain in `management/WORK_PACKAGES.md`.

---

## 1. Current Baseline & Immediate Gate

- **Actual verified state (2026-12-17):**
  - `main` (`7f62e37`) holds Blueprint `0.1`, `PROC-001`, Link data probes (`Open-Meteo`, `Census PCA 2011`, `OSM`), Python `3.12.10` scientific Link, and cross-language JSON Schema Link.
  - `feature/wp03-contracts` (`58ec58b`) holds Daksh's `WP03` implementation (`contracts/`, `tools/engine/validation.py`, `tests/unit/test_validation.py`, `management/handoffs/WP03.md`) with `87` pytest tests, schema drift check, and `35/35` TS/Ajv fixture checks verified — **pending merge into `main`**.
  - **No other implementation packages are complete.**
- **Immediate action before opening feature branches:** Merge `feature/wp03-contracts` (`58ec58b`) into `main`. (`WP01` does not depend on `WP03` and starts immediately from `main`.)

---

## 2. Engineer Queues & Priorities

| Engineer | Ordered package queue & branches | Shared integration ownership |
|---|---|---|
| **Daksh** | 1. Merge `WP03` (`feature/wp03-contracts`) -> `main`<br>2. `WP04` (`feature/wp04-graph`) — **publish early interface/usable graph checkpoint**<br>3. `WP02` (`feature/wp02-data`)<br>4. `WP12-A` (`feature/wp12-integration`) | Shared contracts (`contracts/`, `GEMINI.md` governance), `tools/engine/__init__.py`, root Python dependency manifest, E2E harness (`test_end_to_end.py`) |
| **Aryan** | 1. `WP06-A` (`feature/wp06a-evaluator`) — **requires `WP03` only; do NOT wait for `WP04`**<br>2. `WP05` (`feature/wp05-optimizer`) — start against frozen `WP04` interface + doubles; integrate real `WP04`<br>3. `WP06-B` (`feature/wp06b-baselines`) — start against frozen `WP04` interface + doubles; integrate real `WP04`<br>4. `WP12-B` (`feature/wp12b-benchmark`) | Mathematical engine (`optimizer.py`, `evaluator.py`, `baselines.py`) and numerical regression/benchmark tests (`test_benchmark.py`) |
| **Srinivash** | 1. `WP01` (`link/aws-foundation`) — remaining AWS/Docker/SAM/Lambda smoke checks (**start immediately**; switch to `WP07` local mocks if blocked)<br>2. `WP07` (`feature/wp07-backend`) — locally mocked `WP02`/`WP04`–`WP06`/S3<br>3. `WP11` (`feature/wp11-infrastructure`) — **gated by `WP01` + account-owner approval + `WP07`**<br>4. `WP12-C` (`feature/wp12c-cloud-tests`) | Infrastructure manifests (`infrastructure/`), backend configuration (`backend/`), deployment & cloud smoke (`test_backend_integration.py`) |
| **Pankaj** | 1. `WP10` (`feature/wp10-frontend-shell`) — **uses `WP03` synthetic fixtures; no backend/AWS wait**<br>2. `WP08` (`feature/wp08-scenarios-map`)<br>3. `WP09` (`feature/wp09-results`)<br>4. `WP12-D` (`feature/wp12d-browser-tests`)<br>5. `WP14` (`release/submission`) — **keep Dec 20 primarily for video & submission** | Frontend shared manifests (`frontend/package.json`), `WorkspaceState` (`frontend/src/app/`), API client/mock adapter (`frontend/src/services/`), Playwright suite (`frontend/tests/e2e/`) |

- **`WP13` (Deferred):** No owner required until P0 passes and the team explicitly approves expansion.

---

## 3. Dependency Readiness Snapshot

- **Ready right now (from `main`):** `WP01` (Srinivash).
- **Ready immediately after `WP03` merges to `main`:**
  - Daksh: `WP04` (and `WP02` if needed/reassigned, or after `WP04` checkpoint).
  - Aryan: `WP06-A` (then `WP05` and `WP06-B` via frozen `WP04` interfaces + test doubles).
  - Srinivash: locally mocked `WP07` (switch here immediately if `WP01` hits install/auth/download delays).
  - Pankaj: `WP10` (using `contracts/fixtures/` and `contracts/ts/`).
- **No global AWS gate applies to local development.** Only `WP11` and `WP12-C` live cloud smoke remain locked behind `WP01` AWS/Docker/SAM Link verification and explicit account-owner authorization.
- **AWS account separation:** AWS account ownership and cloud-resource authorization are separate from package ownership. Do not assume Srinivash owns an AWS account; coordinate authorized IAM/profile access without sharing credentials.

---

## 4. Non-Idling, Ownership & Workflow Rules

1. **Never idle behind avoidable blockers:** Check frozen interfaces/mocks -> finish independent logic & unit tests -> advance your queue -> claim an unstarted ready package (recording transfer in `management/WORK_PACKAGES.md` via Daksh) -> assist a teammate on a separable submodule/test suite with exclusive file ownership.
2. **One active owner per file:** Never allow two engineers to edit the same file simultaneously. Record transfers before overlapping implementation begins.
3. **Decentralized routine merges:** Each package owner integrates reviewed, tested work within their own scope; do not funnel every routine approval through Daksh. Shared contract changes (`GEMINI.md`, `contracts/`), solver-policy changes (`OPTIMIZATION_ENGINE.md`), and cloud spending keep existing approval gates.
4. **Antigravity chat & branch discipline:**
   - Start each independent WP in a **NEW Antigravity chat** and its assigned Git branch.
   - Continue that same chat for fixes, tests, and checkpoint commits; close it once the package is accepted and merged.
   - Publish early, tested interface checkpoints to `main` (especially `WP04`, `WP06-A`, `WP10`).
   - Never force-push, discard teammate work, or expose secrets.
5. **Scheduling honesty:** A 90–95% parallel utilization target is a scheduling goal, never a fabricated progress metric.

---

## 5. Internal Target Milestones (IST, Not Guaranteed)

- **December 17:** Merge `WP03` into `main`; all four engineers actively developing; prioritize `WP04` graph and `WP10` frontend interfaces; start `WP01` AWS Link checks and `WP07` mocked backend work.
- **December 18:** Target working graph, optimizer, evaluator, baselines, prepared Zanskar seed, local API, and connected frontend; target AWS MVP deployment subject to `WP01` prerequisites and account-owner approval.
- **December 19:** Complete P0 functionality; integrate (`WP12-A`..`D`) and benchmark (`WP12-B`); resolve regressions; freeze the demo scenario and release candidate; **redistribute any unfinished coding work so Pankaj is free from coding before Dec 20**.
- **December 20:** Record demo video (`< 3 min`), finalize writeup, run signed-out verification, and submit (`WP14` by Pankaj); other engineers handle release-blocking issues only.
