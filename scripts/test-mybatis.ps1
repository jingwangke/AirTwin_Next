$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    docker build --target build -t airtwin-next-mybatis-check .
    if ($LASTEXITCODE -ne 0) { throw 'Java compilation failed' }
    docker run --rm --network none --entrypoint sh airtwin-next-mybatis-check -c 'cd /tmp && jar xf /build/ruoyi-admin/target/ruoyi-admin.jar && export CLASSPATH="/build/ruoyi-admin/target/test-classes:BOOT-INF/classes:BOOT-INF/lib/*" && java com.ruoyi.web.airtwin.MapperContractCheck && java com.ruoyi.web.airtwin.JobWorkbookCheck && java com.ruoyi.web.airtwin.JobRecordCheck && java com.ruoyi.web.airtwin.AgentPlatformToolsCheck && java com.ruoyi.web.airtwin.AgentExecutionStoreCheck'
    if ($LASTEXITCODE -ne 0) { throw 'MyBatis or export checks failed' }
}
finally { Pop-Location }
