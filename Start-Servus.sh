#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
if [[ ! -x .venv/bin/python ]]; then echo 'Run bash Setup-Servus.sh first.'; exit 1; fi
exec .venv/bin/python -m servus --open
