# Internal byte-preserving Docker stdin/stdout transport. Never echo SQL/secrets.
function Invoke-DatabaseStream([string[]]$Arguments,[string]$InputPath='',[string]$OutputPath='') {
    if([bool]$InputPath -eq [bool]$OutputPath) { throw 'Specify exactly one stream file' }
    $info=[Diagnostics.ProcessStartInfo]::new('docker')
    $info.UseShellExecute=$false;$info.CreateNoWindow=$true
    $info.RedirectStandardInput=$true;$info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
    foreach($argument in $Arguments) { $info.ArgumentList.Add($argument) }
    $process=[Diagnostics.Process]::new();$process.StartInfo=$info
    $file=$null;$launched=$false
    try {
        if($OutputPath) { $file=[IO.File]::Open($OutputPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None) }
        else { $file=[IO.File]::OpenRead($InputPath) }
        if(-not $process.Start()) { throw 'Cannot start Docker database operation' }
        $launched=$true
        $errors=$process.StandardError.ReadToEndAsync()
        if($OutputPath) {
            $process.StandardInput.Close()
            $transfer=$process.StandardOutput.BaseStream.CopyToAsync($file)
        } else {
            $drain=$process.StandardOutput.ReadToEndAsync()
            $transfer=$file.CopyToAsync($process.StandardInput.BaseStream)
            if(-not $transfer.Wait(180000)) { throw 'Database input transfer timed out' }
            $null=$transfer.GetAwaiter().GetResult()
            $process.StandardInput.Close()
        }
        if(-not $process.WaitForExit(180000)) { throw 'Database operation timed out' }
        $null=$transfer.GetAwaiter().GetResult()
        if($process.ExitCode -ne 0) { throw "Database operation failed (exit $($process.ExitCode)); SQL and credentials are not logged." }
        $null=$errors.GetAwaiter().GetResult()
    } finally {
        if($launched -and -not $process.HasExited) { $process.Kill($true);$process.WaitForExit() }
        if($file) { $file.Dispose() }
        $process.Dispose()
    }
}
