param(
  [string]$InstallerPath = (Join-Path $PSScriptRoot '..\release\STEPWISE-QBank-Extractor-Setup-0.1.0-x64.exe')
)

$ErrorActionPreference = 'Stop'

$installer = (Resolve-Path -LiteralPath $InstallerPath).Path
$smokeId = [Guid]::NewGuid().ToString('N')
$installRoot = Join-Path ([System.IO.Path]::GetTempPath()) "stepwise-installer-smoke-$smokeId"
$stdoutPath = Join-Path ([System.IO.Path]::GetTempPath()) "stepwise-installer-smoke-$smokeId.stdout.log"
$stderrPath = Join-Path ([System.IO.Path]::GetTempPath()) "stepwise-installer-smoke-$smokeId.stderr.log"
$appPath = Join-Path $installRoot 'STEPWISE QBank Extractor.exe'
$uninstallerPath = Join-Path $installRoot 'Uninstall STEPWISE QBank Extractor.exe'
$originalElectronRunAsNode = $env:ELECTRON_RUN_AS_NODE
$appProcesses = @()

function Get-SmokeProcesses {
  $rootPrefix = $installRoot.TrimEnd('\') + '\'
  return @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
    try {
      $_.Path -and $_.Path.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)
    } catch {
      $false
    }
  })
}

try {
  New-Item -ItemType Directory -Path $installRoot | Out-Null

  $install = Start-Process -FilePath $installer -ArgumentList @('/S', "/D=$installRoot") -Wait -PassThru
  if ($install.ExitCode -ne 0) {
    throw "Installer exited with code $($install.ExitCode)."
  }
  if (-not (Test-Path -LiteralPath $appPath -PathType Leaf)) {
    throw "Installed executable was not created at $appPath."
  }

  Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
  Start-Process -FilePath $appPath -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath | Out-Null
  Start-Sleep -Seconds 12

  $appProcesses = Get-SmokeProcesses
  if ($appProcesses.Count -eq 0) {
    throw 'The installed application did not remain running.'
  }

  $windowTitles = @($appProcesses | ForEach-Object { $_.MainWindowTitle } | Where-Object { $_ })
  $errorTitles = @($windowTitles | Where-Object { $_ -match '(?i)error|javascript' })
  if ($errorTitles.Count -gt 0) {
    throw "A startup error window appeared: $($errorTitles -join '; ')"
  }
  if (-not ($windowTitles | Where-Object { $_ -eq 'STEPWISE QBank Extractor' })) {
    throw "The expected application window did not appear. Observed titles: $($windowTitles -join '; ')"
  }

  $startupOutput = @(
    if (Test-Path -LiteralPath $stdoutPath) { Get-Content -LiteralPath $stdoutPath -Raw }
    if (Test-Path -LiteralPath $stderrPath) { Get-Content -LiteralPath $stderrPath -Raw }
  ) -join "`n"
  if ($startupOutput -match '(?i)ERR_MODULE_NOT_FOUND|uncaught exception|javascript error') {
    throw 'The installed application emitted a startup exception. See the smoke-test logs.'
  }

  Write-Output "Installer smoke passed: $appPath"
  Write-Output "Application window: STEPWISE QBank Extractor"
} finally {
  if ($null -eq $originalElectronRunAsNode) {
    Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
  } else {
    $env:ELECTRON_RUN_AS_NODE = $originalElectronRunAsNode
  }

  Get-SmokeProcesses | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500

  if (Test-Path -LiteralPath $uninstallerPath -PathType Leaf) {
    $uninstall = Start-Process -FilePath $uninstallerPath -ArgumentList '/S' -Wait -PassThru
    if ($uninstall.ExitCode -ne 0) {
      Write-Warning "Uninstaller exited with code $($uninstall.ExitCode)."
    }
  }

  if (Test-Path -LiteralPath $installRoot) {
    $resolvedInstallRoot = (Resolve-Path -LiteralPath $installRoot).Path
    $tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd('\')
    if (-not $resolvedInstallRoot.StartsWith($tempRoot + '\stepwise-installer-smoke-', [System.StringComparison]::OrdinalIgnoreCase)) {
      throw "Refusing to remove unexpected smoke directory: $resolvedInstallRoot"
    }
    Remove-Item -LiteralPath $resolvedInstallRoot -Recurse -Force
  }
}
