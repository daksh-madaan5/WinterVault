# WinterVault — WP01 AWS, Docker & SAM Foundation Verification Report

Date: 2026-12-18 (IST) | Engineer: Srinivash | Branch: `link/aws-foundation` | Blueprint: `0.1 (FROZEN)`

> **Verdict:** **LOCAL & READ-ONLY ACCOUNT VERIFICATION PASS** — Local Python `3.12.10` (`win-amd64`), `linux/amd64` AWS Lambda Python `3.12` Docker build and Runtime Interface Emulator invocation, AWS SAM local validation/build/invocation, and read-only AWS CLI identity, region, and Lambda concurrency checks all **PASS**.
>
> **LIVE AWS CLOUD SMOKE TEST: NOT RUN.**

---

## 1. Python Scientific Foundation — **PASS**

Verified locally using official CPython `3.12.10` (`win-amd64`) managed via `uv` (`0.8.3`) in an isolated virtual environment outside the repository (`%LOCALAPPDATA%\WinterVault\venvs\wp01-uv`) against [`tools/link/requirements-python-foundation.txt`](../../tools/link/requirements-python-foundation.txt):

| Component | Exact Observed Version | Verification Result |
|---|---|---|
| Python | `3.12.10` (`win-amd64`) | **PASS** |
| `numpy` | `2.5.5` | **PASS** (float64 solve & dot product) |
| `scipy` | `1.18.1` | **PASS** (HiGHS known-answer LP: `x=2.0`, `y=2.0`, `objective=10.0`, `status=0`, `success=true`) |
| `networkx` | `3.7` | **PASS** (`MultiGraph` connectivity & shortest path) |
| `jsonschema` | `4.26.0` | **PASS** (Draft 2020-12 check on [`GEMINI.md`](../../GEMINI.md) `urn:wintervault:contract:0.1`) |

- [`tools/link/verify_python_foundation.py`](../../tools/link/verify_python_foundation.py) exited with `0` (`"status": "PASS"`).
- `uv pip check` reported all `9` installed packages compatible (`Checked 9 packages in 4ms`).

---

## 2. Docker & Lambda Container Smoke Test — **PASS**

| Component / Check | Observed Version / Outcome |
|---|---|
| Docker Desktop | `4.103.0` |
| Docker Engine | `29.10.2` (`linux x86_64`) |
| Docker Buildx | `0.39.0` (`desktop-linux` builder, `linux/amd64` supported) |
| Base image | `public.ecr.aws/lambda/python:3.12` (Python `3.12.16` inside container) |
| Image architecture | `Os=linux`, `Architecture=amd64` |
| Wheel-only dependency install | **PASS** (`--only-binary=:all:` for `numpy==2.5.5`, `scipy==1.18.1`, `networkx==3.7`, `jsonschema==4.26.0`) |
| In-container foundation check | **PASS** (`verify_python_foundation.py` exited `0` during build, `"status": "PASS"`) |
| Local Lambda RIE invocation | **PASS** (`POST /2015-03-31/functions/function/invocations` returned HTTP `200`, `success: true`, `status: 0`, `x: 2.0`, `y: 2.0`, `objective: 10.0`) |
| Cleanup | Temporary test container removed; local image retained |

---

## 3. AWS SAM Local Verification — **PASS**

| Check | Observed Version / Outcome |
|---|---|
| AWS SAM CLI | `1.175.0` |
| `sam validate --lint` | **PASS** (`template.yaml is a valid SAM Template`) |
| `sam build` | **PASS** (Python `3.12` container image, `x86_64`, `MemorySize: 2048`, `Timeout: 25`, wheel-only install + `verify_python_foundation.py` PASS) |
| `sam local invoke` | **PASS** (returned HTTP `200`, `success: true`, `status: 0`, `x: 2.0`, `y: 2.0`, `objective: 10.0`, `Duration: 967.42 ms`, `Memory Size: 2048 MB`) |
| Cleanup | Temporary SAM test container removed; local built image retained |

---

## 4. AWS CLI & Read-Only Account Verification — **PASS**

| Check | Command | Sanitized Result |
|---|---|---|
| AWS CLI version | `aws --version` | `aws-cli/2.44.3 Python/3.14.10 Windows/11 exe/AMD64` |
| Identity verification | `aws sts get-caller-identity` | **PASS** — authentication and STS identity verification succeeded using the configured profile (account/session identifiers omitted) |
| Configured region | `aws configure get region` | `ap-southeast-2` |
| Lambda concurrency limit | `aws lambda get-account-settings` | `ConcurrentExecutions: 10` |
| Lambda unreserved concurrency | `aws lambda get-account-settings` | `UnreservedConcurrentExecutions: 10` |
| Existing Lambda functions | `aws lambda get-account-settings` | `FunctionCount: 0`, `TotalCodeSize: 0` at time of inspection |

- No AWS resources were created, modified, or deployed by these checks.

---

## 5. Billing Information (User-Reported Only)

The following billing details are **USER-REPORTED** and were **NOT independently verified through AWS APIs**:

- Reported `$100` in AWS student credits (`$100` reported remaining balance).
- Reported recurring `$10` monthly budget.
- Reported `$5` and `$10` actual-spend alert thresholds.

> **Important:** AWS Budgets alert thresholds are notifications only, not hard spending caps.

---

## 6. Concurrency Constraint for Future Infrastructure (`WP11`)

- The observed regional Lambda account limit is **`10` concurrent executions** (`UnreservedConcurrentExecutions: 10`).
- Per [`architecture/AWS_INFRASTRUCTURE.md`](../../architecture/AWS_INFRASTRUCTURE.md), `WP11` **must not** configure `ReservedConcurrentExecutions` on the Lambda function (reserving concurrency on a `10`-execution account limit violates unreserved headroom requirements).
- Use API Gateway stage throttling (`ThrottlingBurstLimit` / `ThrottlingRateLimit`) as specified in [`architecture/AWS_INFRASTRUCTURE.md`](../../architecture/AWS_INFRASTRUCTURE.md).

---

## 7. Deferred Cloud Deployment

**LIVE AWS CLOUD SMOKE TEST: NOT RUN.**

The following have **not** been performed:
- Amazon ECR image push
- AWS Lambda cloud deployment
- Amazon API Gateway HTTP API deployment
- Amazon CloudWatch cloud log verification
- Live outbound Open-Meteo HTTPS request from deployed Lambda
- Any live AWS cloud smoke test

Local Docker and SAM verification confirms container packaging and local runtime parity only; it is **not** equivalent to live AWS deployment. Cloud deployment (`WP11` and `WP12-C` live cloud smoke) remains gated on explicit approval from the account owner and an agreed target region and cost plan.
