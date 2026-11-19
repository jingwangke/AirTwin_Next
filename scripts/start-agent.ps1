param([switch]$Radio)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    $files=@('-f','compose.yml')
    # Preserve an existing radio deployment even when the switch was omitted.
    $radioRunning=& docker ps -q --filter 'label=com.docker.compose.project=airtwin-next' --filter 'label=com.docker.compose.service=worker' --filter 'ancestor=airtwin-next-radio:dev'
    if($LASTEXITCODE -ne 0){throw 'Docker is unavailable'}
    if($Radio -or $radioRunning){$files+=@('-f','compose.radio.yml')}
    $files+=@('-f','compose.agent.yml')
    & docker compose @files config --quiet
    if($LASTEXITCODE -ne 0){throw 'Agent configuration is incomplete; check local .env'}
    # Do not rebuild or replace an existing compute worker as part of Agent startup.
    & docker compose @files up -d --build api agent
    if($LASTEXITCODE -ne 0){throw 'Agent startup failed'}
    Write-Host 'Agent services started. Open the existing workbench at http://127.0.0.1:5174/ and select AI assistant.'
    Write-Host 'If the frontend is not running, start Vite from frontend as documented in README_LIVE.md.'
} finally {Pop-Location}
