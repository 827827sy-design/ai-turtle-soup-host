$ErrorActionPreference = "SilentlyContinue"

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendRoot = Join-Path $projectRoot "python-backend"
$pythonPath = Join-Path $backendRoot ".venv\Scripts\python.exe"
$appUrl = "http://127.0.0.1:8000"
$healthUrl = "$appUrl/api/health"

function Test-TurtleSoupService {
  try {
    Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2 | Out-Null
    return $true
  } catch {
    return $false
  }
}

if (-not (Test-TurtleSoupService)) {
  if (-not (Test-Path -LiteralPath $pythonPath)) {
    Write-Host "Python backend venv was not found: $pythonPath"
    exit 1
  }

  $processInfo = New-Object System.Diagnostics.ProcessStartInfo
  $processInfo.FileName = $pythonPath
  $processInfo.Arguments = "-m uvicorn app.main:app --host 0.0.0.0 --port 8000"
  $processInfo.WorkingDirectory = $backendRoot
  $processInfo.UseShellExecute = $false
  $processInfo.CreateNoWindow = $true

  [System.Diagnostics.Process]::Start($processInfo) | Out-Null

  for ($attempt = 0; $attempt -lt 20; $attempt += 1) {
    Start-Sleep -Milliseconds 500
    if (Test-TurtleSoupService) {
      break
    }
  }
}

Start-Process $appUrl
