$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Set-Location $root
. "$PSScriptRoot/database-stream.ps1"
# Explicit ordinary project: inherited verification environment cannot redirect it.
$directory=Join-Path $root 'backups'
$null=New-Item -ItemType Directory -Force -Path $directory
$name='airtwin-'+[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ')+'-'+[Guid]::NewGuid().ToString('N').Substring(0,8)+'.sql'
$path=Join-Path $directory $name
$partial=$path+'.partial'
try {
    $arguments=@('compose','-p','airtwin-next','-f','compose.yml','exec','-T','mysql','sh','-c',
        'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -u root --init-command="SET SESSION sort_buffer_size=16777216" --single-transaction --quick --hex-blob --no-tablespaces --set-gtid-purged=OFF --skip-add-locks --skip-comments --order-by-primary airtwin')
    Invoke-DatabaseStream -Arguments $arguments -OutputPath $partial
    if((Get-Item -LiteralPath $partial).Length -lt 100) { throw 'Database dump unexpectedly empty' }
    Move-Item -LiteralPath $partial -Destination $path
    $manifest=@{formatVersion=2;database='airtwin';sourceProject='airtwin-next';createdUtc=[DateTime]::UtcNow.ToString('o');
        file=$name;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash;bytes=(Get-Item -LiteralPath $path).Length;
        scope='MySQL airtwin only; Redis sessions, credentials, external volumes (including async map tiles) and images excluded'}
    [IO.File]::WriteAllText($path+'.json',($manifest|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
    Write-Host "Database backup created: $path"
    Write-Host 'Contains private application data and password hashes. Protect it; do not publish or commit it.'
    Write-Host 'Async map tiles require a matching backup of the artifacts volume; this SQL file alone is not a complete platform backup.'
    return $path
} finally {
    # Only this invocation's unique partial file; no recursive cleanup.
    if(Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial }
}
