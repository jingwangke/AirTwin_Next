param([string]$BaseUrl = 'http://127.0.0.1:18080', [switch]$PromptForPassword, [switch]$RestartApi, [switch]$RecoveryTest, [switch]$RateLimitTest, [switch]$RadioTest, [switch]$FleetTest, [switch]$FleetLightweightTest, [switch]$AssetQuotaTest)
$ErrorActionPreference = 'Stop'
if($FleetLightweightTest -and -not $FleetTest) { throw 'FleetLightweightTest requires FleetTest' }
$script:PassedChecks=0
Set-Location (Split-Path $PSScriptRoot -Parent)
. "$PSScriptRoot/test-scenes.ps1"
. "$PSScriptRoot/test-imports.ps1"
. "$PSScriptRoot/test-asset-quota.ps1"
. "$PSScriptRoot/test-jobs.ps1"
. "$PSScriptRoot/test-account-security.ps1"
. "$PSScriptRoot/test-operation-permissions.ps1"
. "$PSScriptRoot/test-worker-recovery.ps1"
. "$PSScriptRoot/test-rate-limits.ps1"
. "$PSScriptRoot/test-legacy-surface.ps1"
. "$PSScriptRoot/test-radio-workflow.ps1"
. "$PSScriptRoot/test-fleet-workflow.ps1"
$settings = @{}
Get-Content .env | ForEach-Object {
    if ($_ -match '^([^#=]+)=(.*)$') { $settings[$matches[1]] = $matches[2] }
}
function Check($condition, [string]$label) {
    if (-not $condition) { throw "FAIL: $label" }
    $script:PassedChecks++
    Write-Host "PASS: $label"
}
function Api([string]$path, [string]$method = 'GET', $body = $null, [string]$token = '') {
    $args = @{Uri="$BaseUrl$path"; Method=$method; TimeoutSec=15}
    if ($token) { $args.Headers = @{Authorization="Bearer $token"} }
    if ($null -ne $body) { $args.ContentType='application/json'; $args.Body=($body | ConvertTo-Json -Depth 8 -Compress) }
    return Invoke-RestMethod @args
}
function Login([string]$username, [string]$password) {
    $captcha = Api '/captchaImage'
    Check ($captcha.captchaEnabled -eq $true) 'captcha remains enabled'
    # Local integration-test fixture only: read this one generated challenge from our own Redis.
    # This does NOT expose an HTTP bypass and never disables captcha in the running application.
    $key = 'captcha_codes:' + $captcha.uuid
    $raw = & docker compose exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --raw GET "$1"' sh $key
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read local test captcha fixture' }
    $code = ($raw -join '').Trim('"')
    return Api '/login' 'POST' @{username=$username;password=$password;uuid=$captcha.uuid;code=$code}
}
$adminUsername = if ($settings.BOOTSTRAP_ADMIN_USERNAME) { $settings.BOOTSTRAP_ADMIN_USERNAME } else { 'airtwin' }
$adminPassword = $settings.BOOTSTRAP_ADMIN_PASSWORD
if ($PromptForPassword) {
    $credential = Get-Credential -UserName $adminUsername -Message 'AirTwin test administrator password'
    if ($null -eq $credential) { throw 'Credential prompt cancelled' }
    $adminPassword = $credential.GetNetworkCredential().Password
}
$anon = Api '/airtwin/capabilities'
Check ($anon.code -eq 401) 'anonymous access rejected'
Check ((Api '/airtwin/permissions').code -eq 401) 'operation permission discovery requires login'
$live=Api '/health/live'
Check ($live.status -eq 'up') 'public liveness endpoint'
$privateHealth=Api '/airtwin/health'
Check ($privateHealth.code -eq 401) 'detailed health requires login'
$bad = Login $adminUsername 'deliberately-wrong-password'
Check ($bad.code -ne 200 -and -not $bad.token) 'wrong password rejected'
$login = Login $adminUsername $adminPassword
Check ($login.code -eq 200 -and $login.token) 'administrator login'
$token = $login.token
$me = Api '/getInfo' 'GET' $null $token
Check ($me.user.userName -eq $adminUsername) 'current identity'
Test-LegacySurface $token 'administrator'
Test-LegacySurface '' 'anonymous'
$health=$null
# The API can accept logins before a newly started Worker finishes its retry delay.
for($attempt=0;$attempt -lt 45;$attempt++) {
    $health=Api '/airtwin/health' 'GET' $null $token
    if($health.code -eq 200 -and $health.data.workerOnline) { break }
    Start-Sleep -Seconds 1
}
Check ($health.code -eq 200 -and $health.data.mysql -eq 'up' -and $health.data.redis -eq 'up' -and $health.data.workerOnline) 'MySQL Redis and compute worker readiness'
$caps = Api '/airtwin/capabilities' 'GET' $null $token
Check ($caps.code -eq 200 -and $caps.data.trajectoryPlanning -eq $false) 'capabilities do not claim unimplemented planning'
$registration = Api '/register' 'POST' @{username='registration_probe';password='DoNotCreate123!'}
Check ($registration.code -ne 200) 'public registration closed'
$probe = 'probe_' + [Guid]::NewGuid().ToString('N').Substring(0, 10)
$probePassword = [Guid]::NewGuid().ToString('N') + 'Aa1!'
$id = $null
$projectId = $null
$operationRoleId = $null
try {
    $created = Api '/system/user' 'POST' @{userName=$probe;nickName='Temporary auth test';password=$probePassword;deptId=103;roleIds=@();postIds=@();status='0'} $token
    Check ($created.code -eq 200) 'administrator creates account'
    $list = Api "/system/user/list?userName=$probe" 'GET' $null $token
    $id = ($list.rows | Where-Object userName -eq $probe | Select-Object -First 1).userId
    Check ($null -ne $id) 'account persisted in MySQL'
    $ordinary = Login $probe $probePassword
    Check ($ordinary.code -eq 200) 'ordinary account login'
    Test-LegacySurface $ordinary.token 'ordinary account'
    $blankProject = Api '/airtwin/projects' 'POST' @{name='   '} $ordinary.token
    Check ($blankProject.code -ne 200) 'blank project name rejected'
    $longProject = Api '/airtwin/projects' 'POST' @{name=('x' * 101)} $ordinary.token
    Check ($longProject.code -ne 200) 'project name length bounded'
    $project = Api '/airtwin/projects' 'POST' @{name='Isolation smoke test';description='Temporary project';owner_id=1} $ordinary.token
    Check ($project.code -eq 200 -and $project.data.owner_id -eq $id) 'project owner comes from authenticated identity'
    $projectId = $project.data.id
    $operationRole = New-AirTwinTestRole $probe $token
    $operationRoleId = $operationRole.body.roleId
    Test-AirTwinOperationPermissions $projectId $id $ordinary.token $token $operationRole
    $ownList = Api '/airtwin/projects?page=1&size=10' 'GET' $null $ordinary.token
    Check (@($ownList.rows | Where-Object id -eq $projectId).Count -eq 1) 'owner can list project'
    $adminList = Api '/airtwin/projects' 'GET' $null $token
    Check (@($adminList.rows | Where-Object id -eq $projectId).Count -eq 0) 'other user list excludes project'
    $hidden = Api "/airtwin/projects/$projectId" 'GET' $null $token
    Check ($hidden.code -eq 404) 'other user cannot read project'
    $overwrite = Api "/airtwin/projects/$projectId" 'PUT' @{name='Unauthorized edit'} $token
    Check ($overwrite.code -eq 404) 'other user cannot edit project'
    $remove = Api "/airtwin/projects/$projectId" 'DELETE' $null $token
    Check ($remove.code -eq 404) 'other user cannot delete project'
    $edited = Api "/airtwin/projects/$projectId" 'PUT' @{name='Updated project';description='Verified'} $ordinary.token
    Check ($edited.code -eq 200 -and $edited.data.name -eq 'Updated project') 'owner can update project'
    $invalidPage = Api '/airtwin/projects?size=101' 'GET' $null $ordinary.token
    Check ($invalidPage.code -eq 400) 'page size bounded'
    Test-SceneWorkflow $projectId $ordinary.token $token -RestartApi:$RestartApi
    Test-ImportWorkflow $projectId $ordinary.token $token
    if($AssetQuotaTest) { Test-AssetQuota $ordinary.token }
    Test-JobWorkflow $projectId $ordinary.token $token
    if($RadioTest) { Test-RadioWorkflow $projectId $ordinary.token $token }
    if($FleetTest) { Test-FleetWorkflow $projectId $ordinary.token $token }
    $removed = Api "/airtwin/projects/$projectId" 'DELETE' $null $ordinary.token
    Check ($removed.code -eq 200) 'owner can delete project'
    $gone = Api "/airtwin/projects/$projectId" 'GET' $null $ordinary.token
    Check ($gone.code -eq 404) 'deleted project unavailable'
    $projectId = $null
    $short = Api '/system/user/resetPwd' 'PUT' @{userId=$id;password='short'} $token
    Check ($short.code -ne 200) 'short password rejected'
    $long = Api '/system/user/resetPwd' 'PUT' @{userId=$id;password=('a' * 73)} $token
    Check ($long.code -ne 200) 'password over BCrypt byte limit rejected'
    $unicode = Api '/system/user/resetPwd' 'PUT' @{userId=$id;password=([string][char]0x4e2d * 25)} $token
    Check ($unicode.code -ne 200) 'UTF-8 byte limit enforced for non-ASCII passwords'
    $denied = Api '/system/user/list' 'GET' $null $ordinary.token
    Check ($denied.code -eq 403) 'ordinary account cannot list users'
    $null = Api '/logout' 'POST' $null $ordinary.token
    $revoked = Api '/getInfo' 'GET' $null $ordinary.token
    Check ($revoked.code -eq 401) 'ordinary logout invalidates token'
    Test-AccountSecurity $probe $id $probePassword $token
    $id=$null
} finally {
    if ($null -ne $projectId -and $ordinary.token) { $null = Api "/airtwin/projects/$projectId" 'DELETE' $null $ordinary.token }
    if ($null -ne $id) { $null = Api "/system/user/$id" 'DELETE' $null $token }
    if ($null -ne $operationRoleId) { $null = Api "/system/role/$operationRoleId" 'DELETE' $null $token }
}
$null = Api '/logout' 'POST' $null $token
$expired = Api '/getInfo' 'GET' $null $token
Check ($expired.code -eq 401) 'logout invalidates token'
if($RateLimitTest) { Test-AuthRateLimit }
Write-Host "Completed $script:PassedChecks integration checks. No credentials or tokens printed."
