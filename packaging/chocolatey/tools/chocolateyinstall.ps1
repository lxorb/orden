$ErrorActionPreference = 'Stop'

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'MSI'
  url            = 'https://github.com/lxorb/orden/releases/download/v0.23.2/Orden-0.23.2-windows-x64.msi'
  checksum       = '29C7C7C6E2FF7818450BED8EB1735C86A2DC3A4A1319D6D9B31A6472610B34AA'
  checksumType   = 'sha256'
  softwareName   = 'Orden'
  silentArgs     = '/qn /norestart'
  validExitCodes = @(0, 3010, 1641)
}

if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') {
  $packageArgs['url'] = 'https://github.com/lxorb/orden/releases/download/v0.23.2/Orden-0.23.2-windows-arm64.msi'
  $packageArgs['checksum'] = '58D4E056B5234AE916636D8A2AE8E87A668E7F54F27045EC546190784E81A187'
} elseif ((Get-OSArchitectureWidth) -ne 64) {
  throw 'Orden requires 64-bit Windows (x64 or ARM64).'
}

Install-ChocolateyPackage @packageArgs
