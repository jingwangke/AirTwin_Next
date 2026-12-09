param([string]$OutputDirectory = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
if (-not $OutputDirectory) {
    $OutputDirectory = Join-Path (Split-Path $root -Parent) ('deployment-artifacts/hybrid-' + (Get-Date -Format yyyyMMdd-HHmmss))
}
$null = New-Item -ItemType Directory -Path $OutputDirectory
$output = (Resolve-Path -LiteralPath $OutputDirectory).Path
$server = Join-Path $output 'server'
$workers = Join-Path $output 'local-workers'
$web = Join-Path $output 'web-build'
function Invoke-Checked([scriptblock]$Action) {
    & $Action
    if ($LASTEXITCODE -ne 0) { throw 'Build operation failed; no server changes were made.' }
}
Push-Location $root
try {
    Invoke-Checked { docker build -t airtwin-server-api:20261206-password1 . }
    Invoke-Checked { docker build -t airtwin-cloud-radio:20261206 -f compute/Dockerfile.radio compute }
    Invoke-Checked { docker build -t airtwin-cloud-agent:20261206 -f agent/Dockerfile . }
    $oldMock = $env:VITE_USE_MOCK
    $oldApi = $env:VITE_API_BASE_URL
    Push-Location frontend
    try {
        $env:VITE_USE_MOCK = 'false'
        $env:VITE_API_BASE_URL = ''
        Invoke-Checked { npm run build }
    } finally {
        $env:VITE_USE_MOCK = $oldMock
        $env:VITE_API_BASE_URL = $oldApi
        Pop-Location
    }
    Invoke-Checked { python "$PSScriptRoot/export-local.py" --server-dir $server --workers-dir $workers }
    Copy-Item "$PSScriptRoot/compose.override.yml", "$PSScriptRoot/import-business.py", "$PSScriptRoot/install-hybrid.py", "$PSScriptRoot/README.txt" -Destination $server
    Copy-Item "$root/deploy/ecs-2g/change-password.html" -Destination $server
    Copy-Item "$PSScriptRoot/compose.workers.yml", "$PSScriptRoot/prometheus.yml", "$PSScriptRoot/start-compute-tunnel.ps1", "$PSScriptRoot/start-cloud-workers.ps1", "$PSScriptRoot/README.txt" -Destination $workers
    $null = New-Item -ItemType Directory -Path $web
    Copy-Item "$root/frontend/dist" -Destination $web -Recurse
    Copy-Item "$root/deploy/ecs-2g/Dockerfile.web" -Destination "$web/Dockerfile"
    $nginx = [IO.File]::ReadAllText("$root/deploy/ecs-2g/nginx.conf").Replace('client_max_body_size 33m;', 'client_max_body_size 351m;')
    [IO.File]::WriteAllText("$web/nginx.conf", $nginx, [Text.UTF8Encoding]::new($false))
    Invoke-Checked { docker build -t airtwin-server-web:20261206-hybrid $web }
    Invoke-Checked { docker image save -o "$server/server-images.tar" airtwin-server-api:20261206-password1 airtwin-server-web:20261206-hybrid }
    Push-Location $workers
    try { Invoke-Checked { docker compose -f compose.workers.yml config --quiet } } finally { Pop-Location }
    Invoke-Checked { tar -czf "$output/airtwin-hybrid-server.tar.gz" -C $server compose.override.yml import-business.py install-hybrid.py README.txt change-password.html manifest.json shared.env hybrid-models.env business-data.sql artifacts.tar server-images.tar }
    Write-Host "Private server migration archive: $output/airtwin-hybrid-server.tar.gz"
    Write-Host "Local compute startup scripts: $workers"
} finally { Pop-Location }
