# Dot-sourced by smoke-auth.ps1. Uses its authenticated API helpers; never prints credentials.
function Test-SceneWorkflow([string]$ProjectId, [string]$OwnerToken, [string]$OtherToken, [switch]$RestartApi) {
    $root = "/airtwin/projects/$ProjectId/scenes"
    $sceneId = $null
    $document = @{
        name='Scene smoke test'; description='Temporary configuration'
        bounds=@{originLongitude=113.35;originLatitude=23.15;widthM=1500;lengthM=2600;maxAltitudeM=200}
        baseStations=@(@{
            id='BS1';name='Station 1';xM=100;yM=200;heightM=30
            sectors=@(@{id='S1';pattern='SECTOR';azimuthDeg=120;mechanicalTiltDeg=0;electricalTiltDeg=0;txPowerDbm=43;antennaGainDbi=17;frequencyMhz=3500;bandwidthMhz=100;txPorts=8})
        })
    }
    function Copy-Document { return ($document | ConvertTo-Json -Depth 15 | ConvertFrom-Json -AsHashtable) }
    try {
        $anonymous = Api $root
        Check ($anonymous.code -eq 401) 'anonymous scene access rejected'
        $foreignCreate = Api $root 'POST' $document $OtherToken
        Check ($foreignCreate.code -eq 404) 'other user cannot create scene in project'
        $created = Api $root 'POST' $document $OwnerToken
        Check ($created.code -eq 200 -and $created.data.version -eq 1) 'scene version 1 created'
        $sceneId = $created.data.id
        $path = "$root/$sceneId"
        $hash1 = $created.data.content_sha256
        Check ($hash1 -match '^[0-9a-f]{64}$') 'snapshot SHA256 recorded'
        Check ($created.data.document.baseStations[0].sectors[0].electricalTiltDeg -eq 0) 'zero tilt retained'
        $list = Api $root 'GET' $null $OwnerToken
        Check ($list.data.total -eq 1 -and $list.data.rows[0].id -eq $sceneId) 'owner scene list'
        $blockedProjectDelete = Api "/airtwin/projects/$ProjectId" 'DELETE' $null $OwnerToken
        Check ($blockedProjectDelete.code -eq 409) 'project with scenes cannot be deleted'
        foreach ($suffix in @('', "/$sceneId", "/$sceneId/revisions", "/$sceneId`?version=1")) {
            $foreign = Api "$root$suffix" 'GET' $null $OtherToken
            Check ($foreign.code -eq 404) "other user denied scene read $suffix"
        }
        $foreignUpdate = Api $path 'PUT' @{expectedVersion=1;document=$document} $OtherToken
        Check ($foreignUpdate.code -eq 404) 'other user cannot update scene'
        $foreignDelete = Api "$path`?expectedVersion=1" 'DELETE' $null $OtherToken
        Check ($foreignDelete.code -eq 404) 'other user cannot delete scene'
        $wrongProject = Api "/airtwin/projects/00000000-0000-0000-0000-000000000000/scenes/$sceneId" 'GET' $null $OwnerToken
        Check ($wrongProject.code -eq 404) 'scene cannot be accessed under wrong project'

        $invalid = Copy-Document
        $invalid.baseStations[0].sectors[0].azimuthDeg = 360
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -ne 200) 'azimuth upper bound validated'
        $invalid = Copy-Document
        $invalid.baseStations[0].sectors[0].Remove('electricalTiltDeg')
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -ne 200) 'missing tilt rejected rather than silently zeroed'
        $invalid = Copy-Document
        $invalid.baseStations[0].xM = 1600
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -eq 400) 'station outside scene rejected'
        $invalid = Copy-Document
        $invalid.baseStations[0].yM = 2600.01
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -eq 400) 'station northing outside scene rejected'
        $invalid = Copy-Document
        $invalid.baseStations += $invalid.baseStations[0]
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -eq 400) 'duplicate station identifiers rejected'
        $invalid = Copy-Document
        $invalid.baseStations[0].sectors[0].pattern = 'OMNI'
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -eq 400) 'omni and directional settings cannot be mixed'
        $invalid = Copy-Document
        $invalid.baseStations[0].sectors += $invalid.baseStations[0].sectors[0]
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -eq 400) 'duplicate sector identifiers rejected'
        $invalid = Copy-Document
        $invalid.baseStations[0].sectors[0].mechanicalTiltDeg = 60
        $invalid.baseStations[0].sectors[0].electricalTiltDeg = 60
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -eq 400) 'combined tilt range validated'
        $invalid = Copy-Document
        $invalid.baseStations[0].sectors[0].frequencyMhz = 50
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -eq 400) 'bandwidth and carrier relationship validated'
        $invalid = Copy-Document
        $invalid.bounds.widthM = 0
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -ne 200) 'zero-sized scene rejected'
        $invalid = Copy-Document
        $invalid.baseStations[0].sectors = @()
        $result = Api $path 'PUT' @{expectedVersion=1;document=$invalid} $OwnerToken
        Check ($result.code -ne 200) 'station must contain a sector'
        $history = Api "$path/revisions" 'GET' $null $OwnerToken
        Check ($history.data.total -eq 1) 'invalid updates do not create revisions'

        $document.baseStations[0].sectors[0].electricalTiltDeg = 12
        $document.baseStations[0].sectors[0].mechanicalTiltDeg = 3
        $document.baseStations[0].sectors[0].azimuthDeg = 240
        $document.baseStations[0].xM = 0
        $document.baseStations[0].yM = 350.125
        $document.baseStations[0].heightM = 45.5
        $saved = Api $path 'PUT' @{expectedVersion=1;document=$document} $OwnerToken
        Check ($saved.code -eq 200 -and $saved.data.version -eq 2) 'tilt change creates version 2'
        Check ($saved.data.document.baseStations[0].sectors[0].electricalTiltDeg -eq 12 -and $saved.data.content_sha256 -ne $hash1) 'tilt value and snapshot hash change'
        Check ($saved.data.document.baseStations[0].sectors[0].mechanicalTiltDeg -eq 3 -and $saved.data.document.baseStations[0].sectors[0].azimuthDeg -eq 240) 'mechanical tilt and azimuth retained independently'
        Check ($saved.data.document.baseStations[0].heightM -eq 45.5) 'edited station height retained'
        Check ($saved.data.document.baseStations[0].xM -eq 0 -and $saved.data.document.baseStations[0].yM -eq 350.125) 'edited station X and Y retained'
        $old = Api "$path`?version=1" 'GET' $null $OwnerToken
        Check ($old.data.document.baseStations[0].sectors[0].electricalTiltDeg -eq 0 -and $old.data.document.baseStations[0].heightM -eq 30 -and $old.data.content_sha256 -eq $hash1) 'historical snapshot unchanged'
        Check ($old.data.document.baseStations[0].xM -eq 100 -and $old.data.document.baseStations[0].yM -eq 200) 'historical station coordinates unchanged'
        $stale = Api $path 'PUT' @{expectedVersion=1;document=$document} $OwnerToken
        Check ($stale.code -eq 409) 'stale save rejected'
        $staleDelete = Api "$path`?expectedVersion=1" 'DELETE' $null $OwnerToken
        Check ($staleDelete.code -eq 409) 'stale delete rejected'

        # Two concurrent requests based on the same revision: exactly one must win.
        $client = [System.Net.Http.HttpClient]::new()
        $client.Timeout = [TimeSpan]::FromSeconds(20)
        $client.DefaultRequestHeaders.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $OwnerToken)
        $contents = @()
        try {
            $tasks = foreach ($tilt in @(14, 16)) {
                $candidate = Copy-Document
                $candidate.baseStations[0].sectors[0].electricalTiltDeg = $tilt
                $body = @{expectedVersion=2;document=$candidate} | ConvertTo-Json -Depth 15 -Compress
                $content = [System.Net.Http.StringContent]::new($body, [Text.Encoding]::UTF8, 'application/json')
                $contents += $content
                $client.PutAsync("$BaseUrl$path", $content)
            }
            $codes = foreach ($task in $tasks) {
                $response = $task.GetAwaiter().GetResult()
                try { ($response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json).code }
                finally { $response.Dispose() }
            }
            Check (@($codes | Where-Object { $_ -eq 200 }).Count -eq 1 -and @($codes | Where-Object { $_ -eq 409 }).Count -eq 1) 'concurrent saves produce one success and one conflict'
        } finally { foreach ($content in $contents) { $content.Dispose() }; $client.Dispose() }
        $latest = Api $path 'GET' $null $OwnerToken
        Check ($latest.data.version -eq 3) 'concurrency produces only one new revision'
        $page = Api "$path/revisions?page=2&size=1" 'GET' $null $OwnerToken
        Check ($page.data.total -eq 3 -and $page.data.rows.Count -eq 1 -and $page.data.rows[0].version -eq 2) 'history pagination'
        $missing = Api "$path`?version=999" 'GET' $null $OwnerToken
        Check ($missing.code -eq 404) 'missing historical version returns not found'

        if ($RestartApi) {
            & docker compose restart api
            if ($LASTEXITCODE -ne 0) { throw 'API restart failed' }
            $ready = $false
            for ($attempt=0; $attempt -lt 30; $attempt++) {
                try {
                    $after = Api $path 'GET' $null $OwnerToken
                    if ($after.code -eq 200) { $ready=$true; break }
                } catch { }
                Start-Sleep -Seconds 1
            }
            Check ($ready -and $after.data.version -eq 3 -and $after.data.content_sha256 -eq $latest.data.content_sha256) 'scene and login survive API restart'
            $old = Api "$path`?version=1" 'GET' $null $OwnerToken
            Check ($old.data.content_sha256 -eq $hash1) 'historical data survives migration re-run'
        }
        $deleted = Api "$path`?expectedVersion=3" 'DELETE' $null $OwnerToken
        Check ($deleted.code -eq 200) 'owner can delete current scene and history'
        $gone = Api "$path`?version=1" 'GET' $null $OwnerToken
        Check ($gone.code -eq 404) 'deleted scene history inaccessible'
        $sceneId = $null
    } finally {
        if ($sceneId) {
            $current = Api "$root/$sceneId" 'GET' $null $OwnerToken
            if ($current.code -eq 200) { $null = Api "$root/$sceneId`?expectedVersion=$($current.data.current_version)" 'DELETE' $null $OwnerToken }
        }
    }
}
