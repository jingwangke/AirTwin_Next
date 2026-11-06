function Upload-Bytes([string]$Path,[string]$Token,[string]$Kind,[string]$Filename,[byte[]]$Bytes) {
    $client=[System.Net.Http.HttpClient]::new()
    $form=[System.Net.Http.MultipartFormDataContent]::new()
    try {
        $client.DefaultRequestHeaders.Authorization=[System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer',$Token)
        $form.Add([System.Net.Http.StringContent]::new($Kind),'kind')
        $form.Add([System.Net.Http.ByteArrayContent]::new($Bytes),'file',$Filename)
        $response=$client.PostAsync("$BaseUrl$Path",$form).GetAwaiter().GetResult()
        try { return ($response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json) }
        finally { $response.Dispose() }
    } finally { $form.Dispose(); $client.Dispose() }
}
function Get-Bytes([string]$Path,[string]$Token) {
    $client=[System.Net.Http.HttpClient]::new()
    try {
        $client.DefaultRequestHeaders.Authorization=[System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer',$Token)
        return ,$client.GetByteArrayAsync("$BaseUrl$Path").GetAwaiter().GetResult()
    } finally { $client.Dispose() }
}
function Test-ImportWorkflow([string]$ProjectId,[string]$OwnerToken,[string]$OtherToken) {
    $root="/airtwin/projects/$ProjectId"
    $assetIds=[System.Collections.Generic.List[string]]::new()
    $sceneId=$null
    try {
        $template=Get-Bytes '/airtwin/templates/base-stations.xlsx' $OwnerToken
        $upload=Upload-Bytes "$root/assets" $OwnerToken 'BASE_STATIONS_XLSX' 'template.xlsx' $template
        Check ($upload.code -eq 200 -and $upload.data.byte_size -eq $template.Length) 'XLSX asset uploaded'
        $excelId=$upload.data.id; $assetIds.Add($excelId)
        $usage=Api "$root/assets/usage" 'GET' $null $OwnerToken
        Check ($usage.code -eq 200 -and $usage.data.fileCount -eq 1 -and $usage.data.byteSize -eq $template.Length) 'asset usage reports actual persisted bytes and count'
        Check ($usage.data.remainingFiles -eq $usage.data.maxFiles-1 -and $usage.data.remainingBytes -eq $usage.data.maxBytes-$template.Length) 'asset quota remaining capacity is explicit'
        $hiddenUsage=Api "$root/assets/usage" 'GET' $null $OtherToken
        Check ($hiddenUsage.code -eq 404) 'asset usage remains project owner isolated'
        $download=Get-Bytes "$root/assets/$excelId/content" $OwnerToken
        Check ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($download)).ToLowerInvariant() -eq $upload.data.sha256) 'asset download matches checksum'
        $foreign=Api "$root/assets/$excelId" 'GET' $null $OtherToken
        Check ($foreign.code -eq 404) 'asset metadata isolated'
        $foreign=Api "$root/assets/$excelId/content" 'GET' $null $OtherToken
        Check ($foreign.code -eq 404) 'asset download isolated'
        $foreign=Upload-Bytes "$root/assets" $OtherToken 'BASE_STATIONS_XLSX' 'template.xlsx' $template
        Check ($foreign.code -eq 404) 'asset upload requires project ownership'
        $foreign=Api "$root/assets/$excelId" 'DELETE' $null $OtherToken
        Check ($foreign.code -eq 404) 'asset delete isolated'
        $invalid=Upload-Bytes "$root/assets" $OwnerToken 'BASE_STATIONS_XLSX' '../bad.xlsx' $template
        Check ($invalid.code -ne 200) 'unsafe filename rejected'
        $invalid=Upload-Bytes "$root/assets" $OwnerToken 'EXECUTABLE' 'bad.exe' ([byte[]](1,2,3))
        Check ($invalid.code -eq 400) 'unsupported asset kind rejected'
        $doc=Get-Content "$PSScriptRoot/../doc/scene-example.json" -Raw | ConvertFrom-Json -AsHashtable
        $scene=Api "$root/scenes" 'POST' $doc $OwnerToken
        Check ($scene.code -eq 200) 'import test scene created'
        $sceneId=$scene.data.id
        $draftPreview=Api "$root/imports/base-stations/$excelId/preview" 'POST' $doc $OwnerToken
        Check ($draftPreview.code -eq 200 -and $draftPreview.data.saved -eq $false) 'station preview accepts unsaved region document'
        $deniedDraft=Api "$root/imports/base-stations/$excelId/preview" 'POST' $doc $OtherToken
        Check ($deniedDraft.code -eq 404) 'draft station preview remains owner isolated'
        $regionGeo='{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"Height":25},"geometry":{"type":"Polygon","coordinates":[[[113.35,23.15],[113.351,23.15],[113.351,23.151],[113.35,23.15]]]}}]}'
        $regionAsset=Upload-Bytes "$root/assets" $OwnerToken 'BUILDINGS_GEOJSON' 'region.geojson' ([Text.Encoding]::UTF8.GetBytes($regionGeo))
        $assetIds.Add($regionAsset.data.id)
        $region=Api "$root/imports/buildings/$($regionAsset.data.id)/preview" 'GET' $null $OwnerToken
        Check ($region.code -eq 200 -and $region.data.geometrySettings.heightField -eq 'Height' -and $region.data.buildingCount -eq 1) 'building preview detects Height and counts features'
        Check ($region.data.bounds.widthM -gt 100 -and $region.data.bounds.lengthM -gt 100) 'building preview computes enclosing bounds'
        $wrongField=Api "$root/imports/buildings/$($regionAsset.data.id)/preview?heightField=missing" 'GET' $null $OwnerToken
        Check ($wrongField.code -eq 400) 'missing height field rejected before scene creation'
        $hiddenRegion=Api "$root/imports/buildings/$($regionAsset.data.id)/preview" 'GET' $null $OtherToken
        Check ($hiddenRegion.code -eq 404) 'building preview remains owner isolated'
        $preview=Api "$root/scenes/$sceneId/imports/base-stations/$excelId/preview" 'POST' $null $OwnerToken
        Check ($preview.code -eq 200 -and $preview.data.saved -eq $false -and $preview.data.warnings.Count -eq 0) 'XLSX preview does not save automatically'
        Check ($preview.data.document.baseStations[0].sectors[0].mechanicalTiltDeg -eq 3 -and $preview.data.document.baseStations[0].sectors[0].electricalTiltDeg -eq 6) 'Excel mechanical and electrical tilt parsed independently'
        $unchanged=Api "$root/scenes/$sceneId" 'GET' $null $OwnerToken
        Check ($unchanged.data.version -eq 1) 'preview leaves scene version unchanged'
        $saved=Api "$root/scenes/$sceneId" 'PUT' @{expectedVersion=1;document=$preview.data.document} $OwnerToken
        Check ($saved.code -eq 200 -and $saved.data.version -eq 2) 'explicit import confirmation creates revision'
        $badUpload=Upload-Bytes "$root/assets" $OwnerToken 'BASE_STATIONS_XLSX' 'broken.xlsx' ([Text.Encoding]::UTF8.GetBytes('not a workbook'))
        $assetIds.Add($badUpload.data.id)
        $badPreview=Api "$root/scenes/$sceneId/imports/base-stations/$($badUpload.data.id)/preview" 'POST' $null $OwnerToken
        Check ($badPreview.code -eq 400) 'malformed workbook rejected without changing scene'
        $geo='{"type":"FeatureCollection","features":[]}'
        $building=Upload-Bytes "$root/assets" $OwnerToken 'BUILDINGS_GEOJSON' 'buildings.geojson' ([Text.Encoding]::UTF8.GetBytes($geo))
        $assetIds.Add($building.data.id)
        $doc.buildingAssetId=$building.data.id
        $attached=Api "$root/scenes/$sceneId" 'PUT' @{expectedVersion=2;document=$doc} $OwnerToken
        Check ($attached.code -eq 200 -and $attached.data.version -eq 3) 'building asset pinned to scene revision'
        $blocked=Api "$root/assets/$($building.data.id)" 'DELETE' $null $OwnerToken
        Check ($blocked.code -eq 409) 'referenced building asset cannot be deleted'
        $doc.buildingAssetId=$excelId
        $wrongKind=Api "$root/scenes/$sceneId" 'PUT' @{expectedVersion=3;document=$doc} $OwnerToken
        Check ($wrongKind.code -eq 400) 'Excel cannot masquerade as building asset'
    } finally {
        if($sceneId) {
            $s=Api "$root/scenes/$sceneId" 'GET' $null $OwnerToken
            if($s.code -eq 200) { $null=Api "$root/scenes/$sceneId`?expectedVersion=$($s.data.current_version)" 'DELETE' $null $OwnerToken }
        }
        foreach($id in $assetIds) { $null=Api "$root/assets/$id" 'DELETE' $null $OwnerToken }
    }
}
