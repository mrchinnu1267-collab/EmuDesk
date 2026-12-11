$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$resourcesDir = Join-Path $root "resources"
$sdkDir = Join-Path $resourcesDir "android-sdk"
$platformToolsDir = Join-Path $sdkDir "platform-tools"
$scrcpyDir = Join-Path $resourcesDir "scrcpy"
$tmpDir = Join-Path $env:TEMP ("emudesk-bundle-" + [guid]::NewGuid().ToString("N"))

New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null

try {
  # 1. Android SDK Platform Tools (adb.exe + DLLs)
  if (-not (Test-Path (Join-Path $platformToolsDir "adb.exe"))) {
    Write-Host "Downloading Android SDK Platform Tools..."
    $ptZip = Join-Path $tmpDir "platform-tools.zip"
    curl.exe -fsSL -o $ptZip "https://dl.google.com/android/repository/platform-tools-latest-windows.zip"
    if ($LASTEXITCODE -ne 0) {
      Invoke-WebRequest -Uri "https://dl.google.com/android/repository/platform-tools-latest-windows.zip" -OutFile $ptZip -UseBasicParsing
    }

    New-Item -ItemType Directory -Force -Path $sdkDir | Out-Null
    Expand-Archive -Path $ptZip -DestinationPath $sdkDir -Force
    Write-Host "Bundled Android SDK Platform Tools -> $platformToolsDir"
  } else {
    Write-Host "Android SDK Platform Tools already bundled."
  }

  # 2. scrcpy (scrcpy.exe + scrcpy-server + DLLs)
  if (-not (Test-Path (Join-Path $scrcpyDir "scrcpy.exe"))) {
    Write-Host "Downloading scrcpy for Windows (x64)..."
    $scrcpyVersion = "v3.1"
    $scrcpyZip = Join-Path $tmpDir "scrcpy.zip"
    $scrcpyUrl = "https://github.com/Genymobile/scrcpy/releases/download/$scrcpyVersion/scrcpy-win64-$scrcpyVersion.zip"
    curl.exe -fsSL -o $scrcpyZip $scrcpyUrl
    if ($LASTEXITCODE -ne 0) {
      Invoke-WebRequest -Uri $scrcpyUrl -OutFile $scrcpyZip -UseBasicParsing
    }

    $extractDir = Join-Path $tmpDir "scrcpy-extract"
    Expand-Archive -Path $scrcpyZip -DestinationPath $extractDir -Force
    $inner = Get-ChildItem -Path $extractDir -Directory | Select-Object -First 1
    if (-not $inner) { throw "Unexpected scrcpy archive layout." }

    New-Item -ItemType Directory -Force -Path $scrcpyDir | Out-Null
    Copy-Item -Path (Join-Path $inner.FullName "*") -Destination $scrcpyDir -Recurse -Force
    Write-Host "Bundled scrcpy -> $scrcpyDir"
  } else {
    Write-Host "scrcpy already bundled."
  }

  if (-not (Test-Path (Join-Path $platformToolsDir "adb.exe"))) {
    throw "adb.exe missing after bundling."
  }
  if (-not (Test-Path (Join-Path $scrcpyDir "scrcpy.exe"))) {
    throw "scrcpy.exe missing after bundling."
  }
  Write-Host "All inbuilt Android tools are ready."
} finally {
  if (Test-Path $tmpDir) {
    Remove-Item -Path $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
