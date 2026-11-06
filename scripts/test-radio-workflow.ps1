function Test-RadioWorkflow([string]$ProjectId,[string]$OwnerToken,[string]$OtherToken) {
    $root="/airtwin/projects/$ProjectId"
    $ids=[System.Collections.Generic.List[string]]::new()
    $sceneId=$null;$version=1
    try {
        $caps=Api '/airtwin/capabilities' 'GET' $null $OwnerToken
        Check ($caps.data.radioMap -eq $true -and $caps.data.radioWorkerOnline) 'radio deployment advertises capable online worker'
        $doc=Get-Content "$PSScriptRoot/../doc/scene-example.json" -Raw | ConvertFrom-Json -AsHashtable
        $doc.bounds.widthM=100;$doc.bounds.lengthM=100
        $doc.baseStations=@(@{id='BS1';name='Radio regression';xM=50;yM=50;heightM=25;sectors=@(
            @{id='S1';pattern='SECTOR';azimuthDeg=0;mechanicalTiltDeg=0;electricalTiltDeg=0;txPowerDbm=30;antennaGainDbi=17;frequencyMhz=3500;bandwidthMhz=100;txPorts=8})})
        $scene=Api "$root/scenes" 'POST' $doc $OwnerToken
        Check ($scene.code -eq 200) 'radio test scene created'
        $sceneId=$scene.data.id
        $request=@{sceneId=$sceneId;sceneVersion=1;kind='RADIO_MAP';options=@{heightsM=@(1.5,10);gridResolutionM=20;samplesPerTx=10000;maxDepth=0;includeSectorPower=$true}}
        $submitted=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($submitted.code -eq 200) 'radio task accepted by asynchronous queue'
        $id=$submitted.data.id;$ids.Add($id)
        $baseline=Wait-JobResult $root $id $OwnerToken
        Check ($baseline.state -eq 'SUCCEEDED' -and $baseline.result.engine -eq 'sionna-rt-2.0.1-cpu') 'native Sionna completes through Java queue and isolated worker'
        Check ($baseline.result.layers.Count -eq 2 -and $baseline.result.sceneSha256 -eq $scene.data.content_sha256) 'radio result contains multiple heights and exact snapshot provenance'
        $powerLayer=$baseline.result.layers[0]
        Check ($powerLayer.sectorPowerW.Count -eq 1 -and $powerLayer.sectorPowerW[0].Count -eq $powerLayer.cellCenters.Count) 'sector-major power matrix survives queue and persistence'
        $powerMatches=$true;$powerSamples=0
        for($i=0;$i -lt $powerLayer.rssDbm.Count;$i++) {
            if($null -ne $powerLayer.rssDbm[$i]) {
                $powerSamples++
                $dbm=10*[Math]::Log10($powerLayer.sectorPowerW[0][$i])+30
                if([Math]::Abs($dbm-$powerLayer.rssDbm[$i]) -gt 0.00001) { $powerMatches=$false }
            }
        }
        Check ($powerMatches -and $powerSamples -gt 10) 'stored sector watts reproduce received dBm numerically'
        if($RestartApi) {
            & docker compose restart api
            if($LASTEXITCODE -ne 0) { throw 'Cannot restart API for radio persistence test' }
            for($n=0;$n -lt 60;$n++) {
                try { $live=Api '/health/live'; if($live.status -eq 'up') { break } } catch { }
                Start-Sleep -Milliseconds 500
            }
            $persisted=Api "$root/jobs/$id/result" 'GET' $null $OwnerToken
            Check ($persisted.code -eq 200 -and $persisted.data.state -eq 'SUCCEEDED' -and
                ($persisted.data.result|ConvertTo-Json -Depth 15 -Compress) -eq ($baseline.result|ConvertTo-Json -Depth 15 -Compress)) 'radio result survives API restart without recalculation'
        }
        $foreign=Api "$root/jobs/$id/result" 'GET' $null $OtherToken
        Check ($foreign.code -eq 404) 'radio results retain project ownership isolation'
        $doc.baseStations[0].sectors[0].electricalTiltDeg=12
        $updated=Api "$root/scenes/$sceneId" 'PUT' @{expectedVersion=1;document=$doc} $OwnerToken
        Check ($updated.code -eq 200) 'new electrical tilt saved as a new revision'
        $version=2;$request.sceneVersion=2
        $submitted=Api "$root/jobs" 'POST' $request $OwnerToken
        Check ($submitted.code -eq 200) 'modified-tilt radio task accepted'
        $id=$submitted.data.id;$ids.Add($id)
        $changed=Wait-JobResult $root $id $OwnerToken
        Check ($changed.state -eq 'SUCCEEDED' -and $changed.result.sceneVersion -eq 2) 'modified-tilt radio result belongs to version 2'
        $delta=0.0;$matched=0
        $a=$baseline.result.layers[0];$b=$changed.result.layers[0]
        Check (($a.cellCenters|ConvertTo-Json -Compress -Depth 5) -eq ($b.cellCenters|ConvertTo-Json -Compress -Depth 5)) 'tilt regression compares identical grid coordinates'
        for($i=0;$i -lt $a.rssDbm.Count;$i++) {
            if($null -ne $a.rssDbm[$i] -and $null -ne $b.rssDbm[$i]) {
                $matched++;$delta=[Math]::Max($delta,[Math]::Abs($a.rssDbm[$i]-$b.rssDbm[$i]))
            }
        }
        Check ($matched -gt 10 -and $delta -gt 1) 'electrical tilt changes numeric RSS at the same cells (not merely colors)'
        $old=Api "$root/scenes/$sceneId`?version=1" 'GET' $null $OwnerToken
        Check ($old.data.document.baseStations[0].sectors[0].electricalTiltDeg -eq 0) 'old radio scene revision remains unchanged'
        if($RecoveryTest) {
            $status=Worker-Api '/status' 'GET'
            if($status.data.activeTasks -ne 0) { throw 'Radio routing test requires idle dedicated test deployment' }
            try {
                & docker compose stop worker
                if($LASTEXITCODE -ne 0) { throw 'Cannot stop worker for radio routing test' }
                $submitted=Api "$root/jobs" 'POST' $request $OwnerToken
                Check ($submitted.code -eq 200) 'radio task queued during short worker interruption'
                $id=$submitted.data.id;$ids.Add($id)
                $claim=Worker-Api '/claim'
                Check ($claim.code -eq 200 -and -not $claim.data.id) 'non-radio worker cannot claim a radio task'
                $queued=Api "$root/jobs/$id" 'GET' $null $OwnerToken
                Check ($queued.data.state -eq 'QUEUED' -and $queued.data.attempts -eq 0) 'capability mismatch does not consume a task retry'
                $null=Api "$root/jobs/$id/cancel" 'POST' $null $OwnerToken
            } finally {
                & docker compose start worker
                if($LASTEXITCODE -ne 0) { throw 'Restore radio worker failed' }
            }
        }
    } finally {
        foreach($id in $ids) {
            $null=Api "$root/jobs/$id/cancel" 'POST' $null $OwnerToken
            $null=Wait-JobResult $root $id $OwnerToken
            $null=Api "$root/jobs/$id" 'DELETE' $null $OwnerToken
        }
        if($sceneId) { $null=Api "$root/scenes/$sceneId`?expectedVersion=$version" 'DELETE' $null $OwnerToken }
    }
}
