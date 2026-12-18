<#
.SYNOPSIS
    Stop only the WinterVault local development processes and session containers.
.DESCRIPTION
    Reads %LOCALAPPDATA%\WinterVault\local-dev\session.json, verifies each
    process identity (PID, start time, and command line) before stopping its
    process tree, stops only SAM Lambda containers created for this session,
    leaves Docker Desktop and all Docker images untouched, and removes session.json.
    Safe to run multiple times (idempotent).
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$StateDir = Join-Path $env:LOCALAPPDATA "WinterVault\local-dev"
$SessionFile = Join-Path $StateDir "session.json"
$StatusFile = Join-Path $StateDir "startup-status.json"

function Test-TrackedProcess {
    param([Parameter(Mandatory = $true)]$Entry)
    if ($null -eq $Entry -or $null -eq $Entry.pid) { return $false }
    $proc = Get-Process -Id ([int]$Entry.pid) -ErrorAction SilentlyContinue
    if ($null -eq $proc) { return $false }
    try {
        if ($proc.StartTime.ToUniversalTime().Ticks -ne [int64]$Entry.startTimeTicks) {
            return $false
        }
    } catch {
        return $false
    }
    $cim = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$Entry.pid)" -ErrorAction SilentlyContinue
    if ($null -eq $cim) { return $false }
    if ($Entry.commandHint -and ($cim.CommandLine -notlike "*$($Entry.commandHint)*")) {
        return $false
    }
    return $true
}

function Stop-ProcessTreeByPid {
    param([int]$RootPid)
    if ($RootPid -le 0) { return }
    $children = Get-CimInstance Win32_Process -Filter "ParentProcessId = $RootPid" -ErrorAction SilentlyContinue
    foreach ($child in $children) {
        Stop-ProcessTreeByPid -RootPid ([int]$child.ProcessId)
    }
    Stop-Process -Id $RootPid -Force -ErrorAction SilentlyContinue
}

if (-not (Test-Path $SessionFile)) {
    Write-Host "No active WinterVault local-dev session found ($SessionFile)." -ForegroundColor Yellow
    exit 0
}

$session = Get-Content $SessionFile -Raw | ConvertFrom-Json
$startedAt = [DateTimeOffset]::Parse($session.startedAtUtc).UtcDateTime

foreach ($role in @("frontend", "backend")) {
    $entry = $session.$role
    if (Test-TrackedProcess -Entry $entry) {
        Write-Host "Stopping WinterVault $role (PID $($entry.pid), port $($entry.port))..."
        Stop-ProcessTreeByPid -RootPid ([int]$entry.pid)
    } else {
        Write-Host "WinterVault $role (PID $($entry.pid)) is not running or identity no longer matches; skipping." -ForegroundColor DarkGray
    }
}

# Stop only SAM-created Lambda containers for this session (never touch other containers or Docker Desktop)
if (Get-Command "docker" -ErrorAction SilentlyContinue) {
    $null = & docker info --format "{{.ServerVersion}}" 2>$null
    if ($LASTEXITCODE -eq 0) {
        $running = & docker ps --format "{{.ID}}|{{.Image}}|{{.CreatedAt}}" 2>$null
        foreach ($line in $running) {
            if (-not $line) { continue }
            $parts = $line -split "\|"
            if ($parts.Count -lt 3) { continue }
            $cid = $parts[0]
            $cimg = $parts[1]
            $ccreatedRaw = $parts[2]
            if ($cimg -like "wintervaultfunction*" -or $cimg -like "public.ecr.aws/lambda/*") {
                # Only stop containers created at or after this session started (with 5s clock tolerance)
                $createdStr = ($ccreatedRaw -replace " \+[0-9]{4}.*$", "").Trim()
                $parsed = [DateTime]::MinValue
                if ([DateTime]::TryParse($createdStr, [ref]$parsed)) {
                    if ($parsed.ToUniversalTime() -ge $startedAt.AddSeconds(-5)) {
                        Write-Host "Stopping WinterVault SAM Lambda container $cid ($cimg)..."
                        $null = & docker stop $cid 2>$null
                    }
                }
            }
        }
    }
}

# Verify ports are no longer held by our tracked PIDs
Start-Sleep -Milliseconds 400
foreach ($role in @("frontend", "backend")) {
    $entry = $session.$role
    $still = Get-NetTCPConnection -LocalPort ([int]$entry.port) -State Listen -ErrorAction SilentlyContinue |
        Where-Object { $_.OwningProcess -eq [int]$entry.pid }
    if ($still) {
        Write-Warning "Port $($entry.port) still shows tracked PID $($entry.pid) listening."
    }
}

Remove-Item $SessionFile -Force -ErrorAction SilentlyContinue

[ordered]@{
    updatedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
    state        = "stopped"
    message      = "Stopped cleanly by stop-local.ps1"
} | ConvertTo-Json -Depth 3 | Set-Content -Path $StatusFile -Encoding UTF8

Write-Host "WinterVault local development session stopped. Docker Desktop and all Docker images were preserved." -ForegroundColor Green
