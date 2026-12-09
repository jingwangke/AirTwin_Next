function Test-AccountSecurity([string]$Username,[long]$UserId,[string]$Password,[string]$AdminToken) {
    $a=Login $Username $Password
    $b=Login $Username $Password
    Check ($a.code -eq 200 -and $b.code -eq 200) 'two simultaneous sessions created'
    $changedPassword=[Guid]::NewGuid().ToString('N')+'Aa1!'
    $reset=Api '/system/user/resetPwd' 'PUT' @{userId=$UserId;password=$changedPassword} $AdminToken
    Check ($reset.code -eq 200) 'admin resets user password'
    foreach($t in @($a.token,$b.token)) {
        $revoked=Api '/getInfo' 'GET' $null $t
        Check ($revoked.code -eq 401) 'password reset revokes existing session'
    }
    $old=Login $Username $Password
    Check ($old.code -ne 200) 'old password no longer works'
    $fresh=Login $Username $changedPassword
    Check ($fresh.code -eq 200) 'new password works'
    $disabled=Api '/system/user/changeStatus' 'PUT' @{userId=$UserId;status='1'} $AdminToken
    Check ($disabled.code -eq 200) 'administrator disables account'
    $revoked=Api '/getInfo' 'GET' $null $fresh.token
    Check ($revoked.code -eq 401) 'disabled account session rejected'
    $blocked=Login $Username $changedPassword
    Check ($blocked.code -ne 200) 'disabled account cannot log in'
    $null=Api '/system/user/changeStatus' 'PUT' @{userId=$UserId;status='0'} $AdminToken
    $revoked=Api '/getInfo' 'GET' $null $fresh.token
    Check ($revoked.code -eq 401) 'reenabling account does not revive old session'
    $fresh=Login $Username $changedPassword
    $selfPassword=[Guid]::NewGuid().ToString('N').Substring(0, 6)
    $change=Api '/system/user/profile/updatePwd' 'PUT' @{oldPassword=$changedPassword;newPassword=$selfPassword} $fresh.token
    Check ($change.code -eq 200) 'self-service password change accepts a nonempty password shorter than 12 characters'
    $revoked=Api '/getInfo' 'GET' $null $fresh.token
    Check ($revoked.code -eq 401) 'self-service password change requires fresh login'
    $fresh=Login $Username $selfPassword
    Check ($fresh.code -eq 200) 'login with self-changed password'
    $deleted=Api "/system/user/$UserId" 'DELETE' $null $AdminToken
    Check ($deleted.code -eq 200) 'administrator deletes test account'
    $revoked=Api '/getInfo' 'GET' $null $fresh.token
    Check ($revoked.code -eq 401) 'deleted account token rejected'
}
