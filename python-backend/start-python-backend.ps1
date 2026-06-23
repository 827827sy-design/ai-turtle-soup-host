$ErrorActionPreference = "Stop"

Set-Location $PSScriptRoot

if (-not (Test-Path ".venv\Scripts\python.exe")) {
  Write-Host "Missing .venv. Run: python -m venv .venv; .\.venv\Scripts\Activate.ps1; python -m pip install -r requirements.txt"
  exit 1
}

.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
