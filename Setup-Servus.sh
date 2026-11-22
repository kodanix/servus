#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
command -v uv >/dev/null || { echo 'Install uv: https://docs.astral.sh/uv/getting-started/installation/'; exit 1; }
command -v npm >/dev/null || { echo 'Install Node.js 22 or newer: https://nodejs.org/'; exit 1; }
uv venv --python 3.12 .venv
backend=auto
if [[ "${1:-}" == --cpu ]]; then backend=cpu; fi
uv pip install --python .venv/bin/python --torch-backend "$backend" 'torch==2.8.0'
uv pip install --python .venv/bin/python -r requirements.lock 'SecretStorage==3.4.1' 'jeepney==0.9.0'
uv pip install --python .venv/bin/python --no-deps -e .
.venv/bin/python -m playwright install chromium --only-shell
cd frontend
npm ci
npm run build
echo 'Ready. Run: bash Start-Servus.sh'
