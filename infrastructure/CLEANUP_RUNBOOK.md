# WinterVault — Infrastructure Cleanup Runbook (`WP11`)

> **Status:** Operational runbook only. Cleanup commands are **destructive**. Do **not** execute any cleanup command without explicit owner authorization. Retain the live demo through judging unless explicitly instructed otherwise.
>
> **Placeholder Convention:** Values in angle brackets (such as `"<APPROVED_REGION>"`, `"<WEATHER_CACHE_BUCKET_NAME>"`, and `"<HTTP_API_URL>"`) are placeholders and **must be replaced** with actual approved values before execution. They are quoted in command examples so PowerShell does not interpret `<` or `>` as redirection operators.

---

## 1. Scope Boundaries

Distinguish these three separate cleanup scopes:

1. **SAM / CloudFormation Application Stack (`wintervault` via `sam delete`):** Deletes the explicitly declared resources (`WinterVaultHttpApi`, `WinterVaultFunction`, `WinterVaultFunctionRole`, `WinterVaultLogGroup`, `WeatherCacheBucket`) along with SAM-generated API Gateway (`AWS::ApiGatewayV2::Api`, `Stage`, `Route`, `Integration`) and `AWS::Lambda::Permission` resources.
2. **External ECR Repository:** `infrastructure/template.yaml` does **not** manage the ECR repository. It must be inspected and deleted separately only if confirmed dedicated to WinterVault.
3. **Separately Provisioned Amplify Hosting:** AWS Amplify Hosting is **not** part of `infrastructure/template.yaml` and must not be assumed to exist. If Amplify hosting resources were provisioned separately, remove them separately.

---

## 2. Step-by-Step Cleanup Procedure

### Step 1 — Stop Frontend Traffic and Automated Callers
- Disable or remove any external frontend references (`VITE_API_BASE_URL`) or automated smoke scripts targeting `"<HTTP_API_URL>"`.
- If Amplify hosting resources were provisioned separately, delete them first *(requires explicit approval)*.

### Step 2 — Verify Profile, Approved Region, and Stack Name

```powershell
aws sts get-caller-identity --profile wintervault --query "Arn" --output text
aws cloudformation describe-stacks --stack-name wintervault --profile wintervault --region "<APPROVED_REGION>" --query "Stacks[0].{StackName:StackName,Status:StackStatus,Outputs:Outputs}"
```

Do not record raw account IDs in repository files.

### Step 3 — Confirm Resources Belong Exclusively to WinterVault
Inspect stack resources to verify only WinterVault resources are present:

```powershell
aws cloudformation list-stack-resources --stack-name wintervault --profile wintervault --region "<APPROVED_REGION>" --query "StackResourceSummaries[].{LogicalId:LogicalResourceId,Type:ResourceType,Status:ResourceStatus}"
```

### Step 4 — Preserve Required Logs or Data Before Deletion
> **Warning:** `WinterVaultLogGroup` (`/aws/lambda/wintervault-api`) is explicitly managed by `template.yaml`. Deleting the stack deletes the log group and its CloudWatch log data. Export or archive any required sanitized logs **before** running `sam delete`.

### Step 5 — Inspect S3 Weather Cache Bucket Contents
Read `WeatherCacheBucketName` from stack outputs and inspect its contents:

```powershell
aws s3 ls "s3://<WEATHER_CACHE_BUCKET_NAME>/" --recursive --profile wintervault --region "<APPROVED_REGION>"
```

If any unexpected objects exist besides `weather/latest.json`, **stop and review them**—do **not** delete unexpected objects automatically.

### Step 6 — Delete Only the Known Weather Cache Object *(Requires Explicit Approval)*
CloudFormation **cannot** delete a non-empty S3 bucket. After any required backup and **explicit approval**, delete only `weather/latest.json`:

```powershell
aws s3 rm "s3://<WEATHER_CACHE_BUCKET_NAME>/weather/latest.json" --profile wintervault --region "<APPROVED_REGION>"
```

### Step 7 — Confirm the S3 Bucket Is Empty

```powershell
aws s3 ls "s3://<WEATHER_CACHE_BUCKET_NAME>/" --recursive --profile wintervault --region "<APPROVED_REGION>"
```

Proceed only when zero objects remain.

### Step 8 — Delete the SAM / CloudFormation Stack *(Requires Separate Explicit Approval)*
From `D:\Study\Hackathons\WinterVault\infrastructure`, delete the stack only after confirming the S3 bucket is empty:

```powershell
Set-Location D:\Study\Hackathons\WinterVault\infrastructure
sam delete --stack-name wintervault --profile wintervault --region "<APPROVED_REGION>"
```

### Step 9 — Handle External ECR Repository Deletion Separately *(Requires Separate Explicit Approval)*
Because `template.yaml` does not manage the ECR repository, verify it is dedicated solely to WinterVault before deleting:

```powershell
aws ecr describe-repositories --repository-names wintervault-api --profile wintervault --region "<APPROVED_REGION>"
```

Only after separate explicit approval:

```powershell
aws ecr delete-repository --repository-name wintervault-api --force --profile wintervault --region "<APPROVED_REGION>"
```

### Step 10 — Verify Final Clean State (Without Exposing Account Identifiers)
Confirm absence of every resource scope:

1. **CloudFormation stack absence:**

```powershell
aws cloudformation describe-stacks --stack-name wintervault --profile wintervault --region "<APPROVED_REGION>"
```

   *(Expect `Stack with id wintervault does not exist`.)*

2. **Lambda function absence:**

```powershell
aws lambda list-functions --profile wintervault --region "<APPROVED_REGION>" --query "Functions[?FunctionName=='wintervault-api'].FunctionName"
```

   *(Expect `[]`.)*

3. **CloudWatch log group absence:**

```powershell
aws logs describe-log-groups --log-group-name-prefix /aws/lambda/wintervault-api --profile wintervault --region "<APPROVED_REGION>" --query "logGroups[].logGroupName"
```

   *(Expect `[]`.)*

4. **Weather cache S3 bucket absence:**

```powershell
aws s3api head-bucket --bucket "<WEATHER_CACHE_BUCKET_NAME>" --profile wintervault --region "<APPROVED_REGION>"
```

   *(Important: a `403` Forbidden response does **not** prove the bucket is absent; only a definitive `404` Not Found result establishes absence.)*

5. **External ECR repository absence (if created):**

```powershell
aws ecr describe-repositories --repository-names wintervault-api --profile wintervault --region "<APPROVED_REGION>"
```

   *(Expect `RepositoryNotFoundException`.)*

6. **Separately provisioned Amplify resources (only if they actually existed):** Verify in the AWS Amplify Console or via:

```powershell
aws amplify list-apps --profile wintervault --region "<APPROVED_REGION>"
```

   *(Confirm no WinterVault Amplify app remains.)*
