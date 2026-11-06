param([switch]$Radio,[switch]$Build)
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if($Build) {
    if($Radio) { & docker compose -f compose.yml -f compose.radio.yml build worker }
    else { & docker compose build worker }
    if($LASTEXITCODE -ne 0) { throw 'Compute test image build failed' }
}
$image=if($Radio) {'airtwin-next-radio:dev'} else {'airtwin-next-worker:latest'}
$memory=if($Radio) {'4g'} else {'1536m'}
$suite=@('test_engine','test_process_runner','test_radio_scene','test_radio_adapter','test_fleet','test_radio_activity','test_radio_schedule','test_fleet_assignment','test_fleet_windows')
if($Radio) { $suite+=@('test_radio_integration','test_radio_dependencies') }
& docker run --rm --network none --read-only --tmpfs /tmp:size=256m --memory $memory --cpus 2 --pids-limit 128 --cap-drop ALL --security-opt no-new-privileges -e OPENBLAS_NUM_THREADS=1 -e OMP_NUM_THREADS=1 $image python -m unittest @suite
if($LASTEXITCODE -ne 0) { throw 'Compute regression failed' }
