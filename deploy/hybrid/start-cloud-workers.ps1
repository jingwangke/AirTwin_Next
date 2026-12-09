$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (-not (Test-Path .env) -or -not (Test-Path hybrid-models.env)) { throw 'Missing private worker configuration.' }
    $health = Invoke-RestMethod 'http://127.0.0.1:18089/health/live' -TimeoutSec 10
    if ($health.status -ne 'up') { throw 'Cloud API is not ready.' }
    & docker run --rm --env 'HTTP_PROXY=' --env 'HTTPS_PROXY=' airtwin-cloud-radio:20261206 python -c "import urllib.request; print('Docker-to-tunnel HTTP status:', urllib.request.urlopen('http://host.docker.internal:18089/health/live', timeout=10).status)"
    if ($LASTEXITCODE -ne 0) { throw 'Docker cannot reach the compute tunnel.' }
    & docker compose -f compose.workers.yml config --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Worker configuration is invalid.' }
    & docker compose -f compose.workers.yml up -d --pull never
    if ($LASTEXITCODE -ne 0) { throw 'Worker startup failed.' }
    Write-Host 'Cloud compute workers started. Your computer, Docker and compute SSH tunnel must remain running for new calculations.'
    Write-Host 'Optional local metrics: http://localhost:19290'
} finally { Pop-Location }
