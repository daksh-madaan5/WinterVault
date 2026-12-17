# Integration plan
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; Process Amendment `PROC-001` active (`WP03` authorized and assigned to Daksh; remaining local packages gated by package dependencies, interfaces, and relevant Link checks; AWS deployment locked pending AWS Link & owner authorization).

## Workflow
- Freeze a single versioned schema and API contract, then generate shared fixtures. Establish minimal app shell and local API mock; both sides independently validate fixtures. Each package begins only when its package-specific readiness gate in `management/WORK_PACKAGES.md` opens (mock-based frontend and backend work does not require live AWS connectivity).
- Small branches named wp-XX-description; update from main before merge; no forced shared-history changes. One designated integrator controls shared manifests, app shell and generated contracts; package owners modify only agreed paths. PR evidence: tests, scope, contract version, unresolved issues.
- Merge order: contracts/fixtures -> graph/evaluator/solver (interfaces first) -> API -> frontend shell and feature modules -> cloud smoke -> full browser run. Frontend can develop against mocks before backend merge; clearly disable mocks in production.
- Integrate daily or when a dependency completes, not at the end. A broken main stops dependent merges; repair/revert minimal change. Use CI after scaffolding; protect main if feasible. Routine implementation choices require no team meeting.

## Interface changes
Open a short ADR with reason, impact, version and migration. Get contract-owner/user approval for business change; update schema/SOP first, regenerate fixtures, run both sides, then merge. No silent field additions. Additive changes still require explicit schema compatibility when additionalProperties=false.

## Handoff gates
Package tests green; fixtures valid; no secrets; no unverified claims. Integrator checks /health, actual optimizer result with known fixture, scenario edit and CSV export. Save demo input and expected output by Dec 19; use same commit/image digest in video if feasible. Freeze P0 before Dec 20; only release-blocking fixes thereafter. Video producer not assigned coding work for Dec 20 unless team explicitly changes plan. Do not publish private team preference notes or account details.
