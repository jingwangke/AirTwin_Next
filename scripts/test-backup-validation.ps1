$ErrorActionPreference='Stop'
$path=Join-Path ([IO.Path]::GetTempPath()) ('airtwin-invalid-backup-'+[Guid]::NewGuid().ToString('N')+'.sql')
try {
    [IO.File]::WriteAllText($path,'SELECT 1;',[Text.UTF8Encoding]::new($false))
    $valid=@{formatVersion=2;database='airtwin';sha256=(Get-FileHash -LiteralPath $path).Hash;bytes=(Get-Item -LiteralPath $path).Length}
    foreach($case in @('hash','size','version','database')) {
        $manifest=$valid.Clone()
        switch($case) {
            hash { $manifest.sha256='invalid' }
            size { $manifest.bytes=9999 }
            version { $manifest.formatVersion=999 }
            database { $manifest.database='mysql' }
        }
        [IO.File]::WriteAllText($path+'.json',($manifest|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
        $rejected=$false
        try { & "$PSScriptRoot/test-fresh-install.ps1" -BackupPath $path }
        catch {
            if($_.Exception.Message -notmatch 'Backup manifest/checksum validation failed') { throw }
            $rejected=$true
        }
        if(-not $rejected) { throw "Invalid backup $case was not rejected" }
        Write-Host "PASS: invalid backup $case rejected before Docker resources are created"
    }
} finally {
    foreach($file in @($path,$path+'.json')) {
        if(Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
    }
}
