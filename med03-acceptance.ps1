param(
  [string]$PcaWgPrefix = "$env:TEMP/med03-phase1-maf-8m.gz",
  [string]$Fasta = "ml/signatures/pcawg_cache/genome.fa",
  [string]$IdReference = "ml/tmp/id.txt",
  [string]$Results = "$env:TEMP/med03-integrated-acceptance.json",
  [string]$PythonDependencies = "$env:TEMP/med03-api-deps",
  [string]$MongoBinary = $env:MONGOMS_SYSTEM_BINARY,
  [switch]$Stateless,
  [switch]$Browser
)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$env:PYTHONPATH = "$PythonDependencies;$root/ml/tests;$root/ml;$root"
$env:CLONAL_TEST_PYTHON = (Get-Command python).Source
$env:MED03_PCAWG_PREFIX = (Resolve-Path $PcaWgPrefix).Path
$env:REFERENCE_FASTA_GRCH37 = (Resolve-Path $Fasta).Path
$env:COSMIC_ID_GRCH37 = (Resolve-Path $IdReference).Path
$env:MED03_ACCEPTANCE_RESULTS = [IO.Path]::GetFullPath($Results)
$env:MED03_STATELESS_ONLY = if ($Stateless) { 'true' } else { 'false' }
$env:MED03_BROWSER = if ($Browser) { 'true' } else { 'false' }
$env:MONGOMS_RUNTIME_DOWNLOAD = 'false'
if ($MongoBinary) { $env:MONGOMS_SYSTEM_BINARY = (Resolve-Path $MongoBinary).Path }
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
Push-Location (Join-Path $root 'backend')
try {
    npm.cmd test -- tests/tumorResearchAcceptance.test.js
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
