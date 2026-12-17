# PRD — WinterVault
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; package-specific readiness gates active (`PROC-001`: `WP03` authorized; AWS deployment locked pending AWS Link & owner authorization).

## User and job
Regional supply officer planning advance food-grain distribution to remote winter-affected communities. Documented context: Ladakh authorities direct advance winter rations; see `../findings.md`. The officer needs to understand exposure, compare plans and allocate constrained stocks before isolation. This is an advisory simulator, not a government-operated dispatch system.

## North Star
Produce an explainable, feasible prepositioning plan across selected winter disruption scenarios, with unmet demand and equity trade-offs visible. The officer should complete a scenario-to-plan workflow without specialist optimization knowledge.

## P0 requirements
- Seed one representative Zanskar network, 8–12 communities, one warehouse, a single food-grain commodity; permit a tiny test network.
- Edit current stock, daily demand, storage, dispatch capacity, road accessibility, scenario days/weights and fairness target.
- Fetch and label actual forecast or cached/manual fallback; never silently convert weather to a road closure prediction.
- Show isolation/dispatch graph and baseline shortage per community; run deterministic optimizer on AWS; compare using identical scenario inputs and constraints.
- Explain infeasibility and unserved communities; support inspectable results and CSV export; no physical dispatch.
- Clear source badges (`historical`, `forecast`, `operator`, `synthetic`, `derived`) including `warehouse_operational_source`, preserving unchanged provenance on edits; responsive UI, accessible labels, error/loading/stale states, public read-only seeded judge demo with ephemeral runs.
- Meaningful AWS computation (Lambda Python 3.12 container, API Gateway HTTP API, ECR, SAM, Amplify Hosting, CloudWatch, S3 weather cache with fallback), reproducibility fingerprint (`input_sha256`), automated tests, and public documentation.

## Deferred (Post-P0)
Persisted authenticated plans (DynamoDB), scheduled forecast refresh (EventBridge), async queuing (SQS), and optional Claude/Bedrock notice extraction (`ADR 008`) are deferred out of P0. No authentication requirement and no mandatory LLM.

## Explicit exclusions
Nationwide live inventory, automatic road closure forecasting, government ERP integration, real deliveries, personalized nutritional advice, fuel/medicines, multiple warehouses, vehicle scheduling and dynamic post-closure replenishment.

## Acceptance
Given a valid scenario the user gets a feasible result and independently checkable metrics; identical baseline and optimized resources; all limits obeyed. Invalid inputs fail visibly. Hard fairness infeasibility yields no false plan. AWS demo proves solver execution. Synthetic results are not actual prevented shortages. Target <5 s warm end-to-end for bounded case, <2 s solver; measure rather than promise.
