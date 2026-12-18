$ErrorActionPreference = "Stop"
Push-Location (Join-Path $PSScriptRoot "..")
try {
    if (!(Test-Path .venv\Scripts\python.exe)) {
        py -3.11 -m venv .venv
        if ($LASTEXITCODE) { throw "Python 3.11 environment creation failed" }
    }
    .\.venv\Scripts\python.exe -c "import sys; assert sys.version_info[:2] == (3, 11)"
    if ($LASTEXITCODE) { throw "Python 3.11 required in .venv" }
    .\.venv\Scripts\python.exe -m ensurepip --upgrade
    if ($LASTEXITCODE) { throw "pip initialization failed" }
    .\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
    if ($LASTEXITCODE) { throw "Dependency installation failed" }
    .\.venv\Scripts\python.exe -m pip check
    if ($LASTEXITCODE) { throw "Dependency conflict" }
    .\.venv\Scripts\python.exe scripts\check_environment.py
    if ($LASTEXITCODE) { throw "Environment check failed" }
} finally {
    Pop-Location
}
