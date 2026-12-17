# AWS infrastructure and deployment SOP
Status: FROZEN 0.1 | Blueprint Approved 2026-12-17; team account access, region, Docker, SAM CLI, and budget unverified until Phase L.

## Service classification (P0 vs Deferred)
| Service | Tier | Critical execution path | Purpose and fallback |
|---|---|---|---|
| API Gateway HTTP API (v2) | P0 | Yes | Public HTTPS entrypoint, `29s` max integration timeout, stage throttling, CORS |
| AWS Lambda (Python 3.12 container) | P0 | Yes | Runs `backend/` + `tools/engine/` (SciPy HiGHS, NumPy, NetworkX), `2048 MB` memory, `25s` timeout |
| Amazon ECR | P0 | Deploy-time | Stores pinned `linux/amd64` Docker image built from `public.ecr.aws/lambda/python:3.12` |
| AWS SAM / CloudFormation | P0 | Deploy-time | Reproducible IaC for API GW, Lambda, IAM role, CloudWatch log group, S3 weather cache bucket |
| AWS Amplify Hosting | P0 | Yes (UI) | Serves static Vite/React frontend build (`VITE_API_BASE_URL` pointing to API Gateway) |
| Amazon CloudWatch | P0 | Async logs | Sanitized structured JSON logs (`run_id`, `input_sha256`, `status`, `runtime_ms`), `7-day` retention |
| Amazon S3 (private bucket) | P0 (cache) | Graceful fallback | Weather snapshot cache (`weather/latest.json`) with graceful fallback; bundled `datasets/` seed ensures P0 works even if S3 cache misses or is unavailable |
| Amazon DynamoDB | Deferred (Post-P0) | No | Excluded from P0 ephemeral demo and P0 SAM template |
| Amazon EventBridge | Deferred (Post-P0) | No | Excluded from P0; no scheduled jobs or automated dispatch |
| Amazon SQS | Deferred (Post-P0) | No | Excluded from P0 synchronous API |
| Claude API / Amazon Bedrock | Deferred (Post-P0) | No | Excluded from P0 (`ADR 008`); zero runtime AI dependency |

## Local vs cloud execution and packaging
- `tools/engine/` has zero AWS SDK (`boto3`) imports and runs identically via local `pytest` and inside Lambda. Local API testing runs via `sam local start-api` (requires Docker) or a lightweight local HTTP adapter calling `backend/router.py:dispatch_request`.
- **Windows build hazard:** Developers on Windows MUST build the Lambda container image targeting `linux/amd64` (`docker build --platform linux/amd64` / `sam build`) using official Amazon Linux Python 3.12 base image so SciPy/NumPy/OpenBLAS C/Fortran extensions use Linux ELF binaries rather than Windows `.pyd` wheels. Container image packaging also avoids the 250 MB unzipped Lambda ZIP layer limit.
- **Cold-start and timeout budget:** Import `numpy`, `scipy.optimize`, `networkx`, and `pydantic` at module top-level (Lambda INIT phase) and load the small static seed once at init. `API Gateway (29s) > Lambda (25s) > Solver shared monotonic deadline (10s across up to 10 LP calls)` leaves ~15s headroom for cold-start + weather I/O so bounded timeouts return `200 status="timeout"` (`/v1/optimize`) or `503 SOLVER_TIMEOUT` (`/v1/simulate`) cleanly instead of `504 GATEWAY_TIMEOUT`.

## Security, IAM, CORS, throttling, and cost controls
- **Minimum IAM permissions (Lambda execution role):**
  - `logs:CreateLogGroup`, `logs:CreateLogStream`, `logs:PutLogEvents` scoped strictly to `/aws/lambda/<stack-function-name>`
  - `s3:GetObject`, `s3:PutObject` scoped strictly to `arn:aws:s3:::<wintervault-bucket>/*` (omit `s3:PutObject` if snapshot writes disabled)
  - Zero `*` resource wildcards; zero DynamoDB/Bedrock permissions in P0.
- **Secrets:** AWS SSO/profile locally; no access keys or API tokens in repo, SAM template, frontend bundle, or CloudWatch logs. Optional P1 Claude key stored in SSM Parameter Store / Secrets Manager server-side only.
- **CORS & request guards:** API Gateway CORS `AllowOrigins` restricted to approved Amplify URL + `http://localhost:5173`, `AllowMethods: [GET, POST, OPTIONS]`, `AllowHeaders: [Content-Type]`. Lambda handler rejects payloads `> 128 KiB` (`131072` bytes) with `413` before JSON parsing.
- **Throttling & concurrency:** API Gateway stage throttling `ThrottlingBurstLimit: 20`, `ThrottlingRateLimit: 10` req/s. Check `aws lambda get-account-settings` at Link before setting `ReservedConcurrentExecutions` (new/free accounts often have a regional account concurrency limit of 10, which forbids reserving concurrency without leaving unreserved headroom).
- **Budget protection:** Configure AWS Budgets alerts at `$5` and `$10` (subject to owner approval; alerts notify rather than hard-stop). Avoid VPC/NAT Gateways and idle NAT charges. Earlier `$0–7` estimate is illustrative only, not a quote.

## Link verification procedure (authorized, subject to account-owner confirmation for cloud resources)
1. Confirm owner-approved AWS profile and region; verify `aws sts get-caller-identity`, `aws lambda get-account-settings`, billing/credits, Docker (`linux/amd64` build), and SAM CLI versions. Never paste account IDs into public repo.
2. Build minimal SciPy/NumPy test container and run locally via `sam local invoke` / Docker. AWS resource creation (ECR/S3/Lambda/API GW) and any paid smoke deployment require separate account-owner confirmation; verify `/health`, tiny LP solve, and CloudWatch log output once approved.
3. Verify S3 bucket read/write (if enabled) and Open-Meteo outbound HTTPS from Lambda. Fail closed on IAM/config errors (never escalate to wildcard admin).

## Deploy, verify, rollback, and cleanup (future runbook)
- **Deploy & verify:** `sam validate --lint`, `sam build`, `sam deploy`, record stack version and ECR image digest, smoke-test `GET /health`, `GET /v1/network`, and `POST /v1/optimize` with known-answer fixture, verify Amplify UI against live API URL.
- **Rollback:** Redeploy previous known-good ECR image digest / SAM template version or toggle optional feature flag off; never substitute mock responses for failed cloud endpoints.
- **Cleanup (post-judging with owner approval):** Retain live demo through judging; then delete Amplify app, run `sam delete` (after emptying private S3 bucket and deleting retained ECR images if not auto-removed by SAM).
