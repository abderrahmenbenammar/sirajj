param(
  [int]$VersionCode = 0,
  [string]$VersionName = "",
  [string[]]$ChangelogAr = @(),
  [string[]]$ChangelogEn = @(),
  [switch]$ForceUpdate,
  [int]$MinSupportedVersionCode = 1
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)

$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  $gradlePath = Join-Path $root "android\app\build.gradle"
  $keyProps = Join-Path $root "android\key.properties"
  $outApk = Join-Path $root "android\app\build\outputs\apk\release\app-release.apk"
  $publicApk = Join-Path $root "public\downloads\siraj.apk"
  $releaseJsonPath = Join-Path $root "src\lib\app-release.json"

  if (-not (Test-Path -LiteralPath $keyProps)) {
    throw "Missing android\key.properties - refusing to build an unsigned release APK."
  }

  $gradleRaw = [System.IO.File]::ReadAllText($gradlePath, $utf8NoBom)
  $vcMatch = [regex]::Match($gradleRaw, 'versionCode\s+(\d+)')
  $vnMatch = [regex]::Match($gradleRaw, 'versionName\s+"([^"]+)"')
  if (-not $vcMatch.Success -or -not $vnMatch.Success) {
    throw "Could not parse versionCode / versionName in android\app\build.gradle"
  }

  $oldCode = [int]$vcMatch.Groups[1].Value
  $oldName = $vnMatch.Groups[1].Value
  $newCode = if ($VersionCode -gt 0) { $VersionCode } else { $oldCode + 1 }
  if ($newCode -le $oldCode) {
    throw "New versionCode ($newCode) must be greater than current versionCode ($oldCode)."
  }
  $newName = if ($VersionName) { $VersionName } else { "$newCode.0" }

  Write-Host "Bumping Android version: $oldName ($oldCode) -> $newName ($newCode)" -ForegroundColor Cyan
  $gradleUpdated = ([regex]'versionCode\s+\d+').Replace($gradleRaw, "versionCode $newCode", 1)
  $gradleUpdated = ([regex]'versionName\s+"[^"]+"').Replace($gradleUpdated, "versionName `"$newName`"", 1)

  $restoreGradle = $true
  try {
    [System.IO.File]::WriteAllText($gradlePath, $gradleUpdated, $utf8NoBom)
    Push-Location (Join-Path $root "android")
    try {
      Write-Host "Building signed release APK via gradlew.bat assembleRelease..." -ForegroundColor Cyan
      .\gradlew.bat assembleRelease
      if ($LASTEXITCODE -ne 0) { throw "gradlew assembleRelease failed (exit=$LASTEXITCODE)" }
    } finally {
      Pop-Location
    }

    if (-not (Test-Path -LiteralPath $outApk)) {
      throw "Expected release APK not found at: $outApk"
    }
    $apkInfo = Get-Item -LiteralPath $outApk
    if ($apkInfo.Length -lt 500KB) {
      throw "Built APK looks suspiciously small ($($apkInfo.Length) bytes)."
    }
    $restoreGradle = $false
  } finally {
    if ($restoreGradle) {
      [System.IO.File]::WriteAllText($gradlePath, $gradleRaw, $utf8NoBom)
      Write-Host "Restored android\app\build.gradle because the build did not complete." -ForegroundColor Yellow
    }
  }

  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $publicApk) | Out-Null
  Copy-Item -LiteralPath $outApk -Destination $publicApk -Force
  $sha256 = (Get-FileHash -LiteralPath $publicApk -Algorithm SHA256).Hash.ToLowerInvariant()

  if ($ChangelogAr.Count -eq 0) {
    $ChangelogAr = @("تحسينات عامة وإصلاحات في الأداء.")
  }
  if ($ChangelogEn.Count -eq 0) {
    $ChangelogEn = @("General improvements and performance fixes.")
  }

  $manifest = [ordered]@{
    versionCode = $newCode
    versionName = $newName
    apkUrl = "/downloads/siraj.apk?v=$newCode"
    sha256 = $sha256
    sizeBytes = $apkInfo.Length
    forceUpdate = [bool]$ForceUpdate
    minSupportedVersionCode = $MinSupportedVersionCode
    changelogAr = @($ChangelogAr)
    changelogEn = @($ChangelogEn)
    publishedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  }

  $json = ($manifest | ConvertTo-Json -Depth 5).Replace("`r`n", "`n") + "`n"
  [System.IO.File]::WriteAllText($releaseJsonPath, $json, $utf8NoBom)

  Write-Host "`n=== RELEASE READY ===" -ForegroundColor Green
  Write-Host "  APK: public\downloads\siraj.apk ($([Math]::Round($apkInfo.Length / 1MB, 2)) MB)"
  Write-Host "  SHA-256: $sha256"
  Write-Host "  Manifest: src\lib\app-release.json (v$newName / code $newCode)"
  Write-Host "`nPublish with:" -ForegroundColor Yellow
  Write-Host "  git add android/app/build.gradle public/downloads/siraj.apk src/lib/app-release.json"
  Write-Host "  git commit -m `"release(android): v$newName ($newCode)`""
  Write-Host "  git push"
} finally {
  Pop-Location
}
