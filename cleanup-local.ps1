<#
.SYNOPSIS
    Safely inspect and optionally remove obsolete local WinterVault testing Docker images.
.DESCRIPTION
    READ-ONLY DRY RUN by default. Never calls AWS CLI or touches ECR.
    Never removes protected base/active/rollback/SAM-build/container-referenced
    images, and never runs broad prune commands. With -Execute, prompts for
    exact Repository:Tag confirmation before deleting each candidate with
    'docker image rm'.
#>
[CmdletBinding()]
param(
    [switch]$Execute
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = $PSScriptRoot
$InfraDir = Join-Path $RepoRoot "infrastructure"

if (-not (Get-Command "docker" -ErrorAction SilentlyContinue)) {
    Write-Error "Docker CLI not found."
    exit 1
}
$null = & docker info --format "{{.ServerVersion}}" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Error "Docker Engine is not running. Start Docker Desktop first."
    exit 1
}

# 1. Collect images referenced by any running or stopped container
$containerImageIds = New-Object 'System.Collections.Generic.HashSet[string]'
$containerLines = & docker ps -a --no-trunc --format "{{.ID}}|{{.Image}}|{{.Status}}" 2>$null
$containerRefsByImageId = @{}
foreach ($line in $containerLines) {
    if (-not $line) { continue }
    $p = $line -split "\|"
    $cid = $p[0]
    $cimg = $p[1]
    $cstatus = $p[2]
    $resolvedId = (& docker image inspect $cimg --format "{{.Id}}" 2>$null)
    if ($resolvedId) {
        $null = $containerImageIds.Add($resolvedId)
        if (-not $containerRefsByImageId.ContainsKey($resolvedId)) {
            $containerRefsByImageId[$resolvedId] = @()
        }
        $containerRefsByImageId[$resolvedId] += "$cid ($cstatus)"
    }
}

# 2. Collect image URIs referenced in current SAM build/packaged templates
$samReferencedTags = New-Object 'System.Collections.Generic.HashSet[string]'
$templatePaths = @(
    (Join-Path $InfraDir ".aws-sam\build\template.yaml"),
    (Join-Path $InfraDir ".aws-sam\packaged-template.yaml"),
    (Join-Path $InfraDir ".aws-sam\packaged-template-gate4d.yaml")
)
foreach ($tp in $templatePaths) {
    if (Test-Path $tp) {
        $matches = Select-String -Path $tp -Pattern "ImageUri:\s*(.+)$" -ErrorAction SilentlyContinue
        foreach ($m in $matches) {
            $uri = $m.Matches[0].Groups[1].Value.Trim()
            if ($uri) { $null = $samReferencedTags.Add($uri) }
        }
    }
}

# 3. Known temporary smoke/superseded candidate names
$knownCandidateTags = @(
    "smokefunction:local",
    "smokefunction:rapid-x86_64",
    "wintervault-wp01-lambda-smoke:local",
    "wintervault-lambda:wp11-local"
)

# 4. Inspect all local images
$rawImages = & docker images --no-trunc --format "{{.Repository}}|{{.Tag}}|{{.ID}}|{{.Size}}|{{.CreatedSince}}"
$inventory = @()
$candidates = @()

foreach ($row in $rawImages) {
    if (-not $row) { continue }
    $cols = $row -split "\|"
    $repo = $cols[0]
    $tag = $cols[1]
    $fullId = $cols[2]
    $sizeStr = $cols[3]
    $created = $cols[4]
    $repoTag = if ($tag -eq "<none>") { $fullId } else { "${repo}:${tag}" }
    $shortId = ($fullId -replace "^sha256:", "").Substring(0, 12)
    $displayRepoTag = $repoTag -replace "\d{12}\.dkr\.ecr\.", "****.dkr.ecr."

    $inContainers = $containerImageIds.Contains($fullId)
    $containerDesc = if ($inContainers) { ($containerRefsByImageId[$fullId] -join "; ") } else { "None" }

    $purpose = "Unknown"
    $action = "KEEP"
    $reason = "Unknown purpose; preserved by default"

    if ($repoTag -eq "public.ecr.aws/lambda/python:3.12") {
        $purpose = "Lambda Python 3.12 AL2023 base image"
        $action = "KEEP"
        $reason = "Protected base image for Dockerfile rebuilds"
    } elseif ($repoTag -eq "wintervaultfunction:wp11-local") {
        $purpose = "Current SAM local build image"
        $action = "KEEP"
        $reason = "Required by sam local start-api and SAM packaging"
    } elseif ($samReferencedTags.Contains($repoTag)) {
        $purpose = "SAM packaged/deployed image reference"
        $action = "KEEP"
        $reason = "Referenced by SAM build/packaged template (active or rollback)"
    } elseif ($repo -like "*.dkr.ecr.*.amazonaws.com/wintervault-api") {
        $purpose = "Local ECR push/rollback tag for wintervault-api"
        $action = "KEEP"
        $reason = "Protected ECR deployment/rollback reference"
    } elseif ($inContainers) {
        $purpose = "In use by local container"
        $action = "KEEP"
        $reason = "Referenced by container(s): $containerDesc"
    } elseif ($knownCandidateTags -contains $repoTag) {
        $purpose = "Obsolete WP01/WP11 smoke or superseded local build"
        $action = "CANDIDATE"
        $reason = "No container or active SAM/ECR reference; safe to review for removal"
    }

    $item = [PSCustomObject]@{
        Image      = $displayRepoTag
        RawRepoTag = $repoTag
        ImageId    = $shortId
        FullId     = $fullId
        Size       = $sizeStr
        Created    = $created
        Containers = $containerDesc
        Purpose    = $purpose
        Action     = $action
        Reason     = $reason
    }
    $inventory += $item
    if ($action -eq "CANDIDATE") {
        $candidates += $item
    }
}

Write-Host "=== Docker Image Inventory (Account IDs masked) ===" -ForegroundColor Cyan
$inventory | Select-Object Image, ImageId, Size, Containers, Purpose, Action, Reason | Format-Table -AutoSize -Wrap

Write-Host "=== Current Docker Disk Usage ===" -ForegroundColor Cyan
& docker system df

if (-not $Execute) {
    Write-Host ""
    Write-Host "DRY RUN ONLY -- No images were deleted." -ForegroundColor Green
    Write-Host ("Cleanup candidates found: {0}" -f $candidates.Count)
    if ($candidates.Count -gt 0) {
        Write-Host "Note: Candidates share base layers with public.ecr.aws/lambda/python:3.12 (758MB), so actual reclaimed disk space is smaller than the sum of virtual image sizes."
        Write-Host "To interactively delete candidates one-by-one, run: .\cleanup-local.ps1 -Execute"
    }
    exit 0
}

if ($candidates.Count -eq 0) {
    Write-Host "No removable cleanup candidates found." -ForegroundColor Green
    exit 0
}

Write-Host ""
Write-Host "=== Interactive Cleanup (-Execute) ===" -ForegroundColor Yellow
foreach ($c in $candidates) {
    Write-Host ""
    Write-Host "Candidate : $($c.Image) ($($c.ImageId), $($c.Size))" -ForegroundColor Yellow
    Write-Host "Purpose   : $($c.Purpose)"
    Write-Host "Reason    : $($c.Reason)"

    # Recheck container references immediately before deletion
    $liveRefs = & docker ps -a --no-trunc --filter "ancestor=$($c.FullId)" --format "{{.ID}}" 2>$null
    if ($liveRefs) {
        Write-Warning "Skipping $($c.Image): now referenced by container(s): $liveRefs"
        continue
    }

    $confirm = Read-Host "Type exact image name '$($c.RawRepoTag)' to delete (or press Enter to skip)"
    if ($confirm -ceq $c.RawRepoTag) {
        & docker image rm $c.RawRepoTag
        if ($LASTEXITCODE -eq 0) {
            Write-Host "Removed $($c.Image)." -ForegroundColor Green
        } else {
            Write-Warning "Failed to remove $($c.Image)."
        }
    } else {
        Write-Host "Skipped $($c.Image)." -ForegroundColor DarkGray
    }
}

Write-Host ""
Write-Host "=== Updated Docker Disk Usage ===" -ForegroundColor Cyan
& docker system df
