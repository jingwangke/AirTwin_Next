function New-AirTwinTestRole([string]$Key,[string]$AdminToken) {
    $codes=@('airtwin:job:submit','airtwin:job:replan','airtwin:job:export','airtwin:job:delete','airtwin:project:delete')
    $menu=Api '/system/menu/list' 'GET' $null $AdminToken
    $menuIds=@{}
    foreach($code in $codes) {
        $matching=@($menu.data | Where-Object perms -eq $code)
        Check ($matching.Count -eq 1) "registered AirTwin permission $code"
        $menuIds[$code]=$matching[0].menuId
    }
    $body=@{roleName=$Key;roleKey=$Key;roleSort=10;status='0';menuIds=@($menuIds[$codes[0]])}
    Check ((Api '/system/role' 'POST' $body $AdminToken).code -eq 200) 'create role with submit only'
    $roles=Api "/system/role/list?roleKey=$Key" 'GET' $null $AdminToken
    $body.roleId=($roles.rows | Where-Object roleKey -eq $Key).roleId
    Check ($null -ne $body.roleId) 'test operation role stored by AirTwin'
    return @{body=$body;codes=$codes;menuIds=$menuIds}
}

function Test-AirTwinOperationPermissions([string]$ProjectId,[long]$UserId,[string]$OwnerToken,[string]$AdminToken,[hashtable]$Role) {
    $root="/airtwin/projects/$ProjectId"
    $fake=[Guid]::NewGuid().ToString()
    $normal=@{sceneId=$fake;sceneVersion=1;kind='VALIDATE_SCENE';options=@{}}
    $replan=@{sceneId=$fake;sceneVersion=1;kind='FLEET_PLAN';options=@{replanContext=@{sourceJobId=$fake}}}
    $me=Api '/airtwin/permissions' 'GET' $null $OwnerToken
    Check ($me.code -eq 200 -and @($me.data).Count -eq 0) 'unassigned owner has no privileged actions'
    Check ((Api "$root/jobs" 'GET' $null $OwnerToken).code -eq 200) 'unassigned owner can browse own records'
    Check ((Api "$root/jobs" 'POST' $normal $OwnerToken).code -eq 403) 'owner without submit grant cannot submit'
    Check ((Api "$root/jobs" 'POST' $replan $OwnerToken).code -eq 403) 'owner without replan grant cannot replan'
    Check ((Api "$root/deletion-summary" 'GET' $null $OwnerToken).code -eq 403) 'project deletion preview requires grant'
    Check ((Api $root 'DELETE' $null $OwnerToken).code -eq 403) 'owner without project delete grant cannot delete project'
    Check ((Api "$root/jobs/$fake" 'DELETE' $null $OwnerToken).code -eq 403) 'record deletion requires separate grant'
    foreach($format in @('xlsx','csv','json')) {
        Check ((Api "$root/jobs/$fake/export?format=$format&sheets=summary" 'GET' $null $OwnerToken).code -eq 403) "owner without export grant cannot download $format"
    }

    $body=$Role.body
    $roleId=$body.roleId
    Check ((Api "/system/role/authUser/selectAll?roleId=$roleId&userIds=$UserId" 'PUT' $null $AdminToken).code -eq 200) 'assign submit-only role through AirTwin'
    try {
        $me=Api '/airtwin/permissions' 'GET' $null $OwnerToken
        Check (@($me.data).Count -eq 1 -and $me.data -contains 'airtwin:job:submit') 'UI permission endpoint uses current role grants'
        Check ((Api "$root/jobs" 'POST' $normal $OwnerToken).code -eq 404) 'submit grant reaches normal scene validation'
        Check ((Api "$root/jobs" 'POST' $replan $OwnerToken).code -eq 403) 'submit-only grant cannot replan through same POST'
        Check ((Api "/system/role/changeStatus" 'PUT' @{roleId=$roleId;status='1'} $AdminToken).code -eq 200) 'disable operation role'
        Check ((Api "$root/jobs" 'POST' $normal $OwnerToken).code -eq 403) 'disabled role denied on existing session'
        $body.menuIds=@($Role.menuIds.Values)
        Check ((Api '/system/role' 'PUT' $body $AdminToken).code -eq 200) 'grant five operations for rest of integration suite'
        Check ((Api "$root/jobs" 'POST' $replan $OwnerToken).code -eq 404) 'replan grant reaches normal scene validation'
        Check ((Api "$root/deletion-summary" 'GET' $null $OwnerToken).code -eq 200) 'authorized owner can preview project deletion'
        foreach($format in @('xlsx','csv','json')) {
            Check ((Api "$root/jobs/$fake/export?format=$format&sheets=summary" 'GET' $null $AdminToken).code -eq 404) "authorized administrator still cannot export another owner's $format"
        }
    } finally {
        # Ensure the test owner can clean up the temporary project even if an assertion fails.
        $body.menuIds=@($Role.menuIds.Values)
        $null=Api '/system/role' 'PUT' $body $AdminToken
    }
}
