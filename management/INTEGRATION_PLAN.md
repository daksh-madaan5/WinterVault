# Integration plan
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; Process Amendments `PROC-001` & `PROC-002` active | Updated 2026-12-18 against `main` (`2bdb40b93579246eeb37791a57796b192254e096`): local backend/frontend integration & local live-backend smoke COMPLETE (`260/260` pytest, `50/50` Vitest, `13/13` Playwright E2E, `1/1` local `07-live-smoke.spec.ts`); `WP11` IaC merged (AWS deployment NOT PERFORMED); `WP12-C`/`WP12-D` cloud smoke & `WP14` PENDING.

## Workflow
- Freeze a single versioned schema (`GEMINI.md` `0.1`) and API contract (`API_CONTRACT.md`), then generate shared fixtures (`WP03`). Establish minimal app shell (`WP10`) and local API mock; both sides independently validate fixtures. Each package begins only when its package-specific readiness gate in `management/WORK_PACKAGES.md` opens (mock-based frontend and backend work does not require live AWS connectivity).
- **Branches & Antigravity chats:** Start each independent work package in a **NEW Antigravity chat** and its assigned branch (`link/aws-foundation`, `feature/wp02-data`, `feature/wp03-contracts`, `feature/wp04-graph`, `feature/wp05-optimizer`, `feature/wp06a-evaluator`, `feature/wp06b-baselines`, `feature/wp07-backend`, `feature/wp08-scenarios-map`, `feature/wp09-results`, `feature/wp10-frontend-shell`, `feature/wp11-infrastructure`, `feature/wp12-integration`, `feature/wp12b-benchmark`, `feature/wp12c-cloud-tests`, `feature/wp12d-browser-tests`, `release/submission`). Continue the same chat for fixes, tests, and checkpoint commits within that package; close the chat once accepted and merged. Update from `main` before merge; never force-push shared history or discard another engineer's work.
- **Decentralized routine integration:** Shared ownership is scoped cleanly:
  - **Daksh:** Shared contract (`contracts/`, `GEMINI.md` governance) and Python integration owner (`tools/engine/__init__.py`, root Python dependency manifest, `tests/integration/test_end_to_end.py`).
  - **Aryan:** Mathematical implementation and numerical regression tests (`tools/engine/optimizer.py`, `evaluator.py`, `baselines.py`, `tests/integration/test_benchmark.py`).
  - **Srinivash:** Infrastructure manifests, backend configuration, and deployment (`infrastructure/`, `backend/`, `tests/integration/test_backend_integration.py`).
  - **Pankaj:** Frontend shared manifests, state, and entrypoints (`frontend/package.json`, `frontend/src/app/`, `frontend/src/services/`, `frontend/tests/e2e/`).
  - Package owners may integrate reviewed, tested work within their own scope rather than centralizing all routine approvals or merges through Daksh. One active owner per file at all times; record any file/package transfer in `management/WORK_PACKAGES.md` through Daksh before overlapping work begins.
- **Integration progress & remaining gates (as of `main` `2bdb40b93579246eeb37791a57796b192254e096`):**
  1. **Completed & merged on `main`:** `WP03` contracts, `WP04` graph, `WP06-A` evaluator, `WP05` optimizer, `WP06-B` baselines, `WP02` data pipeline/seed, `WP07` backend (`PR #12`), `WP10`/`WP08`/`WP09` frontend (`PR #8`, `#10`, `#11`, `#14`), `WP12-A`/`WP12-B`/`WP12-C` (local), `WP12-D` (local + `1/1` real local-backend live smoke), and `WP11` IaC foundation (`PR #13`).
  2. **Remaining pending gates:** `WP11` live AWS deployment (Gates 1–4 + Amplify Hosting, locked behind region selection & account-owner authorization) -> `WP12-C` live cloud smoke & `WP12-D` cloud live smoke (`WINTERVAULT_LIVE_URL=<amplify-url> npm run test:e2e:live`) -> `WP14` (demo video, write-up, attributions, public-access checks, and submission).
  - Production builds force `VITE_USE_MOCK_API=false` (verified `0` `"Dev Mock Mode"` hits in `dist/`).
- Integrate daily or when a dependency/checkpoint completes, not at the end. A broken `main` stops dependent merges; repair/revert minimally.

## `WP12` subdivision & shared configuration dependencies
- `WP12` acceptance criteria are preserved across four non-overlapping paths:
  - `WP12-A` (Daksh, `feature/wp12-integration`): `tests/integration/test_end_to_end.py`, shared integration harness, `tools/engine/__init__.py`, and root Python dependency manifest (`pyproject.toml` / `requirements.txt` reconciling `contracts/requirements.txt` and `tools/link/requirements-python-foundation.txt`).
  - `WP12-B` (Aryan, `feature/wp12b-benchmark`): `tests/integration/test_benchmark.py` and benchmark scripts/evidence (consumes `WP12-A` Python setup and `WP02` seed).
  - `WP12-C` (Srinivash, `feature/wp12c-cloud-tests`): `tests/integration/test_backend_integration.py` and cloud smoke scripts/evidence (aligns `backend/` & `infrastructure/` pins with `WP12-A`; live cloud smoke gated by `WP01`, `WP11`, and account-owner approval).
  - `WP12-D` (Pankaj, `feature/wp12d-browser-tests`): `frontend/tests/e2e/` and Playwright config (coordinates `frontend/package.json` devDependencies with `WP10`, both owned by Pankaj).

## Interface changes
Open a short ADR with reason, impact, version and migration. Get contract-owner/user approval for business, shared-contract (`GEMINI.md`, `contracts/`), solver-policy (`OPTIMIZATION_ENGINE.md`), or cloud-spend changes; update schema/SOP first, regenerate fixtures, run both sides, then merge. No silent field additions. Additive changes still require explicit schema compatibility when `additionalProperties=false`.

## Internal target milestones (IST, not guaranteed)
- **Dec 17:** Integrate `WP03` into `main`; all four engineers actively developing (`WP04`, `WP06-A`, `WP01`/`WP07` local mocks, `WP10`); prioritize graph and frontend interfaces; start AWS Link verification and local mocked backend development.
- **Dec 18:** Target working graph, optimizer, evaluator, baselines, prepared Zanskar seed, local API, and connected frontend; target AWS MVP deployment subject to `WP01` prerequisites and account-owner approval.
- **Dec 19:** Complete P0 functionality; integrate and benchmark; resolve regression issues; freeze the demo scenario and release candidate; free Pankaj from coding responsibilities (redistribute any unfinished coding before Dec 20).
- **Dec 20:** Video (`< 3 min`), writeup, signed-out verification, and submission (`WP14` by Pankaj); other engineers handle only release-blocking issues.

## Handoff gates
Package tests green; fixtures valid; no secrets or raw AWS account details; no unverified claims. Integrator checks `/health`, actual optimizer result with known fixture, scenario edit, and CSV export. Save demo input and expected output by Dec 19; use same commit/image digest in video if feasible. Freeze P0 before Dec 20; only release-blocking fixes thereafter. Do not publish private personal notes or account credentials.
