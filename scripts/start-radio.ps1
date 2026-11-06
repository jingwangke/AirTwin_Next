param([switch]$SkipBuild)
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if(-not (Test-Path -LiteralPath '.env')) {
    throw 'Missing .env. Initialize the new project first with scripts/init-env.ps1 and scripts/init-worker-secret.ps1; do not copy or print production credentials.'
}
if(-not $SkipBuild) {
    & docker compose build worker
    if($LASTEXITCODE -ne 0) { throw 'Base worker image build failed' }
    & docker compose -f compose.yml -f compose.radio.yml build api worker
    if($LASTEXITCODE -ne 0) { throw 'Radio deployment image build failed' }
}
& docker compose -f compose.yml -f compose.radio.yml up -d --no-build
if($LASTEXITCODE -ne 0) { throw 'Radio deployment start failed' }
Write-Host 'Radio deployment started. API: http://127.0.0.1:18080 (unless API_PORT was changed).'
Write-Host 'Wait for /airtwin/capabilities to report radioMap=true before submitting RADIO_MAP.'
Write-Host 'This changes only the airtwin-next Docker project; original platform files are not modified.'
