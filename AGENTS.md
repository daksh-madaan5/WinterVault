# WinterVault — System Pilot instructions
Status: ACTIVE | Blueprint 0.1 approved 2026-12-17; Dependency-aware package readiness gates and final team allocation active (`PROC-001` & `PROC-002`): see `management/TEAM_EXECUTION_PLAN.md` and `management/WORK_PACKAGES.md`; AWS deployment & live cloud smoke locked pending `WP01` AWS Link & account-owner authorization.

## Start here (every session)
1. Read `CLAUDE.md` (constitution), `GEMINI.md` (payload contract), `task_plan.md` (gate) and the relevant work package/SOP. Check `progress.md` for blockers and `management/DECISIONS.md` for accepted decisions.
2. If a package is not assigned or a gate is closed, do not implement it. Planning and documentation edits are permitted. Do not create scripts, app code, infrastructure, deploy, or use credentials while the Blueprint is unapproved.
3. For an authorized task, state objective, input/output contract, owned files, prerequisites and verification. Read existing code before changing it. Use the smallest compatible change. Do not reinterpret business logic.

## B.L.A.S.T.
- **Blueprint:** answer five discovery questions; confirm payload; record explicit approval in `task_plan.md`. Research primary sources and dependencies; document assumptions.
- **Link:** after Blueprint approval only, verify external services with minimal atomic scripts in `tools/`; no full product logic until required handshakes pass. Optional integrations can be deferred explicitly.
- **Architect:** implement deterministic tools and adapters against approved SOPs. Update an SOP before changing logic; contract changes require coordination.
- **Stylize:** make the planner usable, responsive, accessible and honest about provenance. Do not invent metrics or fake live data.
- **Trigger:** configure deployment, scheduled refresh and observability only when approved and tested. Run smoke tests and record rollback/cleanup instructions.

## A.N.T. boundaries
- Architecture: `architecture/` Markdown SOPs specify objectives, inputs, outputs, exceptions and tests.
- Navigation: System Pilot and human engineers choose and orchestrate tools according to SOPs. Runtime orchestration is ordinary deterministic Python; no autonomous AI decision-maker is required.
- Tools: `tools/` contains importable, atomic Python modules and minimal verification entrypoints. `backend/` adapts them to HTTP/AWS; frontend renders results. No duplicate solver logic in UI or API.
- `.tmp/` is for scratch data; `.env` is local secrets only. Never commit either, real tokens, credentials, raw sensitive data or cloud identifiers that should be private. Create ignore rules when coding is authorized. Use AWS profile/SSO and IAM roles rather than embedded access keys.

## Parallel work and autonomous decisions
Follow file ownership in `management/WORK_PACKAGES.md`. Work in scoped branches, make small commits, avoid unrelated refactors and never force-push shared history. Mock against the approved contract; don't wait for another engineer's implementation. Routine choices inside a package are yours; changes to public schemas, solver objectives, cloud access/cost, scope or shared files require the contract owner and explicit recorded approval. Never overwrite teammates' changes.

## Self-healing
Reproduce failure, capture sanitized evidence, identify root cause, consult the relevant SOP, fix minimally, rerun the failing test and relevant regression tests, update `progress.md`. Retry transient network failures at most twice with bounded backoff; never retry invalid input or solver infeasibility as if transient. After two unsuccessful repair attempts on the same root issue, log and escalate; do not rewrite the project or silently relax constraints. No destructive operations without explicit authorization.

## Definition of done
Contract-compatible output, tests actually run and recorded, no secrets, no fabricated results, meaningful failure handling, minimal diff, and clear integration instructions. A proposal, unexecuted test or local mock is not deployed functionality. AI assistance and third-party assets must be disclosed. Follow official event rules linked in `findings.md`.
