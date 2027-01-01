# Detached atomic updater for Bloodhound on Windows (portable .zip or per-user NSIS install).
param(
    [Parameter(Mandatory = $true)][int]$ParentPid,
    [Parameter(Mandatory = $true)][string]$TargetDir,
    [Parameter(Mandatory = $true)][string]$StagedDir,
    [Parameter(Mandatory = $true)][string]$StagingRoot
)

$ErrorActionPreference = "Stop"

if ($ParentPid -le 1) {
    Write-Error "ParentPid must be > 1"
    exit 2
}

if (-not (Test-Path -LiteralPath $StagedDir -PathType Container)) {
    Write-Error "Staged directory not found: $StagedDir"
    exit 1
}

if (-not (Test-Path -LiteralPath $TargetDir -PathType Container)) {
    Write-Error "Target directory not found: $TargetDir"
    exit 1
}

# Wait up to 30 seconds for parent process to exit cleanly.
for ($i = 0; $i -lt 150; $i++) {
    $proc = Get-Process -Id $ParentPid -ErrorAction SilentlyContinue
    if ($null -eq $proc) { break }
    Start-Sleep -Milliseconds 200
}
if ($null -ne (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) {
    Write-Error "Timed out waiting for PID $ParentPid to exit"
    exit 1
}

$NewDir = "$TargetDir.new.$ParentPid"
$BackupDir = "$TargetDir.old.$ParentPid"
if (Test-Path -LiteralPath $NewDir) { Remove-Item -LiteralPath $NewDir -Recurse -Force }
if (Test-Path -LiteralPath $BackupDir) { Remove-Item -LiteralPath $BackupDir -Recurse -Force }

# Stage onto target volume before touching TargetDir.
try {
    Move-Item -LiteralPath $StagedDir -Destination $NewDir
} catch {
    if (Test-Path -LiteralPath $NewDir) { Remove-Item -LiteralPath $NewDir -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Error "Failed to stage update alongside target: $_"
    exit 1
}

Move-Item -LiteralPath $TargetDir -Destination $BackupDir
try {
    Move-Item -LiteralPath $NewDir -Destination $TargetDir
} catch {
    Move-Item -LiteralPath $BackupDir -Destination $TargetDir -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $NewDir) { Remove-Item -LiteralPath $NewDir -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Error "Failed to move staged update into place; restored backup: $_"
    exit 1
}

Remove-Item -LiteralPath $BackupDir -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $StagingRoot -Recurse -Force -ErrorAction SilentlyContinue

if ($env:BLOODHOUND_SKIP_RELAUNCH -ne "1") {
    $exe = Join-Path $TargetDir "bloodhound.exe"
    if (-not (Test-Path -LiteralPath $exe)) {
        $exe = Join-Path $TargetDir "firefox.exe"
    }
    if (Test-Path -LiteralPath $exe) {
        Start-Process -FilePath $exe
    }
}
