$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$path = Join-Path $root '.env'
if (Test-Path -LiteralPath $path) { throw '.env already exists; refusing to overwrite credentials.' }
function New-Secret {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
}
$lines = @(
    "MYSQL_PASSWORD=$(New-Secret)"
    "MYSQL_ROOT_PASSWORD=$(New-Secret)"
    "REDIS_PASSWORD=$(New-Secret)"
    "TOKEN_SECRET=$(New-Secret)"
    "WORKER_SECRET=$(New-Secret)"
    'BOOTSTRAP_ADMIN_USERNAME=airtwin'
    "BOOTSTRAP_ADMIN_PASSWORD=$(New-Secret)"
    'API_PORT=18080'
    'ALLOWED_ORIGINS=http://localhost:5173'
)
[IO.File]::WriteAllLines($path, $lines, [Text.UTF8Encoding]::new($false))
Write-Host 'Created .env. Administrator: airtwin. Read BOOTSTRAP_ADMIN_PASSWORD locally; do not share .env.'
