param([switch]$SkipBrowser)

$ErrorActionPreference = 'Stop'
$workspacePath = Split-Path -Parent $PSScriptRoot
$pythonPath = Join-Path $workspacePath '.venv\Scripts\python.exe'
$ruffPath = Join-Path $workspacePath '.venv\Scripts\ruff.exe'

function Assert-Check([string]$name) {
    if ($LASTEXITCODE -ne 0) { throw "$name failed (exit $LASTEXITCODE)." }
}

Push-Location -LiteralPath $workspacePath
try {
    & $ruffPath check src tests scripts
    Assert-Check 'Python lint'
    & $pythonPath scripts/check-architecture.py
    Assert-Check 'Architecture boundaries'
    & $pythonPath scripts/release-source.py
    Assert-Check 'Release source boundary'
    & $pythonPath scripts/generate-api-types.py --check
    Assert-Check 'API contract generation'
    & $pythonPath -m pytest -q
    Assert-Check 'Backend tests'
    Push-Location -LiteralPath (Join-Path $workspacePath 'frontend')
    try {
        & npm.cmd run format:check
        Assert-Check 'Frontend formatting'
        & npm.cmd run test:unit
        Assert-Check 'Frontend resource tests'
        & npm.cmd run localization:check
        Assert-Check 'Translation coverage'
        & npm.cmd run build
        Assert-Check 'TypeScript and production build'
        if (-not $SkipBrowser) {
            & npx.cmd playwright test
            Assert-Check 'Browser tests'
        }
    } finally { Pop-Location }
    Push-Location -LiteralPath (Join-Path $workspacePath 'desktop')
    try {
        & npm.cmd test
        Assert-Check 'Desktop tests'
    } finally { Pop-Location }
} finally { Pop-Location }
