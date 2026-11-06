$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    docker build --target build -t airtwin-next-mybatis-check .
    if ($LASTEXITCODE -ne 0) { throw 'Java compilation failed' }
    docker run --rm --network none --entrypoint sh airtwin-next-mybatis-check -c 'cd /tmp && jar xf /build/ruoyi-admin/target/ruoyi-admin.jar && java -cp "/build/ruoyi-admin/target/test-classes:BOOT-INF/classes:BOOT-INF/lib/*" com.ruoyi.web.airtwin.MapperContractCheck'
    if ($LASTEXITCODE -ne 0) { throw 'MyBatis contract checks failed' }
}
finally { Pop-Location }
