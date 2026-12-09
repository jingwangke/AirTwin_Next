param([string]$Server = '47.99.103.10', [string]$Username = 'root')
$ErrorActionPreference = 'Stop'
Write-Host 'Keep this window open. Enter your ECS SSH password when prompted; it is not your AirTwin password.'
& ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -L 127.0.0.1:18089:127.0.0.1:18080 "$Username@$Server"
if ($LASTEXITCODE -ne 0) { throw 'Compute tunnel disconnected or could not start.' }
