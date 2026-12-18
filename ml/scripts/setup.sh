#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
test -x .venv/bin/python || python3.11 -m venv .venv
.venv/bin/python -c "import sys; assert sys.version_info[:2] == (3, 11)"
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m pip check
.venv/bin/python scripts/check_environment.py
