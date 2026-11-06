function Worker-Api([string]$Path,[string]$Method='POST',$Body=@{}) {
    $args=@{Uri="$BaseUrl/internal/worker$Path";Method=$Method;TimeoutSec=15;Headers=@{'X-AirTwin-Worker-Key'=$settings.WORKER_SECRET}}
    if($Method -ne 'GET') { $args.ContentType='application/json';$args.Body=($Body|ConvertTo-Json -Depth 15 -Compress) }
    return Invoke-RestMethod @args
}
function Test-WorkerRecovery([string]$Root,[string]$SceneId,[string]$OwnerToken) {
    $status=Worker-Api '/status' 'GET'
    if($status.data.activeTasks -ne 0) { throw 'Recovery test requires an idle dedicated test deployment; will not interrupt active work.' }
    $id=$null
    try {
        & docker compose stop worker
        if($LASTEXITCODE -ne 0) { throw 'Cannot stop test worker' }
        $status=Worker-Api '/status' 'GET'
        if($status.data.activeTasks -ne 0) { throw 'Another task appeared; recovery test aborted.' }
        $queued=Api "$Root/jobs" 'POST' @{sceneId=$SceneId;sceneVersion=1;kind='VALIDATE_SCENE';options=@{inputCoordinates='LOCAL_ENU'}} $OwnerToken
        $id=$queued.data.id
        $lease=Worker-Api '/claim'
        Check ($lease.data.id -eq $id) 'worker claims queued task'
        $first=$lease.data.leaseToken
        $forged=Worker-Api "/jobs/$id/heartbeat" 'POST' @{leaseToken='invalid';progress=10}
        Check ($forged.code -eq 409) 'invalid lease cannot update task'
        $activeDelete=Api "$Root/jobs/$id" 'DELETE' $null $OwnerToken
        Check ($activeDelete.code -eq 409) 'running task cannot be deleted'
        # No heartbeat: exercise real 30-second expiry and Java's independent reaper.
        for($i=0;$i -lt 80;$i++) {
            $state=Api "$Root/jobs/$id" 'GET' $null $OwnerToken
            if($state.data.state -eq 'QUEUED') { break }
            Start-Sleep -Milliseconds 500
        }
        Check ($state.data.state -eq 'QUEUED' -and $state.data.attempts -eq 1) 'dead worker lease automatically requeued without a worker process'
        $lease=Worker-Api '/claim'
        Check ($lease.data.id -eq $id -and $lease.data.leaseToken -ne $first) 'retry receives a new fencing token'
        $stale=Worker-Api "/jobs/$id/complete" 'POST' @{leaseToken=$first;state='SUCCEEDED';result=@{invalid=$true}}
        Check ($stale.code -eq 409) 'stale worker cannot overwrite retry result'
        $cancel=Api "$Root/jobs/$id/cancel" 'POST' $null $OwnerToken
        Check ($cancel.data.state -eq 'CANCEL_REQUESTED') 'running cancellation persisted'
        $heartbeat=Worker-Api "/jobs/$id/heartbeat" 'POST' @{leaseToken=$lease.data.leaseToken;progress=20}
        Check ($heartbeat.data.cancelRequested -eq $true) 'worker receives cancellation signal'
        $completed=Worker-Api "/jobs/$id/complete" 'POST' @{leaseToken=$lease.data.leaseToken;state='SUCCEEDED';result=@{ignored=$true}}
        $done=Api "$Root/jobs/$id/result" 'GET' $null $OwnerToken
        Check ($completed.code -eq 200 -and $done.data.state -eq 'CANCELLED' -and $null -eq $done.data.result) 'cancellation wins over late success'
        $null=Api "$Root/jobs/$id" 'DELETE' $null $OwnerToken
        $id=$null
        $queued=Api "$Root/jobs" 'POST' @{sceneId=$SceneId;sceneVersion=1;kind='VALIDATE_SCENE';options=@{inputCoordinates='LOCAL_ENU'}} $OwnerToken
        $id=$queued.data.id
        $cancel=Api "$Root/jobs/$id/cancel" 'POST' $null $OwnerToken
        Check ($cancel.data.state -eq 'CANCELLED') 'queued cancellation completes without a worker'
        $null=Api "$Root/jobs/$id" 'DELETE' $null $OwnerToken
        $id=$null
        $queued=Api "$Root/jobs" 'POST' @{sceneId=$SceneId;sceneVersion=1;kind='VALIDATE_SCENE';options=@{inputCoordinates='LOCAL_ENU'}} $OwnerToken
        $id=$queued.data.id
        for($attempt=1;$attempt -le 3;$attempt++) {
            $lease=Worker-Api '/claim'
            Check ($lease.data.id -eq $id) "retry-exhaustion attempt $attempt claimed"
            $expected=if($attempt -eq 3) {'FAILED'} else {'QUEUED'}
            for($n=0;$n -lt 80;$n++) {
                $state=Api "$Root/jobs/$id" 'GET' $null $OwnerToken
                if($state.data.state -eq $expected) { break }
                Start-Sleep -Milliseconds 500
            }
            Check ($state.data.state -eq $expected -and $state.data.attempts -eq $attempt) "real lease expiry $attempt reaches $expected"
        }
        $stale=Worker-Api "/jobs/$id/complete" 'POST' @{leaseToken=$lease.data.leaseToken;state='SUCCEEDED';result=@{invalid=$true}}
        Check ($stale.code -eq 409) 'exhausted job rejects stale success'
        $again=Worker-Api '/claim'
        Check (-not $again.data.id) 'exhausted job cannot be claimed a fourth time'
    } finally {
        & docker compose start worker
        if($LASTEXITCODE -ne 0) { throw 'Restore worker failed; start worker manually' }
        if($id) {
            $null=Api "$Root/jobs/$id/cancel" 'POST' $null $OwnerToken
            $null=Wait-JobResult $Root $id $OwnerToken
            $null=Api "$Root/jobs/$id" 'DELETE' $null $OwnerToken
        }
    }
}
