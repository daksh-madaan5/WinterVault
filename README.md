# WinterVault
Winter Supply Resilience Engine — Winter Hacks 2026 (WeMakeDevs × AWS Builder Center).

**Status: Blueprint 0.1 approved & frozen (2026-12-17); Phase L (Link) authorized; full implementation locked.** This repository documentation pack is not a working application yet. No AWS deployment, data integration or benchmark is represented as complete.

WinterVault is a decision-support prototype for prepositioning food grains before winter isolation (representative Zanskar region, one warehouse, one commodity, up to 12 communities). A supply officer enters stock, demand, and transport assumptions, stress-tests operator-defined isolation scenarios, and obtains a constrained, equitable allocation plan via deterministic SciPy HiGHS optimization. [Ladakh's advance winter ration directive](https://ladakh.gov.in/director-fcsca-and-youth-services-ladakh-reviews-winter-ration-sports-projects-during-three-day-kargil-tour/) motivates the case study.

Frozen P0 stack: React/TypeScript/Vite/Tailwind/MapLibre/Recharts on AWS Amplify Hosting; Python 3.12/Pydantic v2/SciPy (HiGHS)/NumPy/NetworkX in AWS Lambda container (`linux/amd64`, ECR), API Gateway HTTP API, AWS SAM, CloudWatch, and S3 weather cache with graceful fallback (DynamoDB, EventBridge, SQS, Claude, and Bedrock deferred). Weather from Open-Meteo; historical census and licensed OSM geography. Operational assumptions are editable and source-labeled; public judge demo is read-only seeded with ephemeral computations and CSV export; no actual dispatch, calibrated live closure prediction, authentication requirement, or mandatory LLM. AI coding assistance: Antigravity and ChatGPT used for planning; disclose actual tools used in final submission.

## Developer entry point
Read `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` (`0.1`) and `task_plan.md`. Blueprint `0.1` is frozen and Phase L connectivity verification is authorized (`management/BLUEPRINT_FINALIZATION.md`), while full Architect/application implementation remains locked until mandatory Link checks pass. Architecture SOPs in `architecture/`, integration planning in `management/`, submission drafts in `submission/`. No install commands yet because no app exists. See `findings.md` for sources and open verification tasks.

## Before submission
Replace planning status with verified functionality; add setup commands, deployed link, architecture, actual test and benchmark evidence, known limits, team credits, source licences, AI disclosure and demo link. Never publish secrets or unverified impact numbers. See official [rules](https://www.wemakedevs.org/aws/winter/rules).
