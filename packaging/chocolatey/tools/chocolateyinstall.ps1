$ErrorActionPreference = 'Stop'

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'MSI'
  url            = 'https://github.com/lxorb/orden/releases/download/v0.23.1/Orden-0.23.1-windows-x64.msi'
  checksum       = 'CA6F265781B60767109A88A13DBF1283868E6D972309AB3DF7D27A4F1DE63520'
  checksumType   = 'sha256'
  softwareName   = 'Orden'
  silentArgs     = '/qn /norestart'
  validExitCodes = @(0, 3010, 1641)
}

if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') {
  $packageArgs['url'] = 'https://github.com/lxorb/orden/releases/download/v0.23.1/Orden-0.23.1-windows-arm64.msi'
  $packageArgs['checksum'] = 'A456420716FFFF02AB9E59A27B433418899F1891A3F92CC6147D37C1A7B1DE5E'
} elseif ((Get-OSArchitectureWidth) -ne 64) {
  throw 'Orden requires 64-bit Windows (x64 or ARM64).'
}

Install-ChocolateyPackage @packageArgs
