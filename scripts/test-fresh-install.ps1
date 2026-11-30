param([ValidateRange(1024,65535)][int]$Port=18081,[string]$BackupPath='')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Set-Location $root
if(-not (Test-Path -LiteralPath '.env')) { throw 'Existing .env required; this test never creates or changes credentials.' }
if($BackupPath) {
    $BackupPath=(Resolve-Path -LiteralPath $BackupPath).Path
    $manifest=Get-Content -LiteralPath ($BackupPath+'.json') -Raw | ConvertFrom-Json
    if($manifest.formatVersion -ne 2 -or $manifest.database -ne 'airtwin' -or
       (Get-FileHash -LiteralPath $BackupPath -Algorithm SHA256).Hash -ne $manifest.sha256 -or
       (Get-Item -LiteralPath $BackupPath).Length -ne $manifest.bytes) { throw 'Backup manifest/checksum validation failed' }
    . "$PSScriptRoot/database-stream.ps1"
}
$project='airtwin-verify-'+[Guid]::NewGuid().ToString('N').Substring(0,12)
$oldProject=$env:COMPOSE_PROJECT_NAME;$oldPort=$env:API_PORT;$oldFiles=$env:COMPOSE_FILE
$oldSeparator=$env:COMPOSE_PATH_SEPARATOR
$listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$Port)
try { $listener.Start() } finally { $listener.Stop() }
# Only resources in this newly generated project may be deleted by the cleanup.
if((& docker ps -aq --filter "label=com.docker.compose.project=$project") -or
   (& docker volume ls -q --filter "label=com.docker.compose.project=$project")) {
    throw 'Unexpected existing resources for generated verification project'
}
$started=$false
try {
    $env:COMPOSE_PROJECT_NAME=$project
    $env:API_PORT=[string]$Port
    $env:COMPOSE_PATH_SEPARATOR=';'
    $env:COMPOSE_FILE=(Join-Path $root 'compose.yml')+';'+(Join-Path $root 'compose.verify.yml')
    # Render only the project name: never print resolved secrets/configuration.
    $configuration=(& docker compose config --format json) | ConvertFrom-Json
    if($LASTEXITCODE -ne 0 -or $configuration.name -ne $project) { throw 'Compose project isolation validation failed' }
    if($configuration.services.api.ports.Count -ne 1 -or [int]$configuration.services.api.ports[0].published -ne $Port) {
        throw 'Verification port isolation validation failed'
    }
    $configuration=$null
    $started=$true
    if($BackupPath) {
        & docker compose up -d --no-build --wait --wait-timeout 180 mysql redis
        if($LASTEXITCODE -ne 0) { throw 'Isolated restore database startup failed' }
        $restoreArgs=@('compose','-p',$project,'-f','compose.yml','-f','compose.verify.yml','exec','-T','mysql','sh','-c',
            'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root --binary-mode=1 airtwin')
        Invoke-DatabaseStream -Arguments $restoreArgs -InputPath $BackupPath
        $checkPath=Join-Path ([IO.Path]::GetTempPath()) ('airtwin-restore-check-'+[Guid]::NewGuid().ToString('N')+'.sql')
        try {
            $dumpArgs=@('compose','-p',$project,'-f','compose.yml','-f','compose.verify.yml','exec','-T','mysql','sh','-c',
                'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -u root --init-command="SET SESSION sort_buffer_size=16777216" --single-transaction --quick --hex-blob --no-tablespaces --set-gtid-purged=OFF --skip-add-locks --skip-comments --order-by-primary airtwin')
            Invoke-DatabaseStream -Arguments $dumpArgs -OutputPath $checkPath
            if((Get-FileHash -LiteralPath $checkPath -Algorithm SHA256).Hash -ne $manifest.sha256) {
                throw 'Restored schema/data differs from the deterministic backup; API was not started'
            }
            Write-Host 'Restored schema/data dump SHA256 matches the original backup exactly.'
        } finally {
            if(Test-Path -LiteralPath $checkPath) { Remove-Item -LiteralPath $checkPath }
        }
        Write-Host 'Backup restored into the newly created isolated verification database only.'
    }
    & docker compose up -d --no-build
    if($LASTEXITCODE -ne 0) { throw 'Fresh installation startup failed' }
    $ready=$false
    for($i=0;$i -lt 120;$i++) {
        try {
            $health=Invoke-RestMethod "http://127.0.0.1:$Port/health/live" -TimeoutSec 2
            if($health.status -eq 'up') { $ready=$true;break }
        } catch { }
        Start-Sleep -Seconds 1
    }
    if(-not $ready) { throw 'Fresh API did not become ready within 120 seconds' }
    & "$PSScriptRoot/smoke-auth.ps1" -BaseUrl "http://127.0.0.1:$Port" -RestartApi
    if(-not $?) { throw 'Fresh installation smoke test failed' }
    Write-Host 'Fresh installation, migrations, login and API restart regression passed.'
} finally {
    try {
        if($started) {
            # Explicit project and files, not inherited user defaults; never use
            # prune or remove any resource in the ordinary airtwin-next project.
            & docker compose -p $project -f compose.yml -f compose.verify.yml down --volumes --remove-orphans
            if($LASTEXITCODE -ne 0) { Write-Warning "Cleanup failed for isolated project $project; inspect it manually." }
        }
    } finally {
        $env:COMPOSE_PROJECT_NAME=$oldProject;$env:API_PORT=$oldPort;$env:COMPOSE_FILE=$oldFiles
        $env:COMPOSE_PATH_SEPARATOR=$oldSeparator
    }
}
