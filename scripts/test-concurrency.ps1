$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$suffix = [Guid]::NewGuid().ToString('N')
$schema = 'at_concurrency_' + $suffix
$fixtureUser = 'atct_' + $suffix.Substring(0,12)
$fixturePassword = [Guid]::NewGuid().ToString('N')
$envPath = Join-Path ([System.IO.Path]::GetTempPath()) ($schema + '.env')
Push-Location $root
try {
    docker build --target build -t airtwin-next-mybatis-check .
    if ($LASTEXITCODE -ne 0) { throw 'Compilation failed' }
    $ready = $false
    for ($attempt=0; $attempt -lt 30; $attempt++) {
        try { $null = Invoke-RestMethod -Uri 'http://127.0.0.1:18080/health/live' -TimeoutSec 2; $ready=$true; break } catch { Start-Sleep -Seconds 1 }
    }
    if (-not $ready) { throw 'API has not completed startup/migrations' }
    $mysqlContainer = docker compose ps -q mysql
    $networks = docker inspect --format '{{json .NetworkSettings.Networks}}' $mysqlContainer | ConvertFrom-Json
    $network = @($networks.PSObject.Properties.Name)[0]
    $tables = @('at_job','at_job_dependency','sys_user','at_agent_run','at_compute_worker','at_asset_import','at_capacity_slot','at_agent_budget_day','at_agent_budget_call')
    $ddl = "CREATE DATABASE $schema; CREATE USER '$fixtureUser'@'%' IDENTIFIED BY '$fixturePassword'; GRANT ALL ON $schema.* TO '$fixtureUser'@'%'; "
    foreach ($table in $tables) { $ddl += "CREATE TABLE $schema.$table LIKE airtwin.$table; " }
    $ddl | docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot --default-character-set=utf8mb4'
    if ($LASTEXITCODE -ne 0) { throw 'Isolated fixture setup failed; apply V17 first' }
    @("MYSQL_PASSWORD=$fixturePassword", "CONCURRENCY_DB_USER=$fixtureUser", "CONCURRENCY_JDBC_URL=jdbc:mysql://mysql:3306/$schema`?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC") | Set-Content -LiteralPath $envPath -Encoding ascii
    docker run --rm --network $network --env-file $envPath --entrypoint sh airtwin-next-mybatis-check -c 'cd /tmp && jar xf /build/airtwin-api/target/airtwin-api.jar && export CLASSPATH="/build/airtwin-api/target/test-classes:BOOT-INF/classes:BOOT-INF/lib/*" && java com.airtwin.web.airtwin.QueueConcurrencyCheck'
    if ($LASTEXITCODE -ne 0) { throw 'Real MySQL concurrency checks failed' }
}
finally {
    "DROP DATABASE IF EXISTS $schema; DROP USER IF EXISTS '$fixtureUser'@'%';" | docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot'
    if (Test-Path -LiteralPath $envPath) { Remove-Item -LiteralPath $envPath }
    Pop-Location
}
