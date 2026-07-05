param(
  [string]$TargetPath = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($TargetPath)) {
  $TargetPath = Read-Host "Enter Kikoeru root folder path"
}

$TargetPath = [System.IO.Path]::GetFullPath((Resolve-Path -LiteralPath $TargetPath).Path)

$Sidecar = Join-Path $TargetPath "mfp-sidecar"
$Bat = Join-Path $TargetPath "Start-Kikoeru-OSR-Link.bat"
$OldChineseBatName = [string]::Concat([char]0x542F, [char]0x52A8, "Kikoeru-OSR-Link.bat")
$OldChineseBat = Join-Path $TargetPath $OldChineseBatName

if (Test-Path -LiteralPath $Sidecar) {
  Remove-Item -LiteralPath $Sidecar -Recurse -Force
  Write-Host "mfp-sidecar folder was deleted."
}
else {
  Write-Host "mfp-sidecar folder was not found."
}

$RemovedFolders = Get-ChildItem -LiteralPath $TargetPath -Directory -Filter "mfp-sidecar.removed-*" -ErrorAction SilentlyContinue
foreach ($folder in $RemovedFolders) {
  Remove-Item -LiteralPath $folder.FullName -Recurse -Force
  Write-Host ("Removed leftover folder: " + $folder.Name)
}

if (Test-Path -LiteralPath $Bat) {
  Remove-Item -LiteralPath $Bat -Force
  Write-Host "Start script was deleted."
}
if (Test-Path -LiteralPath $OldChineseBat) {
  Remove-Item -LiteralPath $OldChineseBat -Force
  Write-Host "Old start script was deleted."
}

Write-Host "config.json was not rolled back automatically. Use config/config.json.backup-* if needed."