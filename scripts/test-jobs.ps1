function Wait-JobResult([string]$Root,[string]$Id,[string]$Token) {
    for($i=0;$i -lt 90;$i++) {
        $r=Api "$Root/jobs/$Id/result" 'GET' $null $Token
        if($r.code -ne 200) { throw 'Cannot read compute task' }
        if($r.data.state -in @('SUCCEEDED','FAILED','CANCELLED')) { return $r.data }
        Start-Sleep -Milliseconds 500
    }
    throw 'Compute task did not finish within 45 seconds'
}
function Test-JobWorkflow([string]$ProjectId,[string]$OwnerToken,[string]$OtherToken) {
    $root="/airtwin/projects/$ProjectId"
    $ids=[System.Collections.Generic.List[string]]::new()
    $sceneId=$null;$assetId=$null
    try {
        $doc=Get-Content "$PSScriptRoot/../doc/scene-example.json" -Raw | ConvertFrom-Json -AsHashtable
        $doc.bounds.widthM=100;$doc.bounds.lengthM=100;$doc.baseStations=@()
        $geo='{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"height_m":60},"geometry":{"type":"Polygon","coordinates":[[[40,0],[60,0],[60,80],[40,80],[40,0]]]}}]}'
        $upload=Upload-Bytes "$root/assets" $OwnerToken 'BUILDINGS_GEOJSON' 'obstacle.geojson' ([Text.Encoding]::UTF8.GetBytes($geo))
        $assetId=$upload.data.id;$doc.buildingAssetId=$assetId
        $scene=Api "$root/scenes" 'POST' $doc $OwnerToken
        Check ($scene.code -eq 200) 'compute test scene created'
        $sceneId=$scene.data.id
        $capabilities=Api '/airtwin/capabilities' 'GET' $null $OwnerToken
        if(-not $capabilities.data.radioMapEnabled) {
            $disabled=Api "$root/jobs" 'POST' @{sceneId=$sceneId;sceneVersion=1;kind='RADIO_MAP';options=@{heightsM=@(1.5)}} $OwnerToken
            Check ($disabled.code -eq 503) 'disabled radio capability rejects submission instead of hanging in queue'
        }
        $request=@{sceneId=$sceneId;sceneVersion=1;kind='IMPORT_BUILDINGS';options=@{inputCoordinates='LOCAL_ENU'};requestKey=[Guid]::NewGuid().ToString('N')}
        $unauthorized=Api '/internal/worker/claim' 'POST' @{} $OwnerToken
        Check ($unauthorized.code -eq 401) 'user token cannot impersonate worker'
        $foreign=Api "$root/jobs" 'POST' $request $OtherToken
        Check ($foreign.code -eq 404) 'other user cannot submit task'
        $submitted=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($submitted.code -eq 200) 'building import task queued'
        $id=$submitted.data.id;$ids.Add($id)
        $replay=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($replay.code -eq 200 -and $replay.data.id -eq $id) 'duplicate submit returns original task'
        $request.options.heightField='different'
        $conflict=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($conflict.code -eq 409) 'idempotency key cannot be reused for different input'
        $request.options.Remove('heightField');$request.Remove('requestKey')
        $done=Wait-JobResult $root $id $OwnerToken
        Check ($done.state -eq 'SUCCEEDED' -and $done.result.buildingCount -eq 1) 'Python imports building geometry'
        $headers=@{Authorization="Bearer $OwnerToken"}
        $jsonDownload=Invoke-WebRequest -Uri "$BaseUrl$root/jobs/$id/export?format=json" -Headers $headers -TimeoutSec 15
        $jsonData=$jsonDownload.Content | ConvertFrom-Json
        Check (($jsonDownload.Headers['Content-Disposition'] -join '') -match '\.json$' -and $jsonData.id -eq $id -and $jsonData.result.buildingCount -eq 1) 'authorized JSON is a complete attachment'
        $xlsxDownload=Invoke-WebRequest -Uri "$BaseUrl$root/jobs/$id/export?sheets=summary" -Headers $headers -TimeoutSec 15
        Check (($xlsxDownload.Headers['Content-Disposition'] -join '') -match '\.xlsx$' -and $xlsxDownload.RawContentLength -gt 100) 'legacy XLSX export URL returns authorized attachment'
        Check ((Api "$root/jobs/$id/export?format=csv" 'GET' $null $OwnerToken).code -eq 400) 'missing trajectory rejects CSV instead of downloading an empty file'
        Check ($done.result.sceneVersion -eq 1 -and $done.result.sceneSha256 -eq $scene.data.content_sha256) 'task pins exact scene snapshot'
        $summary=Api "$root/jobs/summary" 'GET' $null $OwnerToken
        Check ($summary.code -eq 200 -and $summary.data.total -eq 1 -and $summary.data.active -eq 0 -and $summary.data.counts.SUCCEEDED -eq 1 -and $summary.data.counts.FAILED -eq 0) 'project task summary includes explicit zero state counts'
        $summaryForeign=Api "$root/jobs/summary" 'GET' $null $OtherToken
        Check ($summaryForeign.code -eq 404) 'task summary is project-owner isolated'
        $filtered=Api "$root/jobs?kind=IMPORT_BUILDINGS&state=SUCCEEDED" 'GET' $null $OwnerToken
        Check ($filtered.code -eq 200 -and $filtered.data.total -eq 1 -and $filtered.data.rows[0].id -eq $id) 'task kind and state filters intersect correctly'
        $empty=Api "$root/jobs?kind=FLEET_PLAN&state=FAILED" 'GET' $null $OwnerToken
        Check ($empty.code -eq 200 -and $empty.data.total -eq 0 -and $empty.data.rows.Count -eq 0) 'filtered task list returns explicit empty result'
        foreach($query in @('kind=unknown','state=UNKNOWN','kind=','state=','page=0','size=101')) {
            $invalid=Api "$root/jobs`?$query" 'GET' $null $OwnerToken
            Check ($invalid.code -eq 400) "invalid task filter/pagination rejected: $query"
        }
        $foreign=Api "$root/jobs/$id/result" 'GET' $null $OtherToken
        Check ($foreign.code -eq 404) 'task results isolated'
        $foreign=Api "$root/jobs/$id/cancel" 'POST' $null $OtherToken
        Check ($foreign.code -eq 404) 'task cancellation isolated'
        $foreign=Api "$root/jobs/$id" 'DELETE' $null $OtherToken
        Check ($foreign.code -eq 404) 'task deletion isolated'
        $blocked=Api "$root/scenes/$sceneId`?expectedVersion=1" 'DELETE' $null $OwnerToken
        Check ($blocked.code -eq 409) 'task protects source revision from deletion'
        $request.kind='PLAN_ROUTE'
        $request.options=@{inputCoordinates='LOCAL_ENU';start=@(10,50,30);goal=@(90,50,30);gridResolutionM=5;safetyMarginM=2}
        $submitted=Api "$root/jobs" 'POST' $request $OwnerToken
        $id=$submitted.data.id;$ids.Add($id)
        $done=Wait-JobResult $root $id $OwnerToken
        Check ($done.state -eq 'SUCCEEDED' -and $done.result.lengthM -gt 80 -and $done.result.collisionAuditPassed) 'Python computes obstacle-avoiding route'
        Check ($done.result.engine -eq 'single-uav-constant-altitude-a-star-v1') 'route engine accurately identified'
        $request.options.goal=@(90,50,40)
        $submitted=Api "$root/jobs" 'POST' $request $OwnerToken
        $id=$submitted.data.id;$ids.Add($id)
        $done=Wait-JobResult $root $id $OwnerToken
        Check ($done.state -eq 'FAILED' -and $done.error_message -match 'equal start/goal altitude') 'unsupported flight profile fails explicitly'
        $request.kind='VALIDATE_SCENE';$request.options=@{inputCoordinates='LOCAL_ENU'}
        $submitted=Api "$root/jobs" 'POST' $request $OwnerToken
        $id=$submitted.data.id;$ids.Add($id)
        $cancel=Api "$root/jobs/$id/cancel" 'POST' $null $OwnerToken
        $done=Wait-JobResult $root $id $OwnerToken
        Check ($done.state -in @('CANCELLED','SUCCEEDED')) 'cancel/completion race ends in a valid terminal state'
        $list=Api "$root/jobs" 'GET' $null $OwnerToken
        Check ($list.code -eq 200 -and $list.data.total -eq $ids.Count) 'task list persisted'
        if($RecoveryTest) { Test-WorkerRecovery $root $sceneId $OwnerToken }
    } finally {
        foreach($id in $ids) {
            $null=Api "$root/jobs/$id/cancel" 'POST' $null $OwnerToken
            $null=Wait-JobResult $root $id $OwnerToken
            $null=Api "$root/jobs/$id" 'DELETE' $null $OwnerToken
        }
        if($sceneId) { $null=Api "$root/scenes/$sceneId`?expectedVersion=1" 'DELETE' $null $OwnerToken }
        if($assetId) { $null=Api "$root/assets/$assetId" 'DELETE' $null $OwnerToken }
    }
}
