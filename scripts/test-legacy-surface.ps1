function Test-LegacySurface([string]$Token, [string]$Identity) {
    $cases = @(
        @('GET','/common/download?fileName=probe.txt&delete=true'),
        @('GET','/common/download/resource?resource=/profile/probe.txt'),
        @('POST','/common/upload'),
        @('POST','/common/uploads'),
        @('POST','/system/user/profile/avatar'),
        @('GET','/profile/probe.html'),
        @('GET','/profile/probe.js'),
        @('GET','/tool/probe.html'),
        @('GET','/monitor/job/list')
    )
    foreach ($case in $cases) {
        $code = 0
        try { $response = Api $case[1] $case[0] $null $Token; $code = $response.code }
        catch {
            if ($null -eq $_.Exception.Response) { throw }
            $code = [int]$_.Exception.Response.StatusCode
        }
        Check ($code -in @(401,403)) "$Identity denied legacy endpoint $($case[1])"
    }
}
