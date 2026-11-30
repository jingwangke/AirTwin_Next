$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    docker build --target build -t airtwin-next-mybatis-check .
    if ($LASTEXITCODE -ne 0) { throw 'Java compilation failed' }
    docker run --rm --network none --entrypoint sh airtwin-next-mybatis-check -c 'cd /tmp && jar xf /build/airtwin-api/target/airtwin-api.jar && export CLASSPATH="/build/airtwin-api/target/test-classes:BOOT-INF/classes:BOOT-INF/lib/*" && java com.airtwin.web.airtwin.MapperContractCheck && java com.airtwin.web.airtwin.JobWorkbookCheck && java com.airtwin.web.airtwin.JobRecordCheck && java com.airtwin.web.airtwin.AgentPlatformToolsCheck && java com.airtwin.web.airtwin.AgentExecutionStoreCheck && java com.airtwin.web.airtwin.RedisCompatibilityCheck'
    if ($LASTEXITCODE -ne 0) { throw 'MyBatis or export checks failed' }
}
finally { Pop-Location }
