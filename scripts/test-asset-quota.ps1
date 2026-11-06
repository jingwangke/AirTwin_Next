function Test-AssetQuota([string]$OwnerToken) {
    $project=Api '/airtwin/projects' 'POST' @{name='Temporary asset quota verification'} $OwnerToken
    if($project.code -ne 200) { throw 'Cannot create quota test project' }
    $root="/airtwin/projects/$($project.data.id)"
    try {
        $quota=(Api "$root/assets/usage" 'GET' $null $OwnerToken).data
        if($quota.maxFiles -gt 100 -or $quota.maxBytes -gt 100000000) { throw 'Quota test is bounded to 100 files and 100 MB; use a dedicated test deployment' }
        # Exercise bytes first, if the file count allows reaching the byte boundary.
        if([Math]::Ceiling($quota.maxBytes/5000000) -le $quota.maxFiles) {
            $remaining=[long]$quota.maxBytes
            while($remaining -gt 0) {
                $length=[int][Math]::Min(5000000,$remaining)
                $uploaded=Upload-Bytes "$root/assets" $OwnerToken 'BUILDINGS_GEOJSON' 'quota.geojson' ([byte[]]::new($length))
                if($uploaded.code -ne 200) { throw 'Upload below byte quota failed' }
                $remaining-=$length
            }
            $blocked=Upload-Bytes "$root/assets" $OwnerToken 'BUILDINGS_GEOJSON' 'extra.geojson' ([byte[]](1))
            Check ($blocked.code -eq 409) 'byte quota blocks one byte beyond exact limit'
            $used=(Api "$root/assets/usage" 'GET' $null $OwnerToken).data
            Check ($used.byteSize -eq $quota.maxBytes -and $used.remainingBytes -eq 0) 'failed quota upload leaves byte usage unchanged'
            $rows=(Api "$root/assets?size=100" 'GET' $null $OwnerToken).data.rows
            foreach($row in $rows) { $deleted=Api "$root/assets/$($row.id)" 'DELETE' $null $OwnerToken; if($deleted.code -ne 200) { throw 'Quota asset cleanup failed' } }
        }
        if($quota.maxBytes -ge $quota.maxFiles) {
            for($i=0;$i -lt $quota.maxFiles;$i++) {
                $uploaded=Upload-Bytes "$root/assets" $OwnerToken 'BUILDINGS_GEOJSON' 'count.geojson' ([byte[]](1))
                if($uploaded.code -ne 200) { throw 'Upload below file quota failed' }
            }
            $blocked=Upload-Bytes "$root/assets" $OwnerToken 'BUILDINGS_GEOJSON' 'extra.geojson' ([byte[]](1))
            Check ($blocked.code -eq 409) 'file quota blocks one asset beyond exact limit'
            $rows=(Api "$root/assets?size=100" 'GET' $null $OwnerToken).data.rows
            $deleted=Api "$root/assets/$($rows[0].id)" 'DELETE' $null $OwnerToken
            $again=Upload-Bytes "$root/assets" $OwnerToken 'BUILDINGS_GEOJSON' 'replacement.geojson' ([byte[]](1))
            Check ($deleted.code -eq 200 -and $again.code -eq 200) 'deleting an unreferenced asset releases quota'
            $null=Api "$root/assets/$($again.data.id)" 'DELETE' $null $OwnerToken
            $clients=@();$forms=@();$pending=@()
            try {
                foreach($n in 1..2) {
                    $client=[System.Net.Http.HttpClient]::new();$clients+=,$client
                    $client.DefaultRequestHeaders.Authorization=[System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer',$OwnerToken)
                    $form=[System.Net.Http.MultipartFormDataContent]::new();$forms+=,$form
                    $form.Add([System.Net.Http.StringContent]::new('BUILDINGS_GEOJSON'),'kind')
                    $form.Add([System.Net.Http.ByteArrayContent]::new([byte[]](1)),'file',"race$n.geojson")
                    $pending+=,$client.PostAsync("$BaseUrl$root/assets",$form)
                }
                $codes=@(foreach($request in $pending) {
                    $response=$request.GetAwaiter().GetResult()
                    try { ($response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json).code }
                    finally { $response.Dispose() }
                }) | Sort-Object
                Check (($codes -join ',') -eq '200,409') 'concurrent uploads cannot consume the same last quota slot'
            } finally {
                foreach($form in $forms) { $form.Dispose() }
                foreach($client in $clients) { $client.Dispose() }
            }
        }
    } finally {
        $rows=(Api "$root/assets?size=100" 'GET' $null $OwnerToken).data.rows
        foreach($row in $rows) { $deleted=Api "$root/assets/$($row.id)" 'DELETE' $null $OwnerToken; if($deleted.code -ne 200) { throw 'Quota cleanup failed' } }
        $empty=(Api "$root/assets/usage" 'GET' $null $OwnerToken).data
        Check ($empty.fileCount -eq 0 -and $empty.byteSize -eq 0) 'quota test removes its own temporary assets'
        $deleted=Api $root 'DELETE' $null $OwnerToken
        if($deleted.code -ne 200) { throw 'Quota project cleanup failed' }
    }
}
