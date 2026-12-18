# WinterVault — Application & Infrastructure Rollback Runbook (`WP11`)

> **Status:** Operational runbook only. Every cloud rollback operation requires explicit user approval before execution.
>
> **Placeholder Convention:** Values in angle brackets (such as `"<APPROVED_REGION>"`, `"<ECR_REPOSITORY_URI>"`, `"<ECR_REGISTRY_HOST>"`, `"<APPROVED_FRONTEND_ORIGIN>"`, and `"<HTTP_API_URL>"`) are placeholders and **must be replaced** with actual approved values before execution. They are quoted in command examples so PowerShell does not interpret `<` or `>` as redirection operators.

---

## 1. Rollback vs. Full Teardown

- **Application / Stack Rollback:** Restores the previous known-good Lambda container image and CloudFormation template configuration while preserving the live stack.
- **Full Infrastructure Teardown:** Permanently deletes the stack and resources. **Never** use `sam delete` as an application rollback mechanism (see [CLEANUP_RUNBOOK.md](./CLEANUP_RUNBOOK.md) for teardown).
- **No Drift Policy:** Do **not** use `aws lambda update-function-code` directly as the normal rollback mechanism; mutating Lambda outside CloudFormation introduces stack drift.

---

## 2. Identify the Last Known-Good Revision and Digest

Before any deployment, operators should record:
- The deployed Git commit SHA / tag (`git rev-parse HEAD`).
- The exact `infrastructure/template.yaml` revision.
- The pushed ECR image digest (`sha256:<DIGEST>`) for `WinterVaultFunction`.

To inspect currently deployed stack metadata and ECR images *(read-only, requires approved profile and region)*:

```powershell
aws cloudformation describe-stacks --stack-name wintervault --profile wintervault --region "<APPROVED_REGION>" --query "Stacks[0].{Status:StackStatus,LastUpdated:LastUpdatedTime}"
aws ecr describe-images --repository-name wintervault-api --profile wintervault --region "<APPROVED_REGION>" --query "sort_by(imageDetails,&imagePushedAt)[-5:].{Tags:imageTags,Digest:imageDigest,PushedAt:imagePushedAt}"
```

---

## 3. Rollback Procedure via SAM / CloudFormation *(Requires Explicit Approval)*

### Option A — Source-Based Rollback to a Previous Reviewed Revision

> **Source-Based Rollback Caveat:** Rebuilding from a previous Git revision is a source-based rollback and may not reproduce a byte-identical container image (for example, due to base-image or transitive wheel updates).

1. Check out the last known-good Git commit or tag in a clean worktree (never force-push or rewrite shared history).
2. From `infrastructure/`, validate and build locally (no AWS deployment):

```powershell
Set-Location D:\Study\Hackathons\WinterVault\infrastructure
sam validate --lint --template-file template.yaml
sam build --use-buildkit --template-file template.yaml
```

3. **Authenticate and package/upload the image *(Requires Explicit Approval)*:**

```powershell
aws ecr get-login-password --profile wintervault --region "<APPROVED_REGION>" | docker login --username AWS --password-stdin "<ECR_REGISTRY_HOST>"
sam package --config-file samconfig.toml --template-file .aws-sam/build/template.yaml --output-template-file .aws-sam/packaged-template.yaml --image-repository "<ECR_REPOSITORY_URI>" --profile wintervault --region "<APPROVED_REGION>"
```

   If `sam package` requests an S3 artifact bucket or any unapproved resource creation, stop and obtain separate approval.

4. **Deploy the packaged template *(Requires Separate Explicit Approval)*:**

```powershell
sam deploy --config-file samconfig.toml --template-file .aws-sam/packaged-template.yaml --profile wintervault --region "<APPROVED_REGION>" --parameter-overrides "ParameterKey=AllowedCorsOrigins,ParameterValue=<APPROVED_FRONTEND_ORIGIN>"
```

   Inspect the CloudFormation change set carefully before confirming.

### Option B — Exact Immutable-Digest Rollback

> **Template Requirement Note:** The current `infrastructure/template.yaml` uses `PackageType: Image` with `Metadata.DockerTag: wp11-local` and does not expose an `ImageUri` CloudFormation parameter for direct immutable-digest selection. If exact rollback to a previously pushed `"<ECR_REPOSITORY_URI>@sha256:<PREVIOUS_DIGEST>"` is required without rebuilding, stop for a separately reviewed template change rather than silently modifying `template.yaml`.

---

## 4. Inspect CloudFormation Events and Handle Rollback States

Monitor stack events during any update or rollback:

```powershell
aws cloudformation describe-stack-events --stack-name wintervault --profile wintervault --region "<APPROVED_REGION>" --max-items 25 --query "StackEvents[].{Time:Timestamp,Resource:LogicalResourceId,Status:ResourceStatus,Reason:ResourceStatusReason}"
```

Handle each CloudFormation stack status distinctly:
- **`UPDATE_COMPLETE`:** A stack update (including a successful forward deployment of a previous application revision) completed.
- **`UPDATE_ROLLBACK_COMPLETE`:** A failed stack update was successfully rolled back to the previous stack state.
- **`UPDATE_ROLLBACK_IN_PROGRESS`:** Monitor until completion; do **not** issue competing stack updates.
- **`UPDATE_ROLLBACK_FAILED`:** Identify and fix the underlying blocker before considering `aws cloudformation continue-update-rollback`, which requires explicit approval.
- **`CREATE_COMPLETE`:** Initial stack creation succeeded.
- **`ROLLBACK_COMPLETE`:** Initial stack creation failed and rolled back; do **not** use `continue-update-rollback` for this state. Inspect the stack events and follow a separately approved delete/recreate procedure if necessary.

---

## 5. Preserving Weather Cache and Logs

- Preservation of `WeatherCacheBucket` (`weather/latest.json`) and `WinterVaultLogGroup` (`/aws/lambda/wintervault-api`) is expected **only when the reviewed CloudFormation change set does not replace or delete those resources**.
- If any change set proposes replacement or deletion of `WeatherCacheBucket` or `WinterVaultLogGroup`, **stop**, back up/export required data and logs, and obtain explicit approval before proceeding.

---

## 6. Post-Rollback Verification *(Requires Explicit Approval)*

After rollback completes:

1. Confirm the CloudFormation stack status matches the expected outcome:
   - `UPDATE_COMPLETE` when rolling back by deploying a previous application revision via `sam deploy`.
   - `UPDATE_ROLLBACK_COMPLETE` when CloudFormation automatically or via `continue-update-rollback` rolled back a failed update to the prior working state.
   - `CREATE_COMPLETE` if verifying an initially created stack.
   - If the stack is in `ROLLBACK_COMPLETE`, do not run live API verification; proceed to separately approved teardown/recreation.
2. Verify `GET "<HTTP_API_URL>/health"` returns HTTP `200` with `status: "ok"`.
3. Verify `GET "<HTTP_API_URL>/v1/network"` and `GET "<HTTP_API_URL>/v1/weather"` return HTTP `200`.
4. Verify `POST "<HTTP_API_URL>/v1/optimize"` using `contracts/fixtures/known_answer_bottleneck_request.json` returns expected deterministic results.
5. Never substitute mock responses for failed cloud endpoints.
