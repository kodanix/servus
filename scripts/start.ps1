$ErrorActionPreference = 'Stop'
$workspacePath = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $workspacePath
$pythonPath = Join-Path $workspacePath '.venv\Scripts\python.exe'
$appUrl = 'http://127.0.0.1:7865'
if (-not (Test-Path -LiteralPath $pythonPath)) {
    throw 'Run Setup-Servus.cmd first to install the local application.'
}
$alreadyRunning = $false
try {
    $response = Invoke-RestMethod -Uri "$appUrl/api/system" -TimeoutSec 2
    $alreadyRunning = $null -ne $response.projects_dir
} catch { }
if ($alreadyRunning) {
    Start-Process $appUrl
    exit
}
$dataPath = Join-Path $workspacePath 'data'
New-Item -ItemType Directory -Path $dataPath -Force | Out-Null
$serverProcess = Start-Process -FilePath $pythonPath -ArgumentList @('-m', 'servus', '--open') -WorkingDirectory $workspacePath -WindowStyle Hidden -RedirectStandardOutput (Join-Path $dataPath 'server.stdout.log') -RedirectStandardError (Join-Path $dataPath 'server.stderr.log') -PassThru
$serverProcess.Id | Set-Content -LiteralPath (Join-Path $dataPath 'server.pid')
for ($attempt = 0; $attempt -lt 45; $attempt++) {
    if ($serverProcess.HasExited) { throw 'Servus could not start. See data/server.stderr.log.' }
    try {
        $null = Invoke-RestMethod -Uri "$appUrl/api/system" -TimeoutSec 1
        exit
    } catch { Start-Sleep -Milliseconds 500 }
}
throw 'Servus is taking longer to start. See data/server.stderr.log.'
