$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendRoot = Join-Path $projectRoot "python-backend"
$venvRoot = Join-Path $backendRoot ".venv"
$pythonPath = Join-Path $venvRoot "Scripts\python.exe"
$requirementsPath = Join-Path $backendRoot "requirements.txt"
$installMarker = Join-Path $venvRoot ".requirements-installed"
$appUrl = "http://127.0.0.1:8000"
$healthUrl = "$appUrl/api/health"

function Find-Python {
  $commands = @("py -3", "python")
  foreach ($command in $commands) {
    try {
      $null = Invoke-Expression "$command --version"
      return $command
    } catch {
      continue
    }
  }
  throw "Python was not found. Please install Python 3.11+ first."
}

function Test-TurtleSoupService {
  try {
    Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2 | Out-Null
    return $true
  } catch {
    return $false
  }
}

Set-Location $backendRoot

if (-not (Test-Path -LiteralPath $pythonPath)) {
  Write-Host "Creating local Python environment..."
  $pythonCommand = Find-Python
  Invoke-Expression "$pythonCommand -m venv `"$venvRoot`""
}

if (
  -not (Test-Path -LiteralPath $installMarker) -or
  ((Get-Item -LiteralPath $requirementsPath).LastWriteTime -gt (Get-Item -LiteralPath $installMarker).LastWriteTime)
) {
  Write-Host "Installing dependencies. This only takes a while the first time..."
  & $pythonPath -m pip install --upgrade pip
  & $pythonPath -m pip install -r $requirementsPath
  "ok" | Set-Content -LiteralPath $installMarker -Encoding UTF8
}

if (-not (Test-TurtleSoupService)) {
  Write-Host "Starting AI turtle soup host..."
  $processInfo = New-Object System.Diagnostics.ProcessStartInfo
  $processInfo.FileName = $pythonPath
  $processInfo.Arguments = "-m uvicorn app.main:app --host 0.0.0.0 --port 8000"
  $processInfo.WorkingDirectory = $backendRoot
  $processInfo.UseShellExecute = $false
  $processInfo.CreateNoWindow = $true
  [System.Diagnostics.Process]::Start($processInfo) | Out-Null

  for ($attempt = 0; $attempt -lt 40; $attempt += 1) {
    Start-Sleep -Milliseconds 500
    if (Test-TurtleSoupService) {
      break
    }
  }
}

if (Test-TurtleSoupService) {
  Start-Process $appUrl
  Write-Host "Ready: $appUrl"
} else {
  throw "The service did not start. Please check python-backend logs or run the script again."
}
