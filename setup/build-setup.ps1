# Baut das Installationsprogramm GameHub-Setup.exe aus einem fertigen, unterschriebenen Paket.
# Wird von release.ps1 aufgerufen; von Hand:
#   .\setup\build-setup.ps1 -Zip dist\GameHub.zip -Out dist\GameHub-Setup.exe
# -Shot baut eine Pruef-Fassung, die Bilder des Fensters schreiben kann (nicht zum Weitergeben).
param([Parameter(Mandatory)][string]$Zip, [Parameter(Mandatory)][string]$Out, [switch]$Shot)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$Zip = (Resolve-Path $Zip).Path
$sig = "$Zip.sig"
if (-not (Test-Path $sig)) { throw "Zum Paket fehlt die Unterschrift: $sig" }
if (-not [IO.Path]::IsPathRooted($Out)) { $Out = Join-Path (Get-Location) $Out }

# Der oeffentliche Schluessel steht im Programm; dieselbe Pruefung macht auch das Update.
$m = [regex]::Match([IO.File]::ReadAllText((Join-Path $root 'src\Update.cs')), 'PublicKey = "([A-Za-z0-9+/=]+)"')
if (-not $m.Success) { throw 'In src\Update.cs steht noch kein oeffentlicher Schluessel. Erst release.ps1 laufen lassen.' }
$keyFile = Join-Path ([IO.Path]::GetTempPath()) ("gamehub-key-" + [Guid]::NewGuid().ToString('N') + ".txt")
[IO.File]::WriteAllText($keyFile, $m.Groups[1].Value)

$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -property installationPath
if (-not $vs) { throw 'Visual Studio Build Tools wurden nicht gefunden.' }
$csc = Join-Path $vs 'MSBuild\Current\Bin\Roslyn\csc.exe'
$ico = Join-Path $root 'src\app.ico'
# Angaben zum Programm (Name, Fassung, Herkunft) fuer Dateieigenschaften und Virenscanner; die Fassung steht im Paket.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$ver = '0.0.0.0'
$z = [IO.Compression.ZipFile]::OpenRead($Zip)
try {
  $e = $z.GetEntry('version.txt')
  if ($e) { $r = New-Object IO.StreamReader ($e.Open()); try { $ver = $r.ReadToEnd().Trim() } finally { $r.Dispose() } }
} finally { $z.Dispose() }
if ($ver -notmatch '^\d{1,5}(\.\d{1,5}){1,3}$') { $ver = '0.0.0.0' }
$info = Join-Path ([IO.Path]::GetTempPath()) ("gamehub-info-" + [Guid]::NewGuid().ToString('N') + ".cs")
[IO.File]::WriteAllText($info, @"
using System.Reflection;
[assembly: AssemblyTitle("Game Hub Setup")]
[assembly: AssemblyProduct("Game Hub")]
[assembly: AssemblyDescription("Installiert Game Hub fuer den angemeldeten Benutzer")]
[assembly: AssemblyCompany("DtheG-Code")]
[assembly: AssemblyCopyright("Quelltext: github.com/DtheG-Code/GameHub")]
[assembly: AssemblyFileVersion("$ver")]
[assembly: AssemblyInformationalVersion("$ver")]
"@, (New-Object Text.UTF8Encoding($false)))
try {
  $define = if ($Shot) { '/define:SHOT' } else { '/define:RELEASE' }
  & $csc /nologo /target:winexe /platform:x64 /optimize+ /langversion:latest /codepage:65001 $define `
    "/out:$Out" "/win32manifest:$PSScriptRoot\setup.manifest" "/win32icon:$ico" `
    "/resource:$Zip,pkg.zip" "/resource:$sig,pkg.sig" "/resource:$keyFile,pkg.key" "/resource:$ico,app.ico" `
    /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.IO.Compression.dll /r:Microsoft.CSharp.dll `
    "$PSScriptRoot\Setup.cs" $info
  if ($LASTEXITCODE -ne 0) { throw 'Kompilieren des Installationsprogramms fehlgeschlagen.' }
} finally { Remove-Item $keyFile, $info -Force -ErrorAction SilentlyContinue }
Write-Output ("Installationsprogramm: {0} ({1:N1} MB)" -f $Out, ((Get-Item $Out).Length / 1MB))
