param(
  [string]$Version = ""
)

$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

npm.cmd test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npm.cmd run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($Version) {
  $pkg = Get-Content package.json -Raw | ConvertFrom-Json
  $pkg.version = $Version
  $pkg | ConvertTo-Json -Depth 10 | Set-Content package.json -Encoding UTF8
} else {
  npm.cmd version patch --no-git-tag-version | Out-Null
}

$newVersion = (Get-Content package.json -Raw | ConvertFrom-Json).version
$tag = "v$newVersion"

$html = Get-Content "website\index.html" -Raw
$html = $html -replace 'EmuDesk · Windows 10 / 11 \(x64\) · v[0-9]+\.[0-9]+\.[0-9]+', "EmuDesk · Windows 10 / 11 (x64) · $tag"
$html = $html -replace 'EmuDesk · Chinnu Technologies · v[0-9]+\.[0-9]+\.[0-9]+', "EmuDesk · Chinnu Technologies · $tag"
$html = $html -replace 'releases/download/v[0-9]+\.[0-9]+\.[0-9]+/[^"]+\.(exe|appx)', "releases/download/$tag/EmuDesk.$newVersion.appx"
Set-Content "website\index.html" $html -Encoding UTF8

git add package.json website\index.html
git commit -m "Release $tag"
git tag $tag
git push origin main
git push origin $tag

Write-Host "Triggered release $tag across GitHub, GitHub Actions (.exe), Cloudflare Pages, and EmuDesk in-app updater."
