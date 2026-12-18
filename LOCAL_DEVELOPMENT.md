# WinterVault — Local Development Guide

This guide covers running, stopping, testing, and cleaning up WinterVault locally on Windows.

## 1. Prerequisites

- **Python 3.12** virtualenv: `C:\Users\Srinivash\AppData\Local\WinterVault\venvs\wp01-uv\Scripts\python.exe` (managed with `uv`)
- **Node.js & npm** with `frontend\node_modules` installed
- **Docker Desktop** (Docker Engine running `linux/amd64` / BuildKit)
- **AWS SAM CLI** (`sam`) and local build artifacts at `infrastructure\.aws-sam\build\template.yaml`

*(No AWS credentials or AWS cloud resources are required for local development.)*

## 2. Start WinterVault Locally

From the repository root (`D:\Study\Hackathons\WinterVault`):

```powershell
.\start-local.ps1
```

This starts:
- **Backend (SAM Local API):** `http://127.0.0.1:8000`
- **Frontend (Vite):** `http://localhost:5173` (`VITE_API_BASE_URL=http://127.0.0.1:8000`, `VITE_USE_MOCK_API=false`)

Logs and session metadata are stored outside Git in `%LOCALAPPDATA%\WinterVault\local-dev\`.

For **UI-only mock mode** (no Docker or backend required):

```powershell
Set-Location D:\Study\Hackathons\WinterVault\frontend
npm run dev:mock
```

## 3. Stop WinterVault Locally

```powershell
.\stop-local.ps1
```

This stops only the frontend, backend, and SAM Lambda containers created by `start-local.ps1`, removes `session.json`, and leaves Docker Desktop and all Docker images running/intact. It is safe to run multiple times.

## 4. Inspect Docker Images

```powershell
docker images
docker system df
```

## 5. Preview Cleanup Candidates (Dry Run)

```powershell
.\cleanup-local.ps1
```

By default, `cleanup-local.ps1` runs in **read-only dry-run mode**: it lists all local images, marks base/active/rollback/SAM-build/container-referenced images as `KEEP`, and flags obsolete smoke/superseded images as `CANDIDATE`.

## 6. Execute Cleanup (Interactive Confirmation)

```powershell
.\cleanup-local.ps1 -Execute
```

You will be prompted to type each candidate image's exact `Repository:Tag` before `docker image rm` runs. Protected images are never offered for deletion, and broad prune commands are never used.

## 7. Troubleshooting

- **Port `8000` or `5173` already in use:** `start-local.ps1` refuses to kill unknown processes. Inspect the reported PID, stop the conflicting process manually (or run `.\stop-local.ps1` if it is a tracked session), and retry.
- **Missing `.aws-sam\build\template.yaml`:** Run `sam build --use-buildkit --template-file template.yaml` in `infrastructure\`.
- **Docker Engine stopped:** `start-local.ps1` launches Docker Desktop automatically and waits up to 90 seconds for readiness.
- **Startup failure logs:** Inspect `backend-stderr.log` and `frontend-stderr.log` in `%LOCALAPPDATA%\WinterVault\local-dev\`.
