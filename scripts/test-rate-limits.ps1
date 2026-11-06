function Test-AuthRateLimit {
    $limited=$false
    for($i=0;$i -lt 65;$i++) {
        $response=Invoke-WebRequest -Uri "$BaseUrl/login" -Method POST -ContentType 'application/json' -Body '{"username":"rate-probe","password":"unusedPassword123","code":"invalid","uuid":"missing"}' -SkipHttpErrorCheck
        if([int]$response.StatusCode -eq 429) {
            $body=$response.Content | ConvertFrom-Json
            Check ($body.code -eq 429 -and $response.Headers['Retry-After']) 'login rate limit returns 429 and Retry-After'
            $limited=$true;break
        }
    }
    Check $limited 'login rate limiting activates'
    $response=Invoke-WebRequest -Uri "$BaseUrl/login" -Method POST -Headers @{'X-Forwarded-For'='198.51.100.99'} -ContentType 'application/json' -Body '{}' -SkipHttpErrorCheck
    Check ([int]$response.StatusCode -eq 429) 'spoofed forwarded address does not bypass login limit'
    Write-Host 'Login from this direct peer is throttled for at most 60 seconds; test did not disable security controls.'
}
