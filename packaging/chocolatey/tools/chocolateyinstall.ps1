$ErrorActionPreference = 'Stop'

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'MSI'
  url            = 'https://github.com/lxorb/orden/releases/download/v0.23.3/Orden-0.23.3-windows-x64.msi'
  checksum       = '8196D41145DD074142D92D594C93D494F1D834CDC2D5563656F694B6E1875A9C'
  checksumType   = 'sha256'
  softwareName   = 'Orden'
  silentArgs     = '/qn /norestart'
  validExitCodes = @(0, 3010, 1641)
}

if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') {
  $packageArgs['url'] = 'https://github.com/lxorb/orden/releases/download/v0.23.3/Orden-0.23.3-windows-arm64.msi'
  $packageArgs['checksum'] = 'C55DB2F48DB6DCC6F2845DD2F02261CBD5625C4209F7E05A015916F5AC9840A3'
} elseif ((Get-OSArchitectureWidth) -ne 64) {
  throw 'Orden requires 64-bit Windows (x64 or ARM64).'
}

Install-ChocolateyPackage @packageArgs
