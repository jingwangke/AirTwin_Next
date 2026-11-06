function Wait-FleetTestService([string]$Token) {
    for($n=0;$n -lt 80;$n++) {
        try {
            $health=Api '/airtwin/health' 'GET' $null $Token
            if($health.code -eq 200 -and $health.data.workerOnline) { return }
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    throw 'API/worker not ready after deployment switch'
}
function Test-FleetWorkflow([string]$ProjectId,[string]$OwnerToken,[string]$OtherToken) {
    $root="/airtwin/projects/$ProjectId"
    $fleetIds=[System.Collections.Generic.List[string]]::new()
    $sourceIds=[System.Collections.Generic.List[string]]::new()
    $sceneId=$null;$secondScene=$null;$secondProject=$null;$version=1;$switched=$false
    try {
        $doc=Get-Content "$PSScriptRoot/../doc/scene-example.json" -Raw | ConvertFrom-Json -AsHashtable
        $doc.bounds.widthM=100;$doc.bounds.lengthM=100;$doc.bounds.maxAltitudeM=100
        $doc.baseStations=@(@{id='BS1';name='Fleet radio fixture';xM=50;yM=50;heightM=60;sectors=@(
            @{id='S1';pattern='OMNI';azimuthDeg=0;mechanicalTiltDeg=0;electricalTiltDeg=0;txPowerDbm=30;antennaGainDbi=0;frequencyMhz=3500;bandwidthMhz=100;txPorts=1})})
        $created=Api "$root/scenes" 'POST' $doc $OwnerToken
        Check ($created.code -eq 200) 'fleet test scene created'
        $sceneId=$created.data.id
        $source=Api "$root/jobs" 'POST' @{sceneId=$sceneId;sceneVersion=1;kind='RADIO_MAP';options=@{heightsM=@(20,40);gridResolutionM=10;samplesPerTx=20000;maxDepth=0;includeSectorPower=$true}} $OwnerToken
        Check ($source.code -eq 200) 'real radio source for fleet accepted'
        $radioId=$source.data.id;$sourceIds.Add($radioId)
        $radio=Wait-JobResult $root $radioId $OwnerToken
        Check ($radio.state -eq 'SUCCEEDED') 'real multi-height radio source completed before planning'
        if($FleetLightweightTest) {
            $status=Worker-Api '/status' 'GET'
            if($status.data.activeTasks -ne 0) { throw 'Mode switch requires idle dedicated test deployment' }
            $switched=$true
            & docker compose up -d --no-build api worker
            if($LASTEXITCODE -ne 0) { throw 'Cannot switch to lightweight test deployment' }
            Wait-FleetTestService $OwnerToken
            $capabilities=Api '/airtwin/capabilities' 'GET' $null $OwnerToken
            Check (-not $capabilities.data.radioMapEnabled -and $capabilities.data.staticRadioMultiUavPlanning) 'fleet planning can reuse persisted radio with native solver disabled'
        }
        $tasks=@(@{uavId='east';start=@(10,50,20);goal=@(90,50,20)},@{uavId='north';start=@(50,10,20);goal=@(50,90,20)})
        $request=@{sceneId=$sceneId;sceneVersion=1;kind='FLEET_PLAN';requestKey=[Guid]::NewGuid().ToString('N');options=@{
            radioJobId=$radioId;tasks=$tasks;altitudeLayersM=@(20,40);gridResolutionM=10;safetyMarginM=1;maxDurationSeconds=40}}
        $foreign=Api "$root/jobs" 'POST' $request $OtherToken
        Check ($foreign.code -eq 404) 'other user cannot plan from another project radio map'
        $request.options.Remove('radioJobId')
        $missing=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($missing.code -eq 400) 'fleet requires server-side radio job reference'
        $request.options.radioJobId=[Guid]::NewGuid().ToString()
        $absent=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($absent.code -eq 404) 'unknown radio job rejected'
        $request.options.radioJobId=$radioId
        $fleet=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($fleet.code -eq 200) 'fleet plan queued with immutable radio dependency'
        $id=$fleet.data.id;$fleetIds.Add($id)
        $duplicate=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($duplicate.code -eq 200 -and $duplicate.data.id -eq $id) 'fleet submission idempotency preserved'
        $blocked=Api "$root/jobs/$radioId" 'DELETE' $null $OwnerToken
        Check ($blocked.code -eq 409) 'source radio result cannot be deleted while fleet depends on it'
        $done=Wait-JobResult $root $id $OwnerToken
        Check ($done.state -eq 'SUCCEEDED' -and $done.result.paths.Count -eq 2) 'real Sionna result drives two-UAV planning through isolated child'
        Check ($done.result.engine -eq 'bounded-3d-time-cbs-static-radio-v1' -and $done.result.cbsExpandedNodes -gt 1) 'crossing routes require actual conflict resolution'
        Check ($done.result.continuousSeparationAuditPassed -and $done.result.geometryAndRadioAuditPassed) 'fleet final continuous separation and geometry/radio audits pass'
        Check ($done.result.radioJobId -eq $radioId -and $done.result.radioSceneSha256 -eq $created.data.content_sha256) 'fleet result traces exact radio job and scene hash'
        $input=Api "$root/jobs/$id/input" 'GET' $null $OwnerToken
        Check ($input.code -eq 200 -and $input.data.radio_job_id -eq $radioId -and $input.data.scene_version -eq 1 -and
            $input.data.options.tasks.Count -eq 2 -and $input.data.content_sha256 -eq $created.data.content_sha256) 'owner can inspect exact persisted planning input and dependency'
        Check (-not ($input.data.PSObject.Properties.Name -contains 'lease_token')) 'task input endpoint never exposes worker lease'
        $hiddenInput=Api "$root/jobs/$id/input" 'GET' $null $OtherToken
        Check ($hiddenInput.code -eq 404) 'planning input is isolated from other users'
        $unauthorized=Invoke-RestMethod -Uri "$BaseUrl/internal/worker/jobs/$id/radio" -Headers @{Authorization="Bearer $OwnerToken";'X-AirTwin-Lease'='invalid'} -TimeoutSec 15
        Check ($unauthorized.code -eq 401) 'user token cannot download worker-only radio dependency'
        $stale=Invoke-RestMethod -Uri "$BaseUrl/internal/worker/jobs/$id/radio" -Headers @{'X-AirTwin-Worker-Key'=$settings.WORKER_SECRET;'X-AirTwin-Lease'='invalid'} -TimeoutSec 15
        Check ($stale.code -eq 409) 'radio dependency download requires a valid running lease'
        $hidden=Api "$root/jobs/$id/result" 'GET' $null $OtherToken
        Check ($hidden.code -eq 404) 'fleet result remains owner scoped'
        $scenario=$request | ConvertTo-Json -Depth 20 | ConvertFrom-Json -AsHashtable
        $scenario.requestKey=[Guid]::NewGuid().ToString('N')
        $scenario.options.sectorActivityFactors=@(1)
        $activityJob=Api "$root/jobs" 'POST' $scenario $OwnerToken
        Check ($activityJob.code -eq 200) 'fixed activity scenario accepted through existing fleet API'
        $activityId=$activityJob.data.id;$fleetIds.Add($activityId)
        $activityResult=Wait-JobResult $root $activityId $OwnerToken
        Check ($activityResult.state -eq 'SUCCEEDED' -and $activityResult.result.radioScenario.model -eq 'fixed-sector-activity-v1') 'fixed activity scenario drives actual fleet computation'
        $scenario.requestKey=[Guid]::NewGuid().ToString('N');$scenario.options.sectorActivityFactors=@(0)
        $disabledJob=Api "$root/jobs" 'POST' $scenario $OwnerToken
        $disabledId=$disabledJob.data.id;$fleetIds.Add($disabledId)
        $disabledResult=Wait-JobResult $root $disabledId $OwnerToken
        Check ($disabledResult.state -eq 'FAILED' -and -not $disabledResult.result.paths) 'all sectors disabled fails without source-SINR fallback'
        $scenario.options.Remove('sectorActivityFactors')
        $scenario.options.sectorActivitySchedule=@(@{startSeconds=0;factors=@(1)},@{startSeconds=8;factors=@(0.5)})
        $scenario.requestKey=[Guid]::NewGuid().ToString('N')
        $scheduledJob=Api "$root/jobs" 'POST' $scenario $OwnerToken
        Check ($scheduledJob.code -eq 200) 'scheduled activity scenario accepted'
        $scheduledId=$scheduledJob.data.id;$fleetIds.Add($scheduledId)
        $scheduledResult=Wait-JobResult $root $scheduledId $OwnerToken
        Check ($scheduledResult.state -eq 'SUCCEEDED' -and $scheduledResult.result.engine -eq 'bounded-3d-time-cbs-scheduled-radio-v1') 'scheduled scenario uses the time-aware fleet engine'
        Check ($scheduledResult.result.radioScenario.sectorActivitySchedule.Count -eq 2 -and $scheduledResult.result.geometryAndRadioAuditPassed) 'schedule and timed audit persist in result'
        $scenario.options.sectorActivitySchedule=@(@{startSeconds=0;factors=@(1)},@{startSeconds=20;factors=@(0)})
        $scenario.requestKey=[Guid]::NewGuid().ToString('N')
        $outageJob=Api "$root/jobs" 'POST' $scenario $OwnerToken
        $outageId=$outageJob.data.id;$fleetIds.Add($outageId)
        $outageResult=Wait-JobResult $root $outageId $OwnerToken
        Check ($outageResult.state -eq 'FAILED' -and -not $outageResult.result.paths) 'future all-sector outage cannot be hidden by early arrival'
        $assignmentRequest=$request | ConvertTo-Json -Depth 20 | ConvertFrom-Json -AsHashtable
        $assignmentRequest.requestKey=[Guid]::NewGuid().ToString('N')
        $assignmentRequest.options.unassignedWaypoints=@(@{id='AUTO_E';position=@(20,50,20);dwellSeconds=1},@{id='AUTO_N';position=@(50,20,20);dwellSeconds=1})
        $assignedJob=Api "$root/jobs" 'POST' $assignmentRequest $OwnerToken
        Check ($assignedJob.code -eq 200) 'unassigned inspection points accepted by fleet API'
        $assignedId=$assignedJob.data.id;$fleetIds.Add($assignedId)
        $assignedResult=Wait-JobResult $root $assignedId $OwnerToken
        Check ($assignedResult.state -eq 'SUCCEEDED' -and $assignedResult.result.assignment.model -eq 'deterministic-balanced-insertion-v1') 'assignment runs before collision-aware planning'
        $visitIds=@($assignedResult.result.paths | ForEach-Object { $_.waypointVisits | ForEach-Object { $_.id } } | Sort-Object)
        Check ($visitIds.Count -eq 2 -and ($visitIds -join ',') -eq 'AUTO_E,AUTO_N') 'every automatically assigned point is visited exactly once'
        $windowRequest=$request | ConvertTo-Json -Depth 20 | ConvertFrom-Json -AsHashtable
        $windowRequest.requestKey=[Guid]::NewGuid().ToString('N')
        $windowRequest.options.tasks=@(@{uavId='window';start=@(10,50,20);goal=@(90,50,20);earliestDepartureSeconds=10;latestArrivalSeconds=18})
        $windowJob=Api "$root/jobs" 'POST' $windowRequest $OwnerToken
        Check ($windowJob.code -eq 200) 'time-window task accepted through fleet API'
        $windowId=$windowJob.data.id;$fleetIds.Add($windowId)
        $windowResult=Wait-JobResult $root $windowId $OwnerToken
        $windowPath=$windowResult.result.paths[0]
        Check ($windowResult.state -eq 'SUCCEEDED' -and $windowPath.arrivalSeconds -eq 18 -and $windowPath.timeWindow.earliestDepartureSeconds -eq 10) 'release and deadline enforced in persisted computation'
        $windowInput=Api "$root/jobs/$windowId/input" 'GET' $null $OwnerToken
        Check ($windowInput.data.options.tasks[0].latestArrivalSeconds -eq 18) 'original time window remains reproducible'
        $windowRequest.requestKey=[Guid]::NewGuid().ToString('N')
        $windowRequest.options.tasks[0].latestArrivalSeconds=17
        $lateJob=Api "$root/jobs" 'POST' $windowRequest $OwnerToken
        $lateId=$lateJob.data.id;$fleetIds.Add($lateId)
        $lateResult=Wait-JobResult $root $lateId $OwnerToken
        Check ($lateResult.state -eq 'FAILED' -and -not $lateResult.result.paths) 'infeasible deadline returns failure, not a late path'
        if($RestartApi) {
            & docker compose restart api
            if($LASTEXITCODE -ne 0) { throw 'Cannot restart API for fleet persistence check' }
            for($n=0;$n -lt 60;$n++) {
                try { if((Api '/health/live').status -eq 'up') { break } } catch { }
                Start-Sleep -Milliseconds 500
            }
            $restored=Api "$root/jobs/$id/result" 'GET' $null $OwnerToken
            Check ($restored.data.state -eq 'SUCCEEDED' -and
                ($restored.data.result|ConvertTo-Json -Depth 15 -Compress) -eq ($done.result|ConvertTo-Json -Depth 15 -Compress)) 'fleet results persist unchanged across API restart'
            $blocked=Api "$root/jobs/$radioId" 'DELETE' $null $OwnerToken
            Check ($blocked.code -eq 409) 'radio dependency protection survives migration re-run'
        }
        $validation=Api "$root/jobs" 'POST' @{sceneId=$sceneId;sceneVersion=1;kind='VALIDATE_SCENE';options=@{}} $OwnerToken
        $validationId=$validation.data.id;$sourceIds.Add($validationId)
        $null=Wait-JobResult $root $validationId $OwnerToken
        $request.Remove('requestKey');$request.options.radioJobId=$validationId
        $wrong=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($wrong.code -eq 409) 'non-radio task cannot masquerade as radio dependency'
        $request.options.radioJobId=$radioId
        $other=Api '/airtwin/projects' 'POST' @{name='Temporary source isolation test'} $OwnerToken
        $secondProject=$other.data.id
        $otherScene=Api "/airtwin/projects/$secondProject/scenes" 'POST' $doc $OwnerToken
        $secondScene=$otherScene.data.id
        $request.sceneId=$secondScene
        $cross=Api "/airtwin/projects/$secondProject/jobs" 'POST' $request $OwnerToken
        Check ($cross.code -eq 404) 'even same owner cannot mix radio results across projects'
        $request.sceneId=$sceneId
        $doc.description='Revision 2 must not reuse revision 1 radio maps'
        $updated=Api "$root/scenes/$sceneId" 'PUT' @{expectedVersion=1;document=$doc} $OwnerToken
        Check ($updated.code -eq 200) 'fleet source scene can advance without rewriting historical input'
        $version=2;$request.sceneVersion=2
        $mismatch=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($mismatch.code -eq 409) 'different scene revision cannot reuse stale radio map'
        $request.sceneVersion=1
        $request.options.tasks=@(@{uavId='inspection';start=@(10,50,20);goal=@(10,50,20);waypoints=@(
            @{id='P1';position=@(70,30,20);dwellSeconds=2},@{id='P2';position=@(70,70,40);dwellSeconds=1})})
        $inspection=Api "$root/jobs" 'POST' $request $OwnerToken
        $inspectionId=$inspection.data.id;$fleetIds.Add($inspectionId)
        $visits=Wait-JobResult $root $inspectionId $OwnerToken
        Check ($visits.state -eq 'SUCCEEDED' -and $visits.result.paths[0].waypointVisits.Count -eq 2) 'ordered inspection mission plans both waypoints and returns to origin'
        $path=$visits.result.paths[0]
        Check ($path.waypointVisits[0].id -eq 'P1' -and $path.waypointVisits[1].id -eq 'P2' -and
            $path.waypointVisits[0].departureSeconds-$path.waypointVisits[0].arrivalSeconds -eq 2) 'waypoint order and dwell timing preserved in persisted result'
        $request.options.minSinrDb=100
        $failed=Api "$root/jobs" 'POST' $request $OwnerToken
        $failedId=$failed.data.id;$fleetIds.Add($failedId)
        $doneFailed=Wait-JobResult $root $failedId $OwnerToken
        Check ($doneFailed.state -eq 'FAILED' -and $null -eq $doneFailed.result) 'unreachable SINR requirement fails without fabricated routes'
    } finally {
      try {
        foreach($id in $fleetIds) {
            $null=Api "$root/jobs/$id/cancel" 'POST' $null $OwnerToken
            $null=Wait-JobResult $root $id $OwnerToken
            $null=Api "$root/jobs/$id" 'DELETE' $null $OwnerToken
        }
        foreach($id in $sourceIds) {
            $null=Api "$root/jobs/$id/cancel" 'POST' $null $OwnerToken
            $null=Wait-JobResult $root $id $OwnerToken
            $deleted=Api "$root/jobs/$id" 'DELETE' $null $OwnerToken
            Check ($deleted.code -eq 200) 'source result deletable after dependent fleet tasks are removed'
        }
        if($sceneId) { $null=Api "$root/scenes/$sceneId`?expectedVersion=$version" 'DELETE' $null $OwnerToken }
        if($secondScene) { $null=Api "/airtwin/projects/$secondProject/scenes/$secondScene`?expectedVersion=1" 'DELETE' $null $OwnerToken }
        if($secondProject) { $null=Api "/airtwin/projects/$secondProject" 'DELETE' $null $OwnerToken }
      } finally {
        if($switched) {
            & docker compose -f compose.yml -f compose.radio.yml up -d --no-build api worker
            if($LASTEXITCODE -ne 0) { throw 'Restore radio deployment failed' }
            Wait-FleetTestService $OwnerToken
        }
      }
    }
}
