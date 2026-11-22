param([switch]$CpuOnly)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    throw 'Install the open-source uv Python manager from https://docs.astral.sh/uv/getting-started/installation/ and run this script again.'
}
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw 'Install Node.js 22 LTS or newer from https://nodejs.org and run this script again.'
}
uv venv --python 3.12 --allow-existing .venv
if ($LASTEXITCODE -ne 0) { throw 'Could not prepare the Python environment.' }
$torchIndex = if ($CpuOnly) { 'https://download.pytorch.org/whl/cpu' } else { 'https://download.pytorch.org/whl/cu128' }
uv pip install --python .venv\Scripts\python.exe 'torch==2.8.0' --index-url $torchIndex
if ($LASTEXITCODE -ne 0) { throw 'Could not install PyTorch.' }
uv pip install --python .venv\Scripts\python.exe -r requirements.lock
if ($LASTEXITCODE -ne 0) { throw 'Could not install dependencies.' }
& .venv\Scripts\python.exe -m playwright install chromium
if ($LASTEXITCODE -ne 0) { throw 'Could not install the Servus browser.' }
uv pip install --python .venv\Scripts\python.exe -e . --no-deps
if ($LASTEXITCODE -ne 0) { throw 'Could not install Servus.' }
Push-Location frontend
try {
    npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the interface dependencies.' }
    Push-Location ..
    try { node scripts\collect-frontend-licenses.mjs } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw 'Could not prepare dependency license notices.' }
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Could not build the interface.' }
} finally { Pop-Location }
Write-Host 'Servus is ready. Double-click Start Servus.vbs.'
