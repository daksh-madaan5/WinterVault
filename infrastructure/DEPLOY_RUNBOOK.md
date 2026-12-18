# WinterVault — AWS Deployment Runbook (`WP11`)

> **Status:** Operational runbook only. No AWS resources have been created through this project work so far, and writing this runbook does **not** authorize deployment. Every cloud operation below requires explicit approval at its respective gate.
>
> **Placeholder Convention:** Values in angle brackets (such as `"<APPROVED_REGION>"`, `"<ECR_REPOSITORY_URI>"`, `"<ECR_REGISTRY_HOST>"`, `"<APPROVED_FRONTEND_ORIGIN>"`, and `"<HTTP_API_URL>"`) are placeholders and **must be replaced** with actual approved values before execution. They are quoted in command examples so PowerShell does not interpret `<` or `>` as redirection operators.

---

## 1. Prerequisites and Explicit Approval Gates

Before starting any cloud step, confirm all of the following:

- **Deployment region is UNDECIDED:** Do **not** assume `ap-southeast-2` or any other region. Obtain explicit agreement on `"<APPROVED_REGION>"` first.
- **AWS CLI profile:** Use `--profile wintervault`. Verify caller identity and IAM permissions before running resource-creating commands.
- **No account IDs in repository:** Never paste raw AWS account IDs, ARNs containing account IDs, credentials, or session tokens into documentation, logs, or commits.
- **CORS origin:** `infrastructure/template.yaml` defaults `AllowedCorsOrigins` to `http://localhost:5173` for local development. The production Amplify origin (`"<APPROVED_FRONTEND_ORIGIN>"`) is not yet known and must not be invented. Do **not** automatically include `http://localhost:5173` in production CORS origins unless explicitly approved.
- **External ECR repository:** `infrastructure/template.yaml` does **not** create an ECR repository, and `infrastructure/samconfig.toml` intentionally omits `resolve_image_repos = true`. A dedicated ECR repository must be provisioned separately before packaging/pushing the image.
- **Budget and credits caution:** User-reported AWS student credits and `$5` / `$10` budget alerts are **not** independently verified and are **not** hard spending caps.

### Separate Approval Gates

Approval of one gate does **not** authorize any subsequent gate:

1. **Gate 1 — ECR Repository Creation:** Explicit approval to create a dedicated ECR repository in `"<APPROVED_REGION>"`.
2. **Gate 2 — Image Authentication, Packaging & Push:** Explicit approval to authenticate to ECR, package the built container image, and push it to `"<ECR_REPOSITORY_URI>"`.
3. **Gate 3 — SAM / CloudFormation Stack Deployment:** Explicit approval to run `sam deploy` on the packaged template and confirm the CloudFormation change set.
4. **Gate 4 — Live API Smoke Tests:** Explicit approval to invoke the deployed HTTP API endpoints (live requests invoke paid AWS services).

---

## 2. Pre-Deployment Local Checks (No AWS Contact)

Run these checks locally before requesting cloud deployment approval:

1. **Verify branch, commit, and clean status (from repo root):**

```powershell
git branch --show-current
git rev-parse HEAD
git status --short --branch
```

2. **Run project unit/integration tests:**

```powershell
C:\Users\Srinivash\AppData\Local\WinterVault\venvs\wp01-uv\Scripts\python.exe -m pytest
```

3. **Validate SAM template and lint rules (from `infrastructure/`):**

```powershell
Set-Location D:\Study\Hackathons\WinterVault\infrastructure
sam validate --lint --template-file template.yaml
```

4. **Local build — no AWS deployment (from `infrastructure/`):**

```powershell
sam build --use-buildkit --template-file template.yaml
```

> **Note:** `--use-buildkit` is required so Docker honors `infrastructure/Dockerfile.dockerignore` with `DockerContext: ..`. If specifying a custom `--build-dir` on Windows, place it on the same drive (`D:`) as the template to avoid cross-drive `os.path.relpath` errors.

5. **Verify image architecture is `linux/amd64`:**

```powershell
docker image inspect wintervaultfunction:wp11-local --format "Os={{.Os}} Architecture={{.Architecture}}"
```

6. **Verify API contract, CORS, and dependencies:**
   - Confirm `AllowedCorsOrigins` in `template.yaml` does not use `*`.
   - Confirm `requirements-lambda.txt` contains only the 7 pinned runtime packages (`jsonschema==4.26.0`, `networkx==3.7`, `numpy==2.5.5`, `pydantic==2.14.4`, `rfc3339-validator==0.1.4`, `scipy==1.18.1`, `boto3==1.43.127`).

### Read-Only AWS Identity and Account Limit Verification

*(Run only when verifying access under profile `wintervault`; do not record raw account IDs in repo files.)*

```powershell
aws sts get-caller-identity --profile wintervault --query "Arn" --output text
aws lambda get-account-settings --profile wintervault --region "<APPROVED_REGION>" --query "AccountLimit"
```

Verify the current regional Lambda concurrency limit before deployment rather than assuming a fixed value.

---

## 3. Working Directory Convention

Both `template.yaml` and `samconfig.toml` reside in `infrastructure/`. Run all SAM commands from `D:\Study\Hackathons\WinterVault\infrastructure`:

```powershell
Set-Location D:\Study\Hackathons\WinterVault\infrastructure
```

---

## 4. ECR Provisioning, Packaging, and SAM Deployment Procedure

### Gate 1 — Create Dedicated ECR Repository *(Requires Gate 1 Approval)*

Create a dedicated repository in `"<APPROVED_REGION>"` (example only — do not execute without Gate 1 approval):

```powershell
aws ecr create-repository --repository-name wintervault-api --image-scanning-configuration scanOnPush=true --profile wintervault --region "<APPROVED_REGION>"
```

Record `"<ECR_REPOSITORY_URI>"` privately (do not commit it to Git). Do not create any other supporting AWS resources automatically.

### Local Build — No AWS Deployment

From `D:\Study\Hackathons\WinterVault\infrastructure`:

```powershell
sam build --use-buildkit --template-file template.yaml
```

### Gate 2 — Authenticate and Push the Image *(Requires Gate 2 Approval)*

1. **Authenticate Docker to ECR without exposing or storing the authorization token:**

```powershell
aws ecr get-login-password --profile wintervault --region "<APPROVED_REGION>" | docker login --username AWS --password-stdin "<ECR_REGISTRY_HOST>"
```

2. **Package and upload the already-built image separately:**

```powershell
sam package --config-file samconfig.toml --template-file .aws-sam/build/template.yaml --output-template-file .aws-sam/packaged-template.yaml --image-repository "<ECR_REPOSITORY_URI>" --profile wintervault --region "<APPROVED_REGION>"
```

   - This uploads the container image to the already-existing ECR repository and writes `.aws-sam/packaged-template.yaml`. It does **not** create the application CloudFormation stack.
   - If `sam package` requests an S3 artifact bucket or any additional resource creation not already approved, **stop and obtain separate approval**. Do **not** use `--resolve-s3` or automatic resource creation.

### Gate 3 — Deploy the Packaged Template *(Requires Gate 3 Approval)*

Deployment requires a separate explicit approval after Gate 2 completes. Deploy using `.aws-sam/packaged-template.yaml` (not `.aws-sam/build/template.yaml`):

```powershell
sam deploy --config-file samconfig.toml --template-file .aws-sam/packaged-template.yaml --profile wintervault --region "<APPROVED_REGION>" --parameter-overrides "ParameterKey=AllowedCorsOrigins,ParameterValue=<APPROVED_FRONTEND_ORIGIN>"
```

- Do **not** include `--image-repositories` here because the image digest/URI is already packaged into `.aws-sam/packaged-template.yaml`.
- Do **not** use `--resolve-image-repos`.
- Use `"<APPROVED_FRONTEND_ORIGIN>"` only; keep `http://localhost:5173` solely as the template's local development default unless explicitly approved for production. (`AllowedCorsOrigins` is a `CommaDelimitedList` parameter; if multiple origins are ever explicitly approved, the comma-separated values must be escaped/quoted per AWS CLI `--parameter-overrides` rules rather than assuming unescaped commas.)
- `samconfig.toml` sets `confirm_changeset = true` and `capabilities = "CAPABILITY_IAM"`.

#### CloudFormation Change-Set Inspection

The five top-level SAM logical resources in `template.yaml` (`WinterVaultHttpApi`, `WinterVaultFunction`, `WinterVaultFunctionRole`, `WinterVaultLogGroup`, `WeatherCacheBucket`) expand into underlying CloudFormation resources. Expected resource families in the change set include:

- `AWS::ApiGatewayV2::Api`
- `AWS::ApiGatewayV2::Stage`
- `AWS::ApiGatewayV2::Route`
- `AWS::ApiGatewayV2::Integration`
- `AWS::Lambda::Permission`
- `AWS::Lambda::Function`
- `AWS::IAM::Role`
- `AWS::Logs::LogGroup`
- `AWS::S3::Bucket`

Inspect the exact generated logical IDs and resource count in the actual change set before confirming. Reject any unexpected unrelated resources, unexpected replacements, or broader permissions. After deployment, record the stack outputs (`HttpApiUrl`, `LambdaFunctionName`, `WeatherCacheBucketName`) and pushed ECR image digest privately.

---

## 5. Post-Deployment Verification *(Requires Gate 4 Approval)*

Live HTTP requests invoke paid AWS services. Obtain **Gate 4 Approval** before running smoke tests.

1. **Verify CloudFormation outputs and `$default` stage:**

```powershell
aws cloudformation describe-stacks --stack-name wintervault --profile wintervault --region "<APPROVED_REGION>" --query "Stacks[0].Outputs"
```

2. **Verify API endpoints against `"<HTTP_API_URL>"`:**
   - `GET "<HTTP_API_URL>/health"` -> HTTP `200`, `data.status == "ok"`, `schema_version == "0.1"`.
   - `GET "<HTTP_API_URL>/v1/network"` -> HTTP `200`, valid `NetworkSeed`.
   - `GET "<HTTP_API_URL>/v1/weather"` -> HTTP `200`, valid `WeatherResource`.
   - `GET "<HTTP_API_URL>/v1/scenario/templates"` -> HTTP `200`, non-empty `Scenario[]`.
   - `POST "<HTTP_API_URL>/v1/optimize"` -> HTTP `200` using verified repo payload `contracts/fixtures/known_answer_bottleneck_request.json` or `contracts/fixtures/valid_representative_request.json`.
   - `POST "<HTTP_API_URL>/v1/simulate"` -> HTTP `200` using verified repo payload `contracts/fixtures/simulate_request_valid.json`.
3. **Verify CORS behavior:**
   - Confirm `OPTIONS` preflight with `Origin: <APPROVED_FRONTEND_ORIGIN>` returns `Access-Control-Allow-Origin: <APPROVED_FRONTEND_ORIGIN>`, `GET,POST,OPTIONS`, and `Content-Type`.
   - Confirm disallowed origins do not receive `Access-Control-Allow-Origin`.
4. **Verify CloudWatch Logs, S3, and IAM:**
   - Confirm `/aws/lambda/wintervault-api` retention is `7` days and log entries are sanitized single-line JSON without secrets or account IDs.
   - Confirm `WeatherCacheBucket` has all 4 `PublicAccessBlockConfiguration` flags enabled and `AES256` encryption.
   - Confirm `WinterVaultFunctionRole` has only `logs:CreateLogStream`, `logs:PutLogEvents` (scoped to `/aws/lambda/wintervault-api:*`) and `s3:GetObject`, `s3:PutObject` (scoped to `weather/latest.json`).

---

## 6. Cost and Operational Cautions

- **Cost drivers (no prices invented):**
  - API Gateway HTTP API v2 request volume
  - Lambda invocations and execution duration (`2048 MB` memory, up to `25s` timeout)
  - Amazon ECR image storage (GB-month)
  - Amazon S3 storage and `GET`/`PUT` requests (`weather/latest.json`)
  - CloudWatch Logs ingestion and `7`-day retention
- **Throttling vs. Concurrency:** API Gateway `DefaultRouteSettings` (`ThrottlingRateLimit: 10` requests/second, `ThrottlingBurstLimit: 20`) limits request rate at the API Gateway stage; it does **not** cap Lambda concurrency. At 10 sustained requests/second and a 25-second maximum Lambda execution duration, theoretical in-flight demand could approach 250 concurrent executions. If the actual regional Lambda concurrency quota is lower, requests may be throttled. `ReservedConcurrentExecutions` is intentionally unset in `template.yaml`; operators must verify the actual regional Lambda concurrency quota (`aws lambda get-account-settings`) and assess throttling risk before deployment.
