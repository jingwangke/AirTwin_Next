$ErrorActionPreference='Stop'
$path=Join-Path (Split-Path $PSScriptRoot -Parent) '.env'
if(-not (Test-Path -LiteralPath $path)) { throw 'Initialize .env first' }
$lines=[IO.File]::ReadAllLines($path)
if($lines | Where-Object { $_ -match '^WORKER_SECRET=' }) { Write-Host 'Worker secret already configured; unchanged.'; exit 0 }
$secret=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
[IO.File]::AppendAllText($path,[Environment]::NewLine+"WORKER_SECRET=$secret"+[Environment]::NewLine,[Text.UTF8Encoding]::new($false))
Write-Host 'Added independent worker credential. Existing credentials were not changed.'
