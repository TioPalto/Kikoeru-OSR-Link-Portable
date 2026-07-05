param(
  [string]$TargetPath = "",
  [int]$ListenPort = 8888,
  [int]$KikoeruPort = 8891,
  [string]$PublicHost = "",
  [switch]$OpenBrowser
)

$ErrorActionPreference = "Stop"

function Resolve-FullPath([string]$PathText) {
  if ([string]::IsNullOrWhiteSpace($PathText)) { return "" }
  return [System.IO.Path]::GetFullPath((Resolve-Path -LiteralPath $PathText).Path)
}

function Same-Path([string]$A, [string]$B) {
  if ([string]::IsNullOrWhiteSpace($A) -or [string]::IsNullOrWhiteSpace($B)) { return $false }
  return (Resolve-FullPath $A).TrimEnd('\') -ieq (Resolve-FullPath $B).TrimEnd('\')
}

function Write-Utf8NoBom([string]$Path, [string]$Text) {
  [System.IO.File]::WriteAllText($Path, $Text, [System.Text.UTF8Encoding]::new($false))
}

$PackageRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$SidecarSource = Join-Path $PackageRoot "mfp-sidecar"

if ([string]::IsNullOrWhiteSpace($TargetPath)) {
  $TargetPath = Read-Host "Enter Kikoeru root folder path (contains kikoeru-express.exe and config\config.json)"
}
$TargetPath = Resolve-FullPath $TargetPath

$KikoeruExe = Join-Path $TargetPath "kikoeru-express.exe"
$ConfigPath = Join-Path $TargetPath "config\config.json"
if (!(Test-Path -LiteralPath $KikoeruExe)) { throw "kikoeru-express.exe was not found: $KikoeruExe" }
if (!(Test-Path -LiteralPath $ConfigPath)) { throw "config\config.json was not found: $ConfigPath" }

$TargetSidecar = Join-Path $TargetPath "mfp-sidecar"
$HasSourceSidecar = Test-Path -LiteralPath $SidecarSource
$HasTargetSidecar = Test-Path -LiteralPath $TargetSidecar
$SourceIsTarget = $HasSourceSidecar -and $HasTargetSidecar -and (Same-Path $SidecarSource $TargetSidecar)

if (-not $HasSourceSidecar -and -not $HasTargetSidecar) {
  $latestBackup = Get-ChildItem -LiteralPath $TargetPath -Directory -Filter 'mfp-sidecar.backup-*' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
  if ($latestBackup) {
    Write-Host "Recovering mfp-sidecar from previous failed install backup: $($latestBackup.FullName)"
    Rename-Item -LiteralPath $latestBackup.FullName -NewName "mfp-sidecar"
    $HasTargetSidecar = $true
    $SourceIsTarget = Same-Path $SidecarSource $TargetSidecar
  }
}

if ($HasSourceSidecar -and -not $SourceIsTarget) {
  if ($HasTargetSidecar) {
    $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $backupSidecarName = "mfp-sidecar.backup-$stamp"
    $backupSidecar = Join-Path $TargetPath $backupSidecarName
    Write-Host "Existing mfp-sidecar found. Renaming to: $backupSidecar"
    Rename-Item -LiteralPath $TargetSidecar -NewName $backupSidecarName
  }
  Copy-Item -LiteralPath $SidecarSource -Destination $TargetSidecar -Recurse -Force
} elseif ($HasTargetSidecar) {
  Write-Host "Using existing target mfp-sidecar in-place: $TargetSidecar"
} else {
  throw "mfp-sidecar source folder was not found next to this installer. Run Install-to-Kikoeru.bat from the portable package folder, or copy the whole package including mfp-sidecar. Expected source: $SidecarSource"
}

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$ConfigBackup = "$ConfigPath.backup-$stamp"
Copy-Item -LiteralPath $ConfigPath -Destination $ConfigBackup -Force

$configText = [System.IO.File]::ReadAllText($ConfigPath, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
$config = $configText | ConvertFrom-Json
$config.listenPort = $KikoeruPort
$config.blockRemoteConnection = $false
if (-not $config.PSObject.Properties.Name.Contains('mfpLink')) {
  $config | Add-Member -MemberType NoteProperty -Name mfpLink -Value ([pscustomobject]@{})
}
$json = $config | ConvertTo-Json -Depth 80
Write-Utf8NoBom $ConfigPath $json

$OpenBrowserValue = if ($OpenBrowser) { "1" } else { "0" }
$PublicHostLine = if ([string]::IsNullOrWhiteSpace($PublicHost)) { "rem set KIKOERU_PUBLIC_HOST=192.168.x.x" } else { "set KIKOERU_PUBLIC_HOST=$PublicHost" }
$BatPath = Join-Path $TargetPath "Start-Kikoeru-OSR-Link.bat"
$Bat = @"
@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0mfp-sidecar"
set PORT=$ListenPort
set KIKOERU_UPSTREAM_PORT=$KikoeruPort
$PublicHostLine
set OPEN_BROWSER=$OpenBrowserValue
if defined KIKOERU_PUBLIC_HOST (
  echo [OSR Link] Media UI: http://%KIKOERU_PUBLIC_HOST%:$ListenPort
  echo [OSR Link] OSR Link console: http://%KIKOERU_PUBLIC_HOST%:$ListenPort/admin/mfp-link-standalone
) else (
  echo [OSR Link] PublicHost is not set. The sidecar will print the detected LAN URL after startup.
)
node.exe app.js
pause
"@
Write-Utf8NoBom $BatPath $Bat

Write-Host ""
Write-Host "Install complete."
Write-Host "Target folder: $TargetPath"
Write-Host "Config backup: $ConfigBackup"
Write-Host "Start script: $BatPath"
Write-Host "Kikoeru upstream port: $KikoeruPort"
Write-Host "Sidecar public port: $ListenPort"
Write-Host ""
Write-Host "Next step: double-click Start-Kikoeru-OSR-Link.bat in the target folder."