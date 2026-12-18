<#
.SYNOPSIS
    Start the WinterVault local development stack (SAM Local API + Vite frontend).
.DESCRIPTION
    Starts the Docker-backed SAM Local API on http://127.0.0.1:8000 and the
    React/Vite frontend on http://localhost:5173 pointing to the local backend
    with mock mode disabled. Tracks exact process IDs and start times under
    %LOCALAPPDATA%\WinterVault\local-dev\ so stop-local.ps1 only stops
    processes owned by this session.
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = $PSScriptRoot
$InfraDir = Join-Path $RepoRoot "infrastructure"
$FrontendDir = Join-Path $RepoRoot "frontend"
$SamBuildTemplate = Join-Path $InfraDir ".aws-sam\build\template.yaml"
$StateDir = Join-Path $env:LOCALAPPDATA "WinterVault\local-dev"
$SessionFile = Join-Path $StateDir "session.json"
$StatusFile = Join-Path $StateDir "startup-status.json"
$BackendOutLog = Join-Path $StateDir "backend-stdout.log"
$BackendErrLog = Join-Path $StateDir "backend-stderr.log"
$FrontendOutLog = Join-Path $StateDir "frontend-stdout.log"
$FrontendErrLog = Join-Path $StateDir "frontend-stderr.log"

$BackendPort = 8000
$FrontendPort = 5173
$BackendUrl = "http://127.0.0.1:$BackendPort"
$FrontendUrl = "http://localhost:$FrontendPort"

New-Item -ItemType Directory -Path $StateDir -Force | Out-Null

function Get-DockerDesktopPath {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Programs\DockerDesktop\Docker Desktop.exe"),
        "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    )
    foreach ($p in $candidates) {
        if ($p -and (Test-Path $p)) {
            return $p
        }
    }
    return $null
}

function Get-SamCliPath {
    $cmd = Get-Command "sam" -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $fallback = "C:\Program Files\Amazon\AWSSAMCLI\bin\sam.cmd"
    if (Test-Path $fallback) { return $fallback }
    return $null
}

function Get-NpmCliPath {
    $cmd = Get-Command "npm.cmd" -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $cmd2 = Get-Command "npm" -ErrorAction SilentlyContinue
    if ($cmd2) { return $cmd2.Source }
    return $null
}

function Test-TrackedProcess {
    param([Parameter(Mandatory = $true)]$Entry)
    if ($null -eq $Entry -or $null -eq $Entry.pid) { return $false }
    $proc = Get-Process -Id ([int]$Entry.pid) -ErrorAction SilentlyContinue
    if ($null -eq $proc) { return $false }
    try {
        $actualTicks = $proc.StartTime.ToUniversalTime().Ticks
        if ($actualTicks -ne [int64]$Entry.startTimeTicks) { return $false }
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

function Get-PortListeners {
    param([int]$Port)
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    $results = @()
    foreach ($c in $conns) {
        $cim = Get-CimInstance Win32_Process -Filter "ProcessId = $($c.OwningProcess)" -ErrorAction SilentlyContinue
        $results += [PSCustomObject]@{
            Port        = $Port
            Pid         = $c.OwningProcess
            ProcessName = if ($cim) { $cim.Name } else { "unknown" }
            CommandLine = if ($cim) { $cim.CommandLine } else { "" }
        }
    }
    return $results
}

function Write-StartupStatus {
    param([string]$State, [string]$Message)
    $obj = [ordered]@{
        updatedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
        state        = $State
        message      = $Message
        backendUrl   = $BackendUrl
        frontendUrl  = $FrontendUrl
    }
    $obj | ConvertTo-Json -Depth 4 | Set-Content -Path $StatusFile -Encoding UTF8
}

# 1. Check existing tracked session
if (Test-Path $SessionFile) {
    try {
        $existing = Get-Content $SessionFile -Raw | ConvertFrom-Json
        $beAlive = Test-TrackedProcess -Entry $existing.backend
        $feAlive = Test-TrackedProcess -Entry $existing.frontend
        if ($beAlive -and $feAlive) {
            Write-Host "WinterVault local session is already running:" -ForegroundColor Green
            Write-Host "  Frontend : $FrontendUrl"
            Write-Host "  Backend  : $BackendUrl"
            Write-Host "  Session  : $SessionFile"
            Write-Host "Run .\stop-local.ps1 first if you want to restart."
            exit 0
        }
        Write-Warning "Found stale session metadata ($SessionFile); cleaning stale file before starting."
        Remove-Item $SessionFile -Force -ErrorAction SilentlyContinue
    } catch {
        Remove-Item $SessionFile -Force -ErrorAction SilentlyContinue
    }
}

# 2. Check Docker CLI & Engine
if (-not (Get-Command "docker" -ErrorAction SilentlyContinue)) {
    Write-Error "Docker CLI ('docker') was not found on PATH. Install Docker Desktop before running WinterVault locally."
    exit 1
}

$dockerDesktopExe = Get-DockerDesktopPath
$dockerReady = $false
try {
    $null = & docker info --format "{{.ServerVersion}}" 2>$null
    if ($LASTEXITCODE -eq 0) { $dockerReady = $true }
} catch {
    $dockerReady = $false
}

if (-not $dockerReady) {
    if ($null -eq $dockerDesktopExe) {
        Write-Error "Docker Engine is not running and Docker Desktop executable was not found. Start Docker Desktop manually and retry."
        exit 1
    }
    Write-Host "Docker Engine is stopped. Launching Docker Desktop..." -ForegroundColor Yellow
    Start-Process -FilePath $dockerDesktopExe | Out-Null
    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 3
        $null = & docker info --format "{{.ServerVersion}}" 2>$null
        if ($LASTEXITCODE -eq 0) {
            $dockerReady = $true
            break
        }
    }
    if (-not $dockerReady) {
        Write-Error "Timed out after 90s waiting for Docker Engine to become ready."
        exit 1
    }
}
Write-Host "Docker Engine ready." -ForegroundColor Green

# 3. Verify SAM build template and frontend dependencies
if (-not (Test-Path $SamBuildTemplate)) {
    Write-Error "Missing SAM build template: $SamBuildTemplate. Run 'sam build --use-buildkit --template-file template.yaml' in infrastructure/ first."
    exit 1
}
if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Error "Missing frontend\node_modules. Run 'npm install' in frontend\ first."
    exit 1
}

$samExe = Get-SamCliPath
if (-not $samExe) {
    Write-Error "AWS SAM CLI ('sam') not found. Install AWS SAM CLI first."
    exit 1
}
$npmExe = Get-NpmCliPath
if (-not $npmExe) {
    Write-Error "npm not found on PATH. Install Node.js/npm first."
    exit 1
}

# 4. Check ports 8000 and 5173 (never kill unrelated processes)
$conflicts = @()
$conflicts += Get-PortListeners -Port $BackendPort
$conflicts += Get-PortListeners -Port $FrontendPort
if ($conflicts.Count -gt 0) {
    Write-Host "Cannot start: required port(s) already in use:" -ForegroundColor Red
    foreach ($c in $conflicts) {
        Write-Host ("  Port {0} -> PID {1} ({2}): {3}" -f $c.Port, $c.Pid, $c.ProcessName, $c.CommandLine) -ForegroundColor Yellow
    }
    Write-Host "Stop the existing process(es) manually or run .\stop-local.ps1 if they belong to a tracked session." -ForegroundColor Red
    exit 1
}

# 5. Start SAM Local API backend & Vite frontend
Write-StartupStatus -State "starting" -Message "Starting SAM local API and Vite frontend"
"" | Set-Content -Path $BackendOutLog -Encoding UTF8
"" | Set-Content -Path $BackendErrLog -Encoding UTF8
"" | Set-Content -Path $FrontendOutLog -Encoding UTF8
"" | Set-Content -Path $FrontendErrLog -Encoding UTF8

$startedAtUtc = (Get-Date).ToUniversalTime()
$beProc = $null
$feProc = $null

try {
    $samArgs = @("local", "start-api", "--template-file", ".aws-sam\build\template.yaml", "--port", "$BackendPort")
    $beProc = Start-Process -FilePath $samExe `
        -ArgumentList $samArgs `
        -WorkingDirectory $InfraDir `
        -RedirectStandardOutput $BackendOutLog `
        -RedirectStandardError $BackendErrLog `
        -WindowStyle Hidden `
        -PassThru

    $feCmd = "set VITE_API_BASE_URL=$BackendUrl&& set VITE_USE_MOCK_API=false&& `"$npmExe`" run dev -- --port $FrontendPort --strictPort"
    $feProc = Start-Process -FilePath "cmd.exe" `
        -ArgumentList @("/c", $feCmd) `
        -WorkingDirectory $FrontendDir `
        -RedirectStandardOutput $FrontendOutLog `
        -RedirectStandardError $FrontendErrLog `
        -WindowStyle Hidden `
        -PassThru

    Start-Sleep -Milliseconds 500
    $beCim = Get-CimInstance Win32_Process -Filter "ProcessId = $($beProc.Id)" -ErrorAction SilentlyContinue
    $feCim = Get-CimInstance Win32_Process -Filter "ProcessId = $($feProc.Id)" -ErrorAction SilentlyContinue

    $session = [ordered]@{
        schemaVersion = 1
        repoRoot      = $RepoRoot
        startedAtUtc  = $startedAtUtc.ToString("o")
        backend       = [ordered]@{
            pid              = $beProc.Id
            processName      = $beProc.ProcessName
            startTimeTicks   = $beProc.StartTime.ToUniversalTime().Ticks
            port             = $BackendPort
            workingDirectory = $InfraDir
            commandHint      = "start-api"
            commandLine      = if ($beCim) { $beCim.CommandLine } else { "" }
        }
        frontend      = [ordered]@{
            pid              = $feProc.Id
            processName      = $feProc.ProcessName
            startTimeTicks   = $feProc.StartTime.ToUniversalTime().Ticks
            port             = $FrontendPort
            workingDirectory = $FrontendDir
            commandHint      = "VITE_API_BASE_URL"
            commandLine      = if ($feCim) { $feCim.CommandLine } else { "" }
            viteApiBaseUrl   = $BackendUrl
            viteUseMockApi   = "false"
        }
        logs          = [ordered]@{
            backendStdout  = $BackendOutLog
            backendStderr  = $BackendErrLog
            frontendStdout = $FrontendOutLog
            frontendStderr = $FrontendErrLog
            statusFile     = $StatusFile
        }
    }
    $session | ConvertTo-Json -Depth 5 | Set-Content -Path $SessionFile -Encoding UTF8

    # 6. Verify backend /health and frontend localhost:5173
    Write-Host "Waiting for SAM Local API ($BackendUrl/health)..."
    $beHealthy = $false
    $beDeadline = (Get-Date).AddSeconds(45)
    while ((Get-Date) -lt $beDeadline) {
        if ($beProc.HasExited) {
            throw "Backend process exited unexpectedly with code $($beProc.ExitCode)."
        }
        try {
            $resp = Invoke-RestMethod -Uri "$BackendUrl/health" -Method Get -TimeoutSec 15 -ErrorAction Stop
            if ($resp.data.status -eq "ok") {
                $beHealthy = $true
                break
            }
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    if (-not $beHealthy) {
        throw "Backend health check did not succeed within 45s."
    }

    Write-Host "Waiting for Vite frontend ($FrontendUrl)..."
    $feHealthy = $false
    $feDeadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $feDeadline) {
        if ($feProc.HasExited) {
            throw "Frontend process exited unexpectedly with code $($feProc.ExitCode)."
        }
        try {
            $feResp = Invoke-WebRequest -Uri $FrontendUrl -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop
            if ($feResp.StatusCode -eq 200) {
                $feHealthy = $true
                break
            }
        } catch {
            Start-Sleep -Seconds 1
        }
    }
    if (-not $feHealthy) {
        throw "Frontend did not respond at $FrontendUrl within 30s."
    }

    Write-StartupStatus -State "running" -Message "WinterVault local stack running"
    Write-Host ""
    Write-Host "WinterVault local development stack is READY:" -ForegroundColor Green
    Write-Host "  Frontend : $FrontendUrl"
    Write-Host "  Backend  : $BackendUrl (health: ok)"
    Write-Host "  API Mode : VITE_API_BASE_URL=$BackendUrl | VITE_USE_MOCK_API=false"
    Write-Host "  Logs     : $StateDir"
    Write-Host "  Stop     : .\stop-local.ps1"
} catch {
    Write-Host "Startup failed: $($_.Exception.Message)" -ForegroundColor Red
    if ($feProc -and (-not $feProc.HasExited)) { Stop-ProcessTreeByPid -RootPid $feProc.Id }
    if ($beProc -and (-not $beProc.HasExited)) { Stop-ProcessTreeByPid -RootPid $beProc.Id }
    Remove-Item $SessionFile -Force -ErrorAction SilentlyContinue
    Write-StartupStatus -State "failed" -Message $_.Exception.Message
    Write-Host "Check logs in $StateDir for details." -ForegroundColor Yellow
    exit 1
}
