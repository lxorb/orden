$ErrorActionPreference = 'Stop'

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'MSI'
  url            = 'https://github.com/lxorb/orden/releases/download/v0.23.4/Orden-0.23.4-windows-x64.msi'
  checksum       = '9EE0E6CF2688552736E5CD5FA2CB0B0A62E2EDD318277421B56486119BF89390'
  checksumType   = 'sha256'
  softwareName   = 'Orden'
  silentArgs     = '/qn /norestart'
  validExitCodes = @(0, 3010, 1641)
}

if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') {
  $packageArgs['url'] = 'https://github.com/lxorb/orden/releases/download/v0.23.4/Orden-0.23.4-windows-arm64.msi'
  $packageArgs['checksum'] = 'D044E293A36487C9D3BD4E425139E2B0929AACA205EDC32CE9602DC287E7A620'
} elseif ((Get-OSArchitectureWidth) -ne 64) {
  throw 'Orden requires 64-bit Windows (x64 or ARM64).'
}

Install-ChocolateyPackage @packageArgs
