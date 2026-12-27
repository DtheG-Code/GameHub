# Baut eine neue Fassung von Game Hub, packt sie, unterschreibt das Paket und veroeffentlicht sie bei GitHub.
# Game Hub findet sie dann von selbst und spielt sie nach einem Klick ein.
#
#   .\release.ps1 -Notes "Was neu ist"            baut, unterschreibt und veroeffentlicht
#   .\release.ps1 -NoPublish                      nur bauen und unterschreiben (Paket liegt dann in .\dist)
#
# Der Schluessel zum Unterschreiben liegt im Schluesselspeicher von Windows auf diesem PC und laesst sich nicht auslesen.
# Nur Pakete mit seiner Unterschrift werden von Game Hub angenommen. Geht dieser PC verloren, braucht es einen neuen
# Schluessel; dann muss jede Installation einmal von Hand auf die neue Fassung gebracht werden.
param([string]$Version = '', [string]$Notes = '', [switch]$NoPublish)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$repo = 'DtheG-Code/GameHub'
$keyName = 'GameHub-Update-Signatur'
Add-Type -AssemblyName System.Core
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Schluessel holen oder einmalig anlegen (ECDSA P-256, nicht auslesbar)
if ([Security.Cryptography.CngKey]::Exists($keyName)) { $key = [Security.Cryptography.CngKey]::Open($keyName) }
else {
  $p = New-Object Security.Cryptography.CngKeyCreationParameters
  $p.ExportPolicy = [Security.Cryptography.CngExportPolicies]::None
  $p.KeyUsage = [Security.Cryptography.CngKeyUsages]::Signing
  $key = [Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::ECDsaP256, $keyName, $p)
  Write-Output "Neuer Schluessel zum Unterschreiben angelegt: $keyName"
}
$blob = $key.Export([Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob)
$head = [byte[]](0x30,0x59,0x30,0x13,0x06,0x07,0x2a,0x86,0x48,0xce,0x3d,0x02,0x01,0x06,0x08,0x2a,0x86,0x48,0xce,0x3d,0x03,0x01,0x07,0x03,0x42,0x00,0x04)
$spki = [Convert]::ToBase64String([byte[]]($head + $blob[8..71]))

# Der oeffentliche Teil gehoert ins Programm. Beim ersten Mal wird er eingetragen; steht dort ein anderer, wird abgebrochen.
$updFile = Join-Path $root 'src\Update.cs'
$text = [IO.File]::ReadAllText($updFile)
if (-not $text.Contains('PublicKey = "' + $spki + '"')) {
  if ($text.Contains('PublicKey = ""')) {
    [IO.File]::WriteAllText($updFile, $text.Replace('PublicKey = ""', 'PublicKey = "' + $spki + '"'), (New-Object Text.UTF8Encoding($false)))
    Write-Output 'Oeffentlicher Schluessel in src\Update.cs eingetragen.'
  } else { throw 'In src\Update.cs steht ein anderer oeffentlicher Schluessel als der dieses PCs. Pakete von hier wuerden von bestehenden Installationen abgelehnt.' }
}

if (-not $Version) { $d = Get-Date; $Version = '{0}.{1}.{2}.{3}' -f $d.Year, $d.Month, $d.Day, ($d.Hour * 100 + $d.Minute) }
if ($Version -notmatch '^\d+(\.\d+){1,3}$') { throw "Die Fassung '$Version' hat nicht die Form 2026.12.24.1" }

# Frisch bauen, in einen eigenen Ordner
$dist = Join-Path $root 'dist'
$out = Join-Path $dist "GameHub-$Version"
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force $out | Out-Null
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'build.ps1') -Out $out -Version $Version | Out-Null
if (-not (Test-Path (Join-Path $out 'GameHub.exe'))) { throw 'Der Bau hat kein Programm ergeben.' }
Get-ChildItem $out -Recurse -Include '*.alt', '*.alt-*', 'Spielzentrale.exe' | Remove-Item -Force

# Packen und unterschreiben (Unterschrift ueber die SHA-256-Pruefsumme des Pakets)
$zip = Join-Path $dist 'GameHub.zip'
Remove-Item $zip, "$zip.sig" -Force -ErrorAction SilentlyContinue
[IO.Compression.ZipFile]::CreateFromDirectory($out, $zip)
$sha = [Security.Cryptography.SHA256]::Create()
$fs = [IO.File]::OpenRead($zip); try { $hash = $sha.ComputeHash($fs) } finally { $fs.Close() }
$ec = New-Object Security.Cryptography.ECDsaCng $key
$sig = $ec.SignHash($hash)
if (-not $ec.VerifyHash($hash, $sig)) { throw 'Die eigene Unterschrift liess sich nicht pruefen.' }
[IO.File]::WriteAllText("$zip.sig", [Convert]::ToBase64String($sig))
Write-Output ("Paket: {0} ({1:N1} MB), Fassung {2}, unterschrieben." -f $zip, ((Get-Item $zip).Length / 1MB), $Version)

# Installationsprogramm zum Weitergeben: eine einzelne Datei, in der dasselbe unterschriebene Paket steckt
$setup = Join-Path $dist 'GameHub-Setup.exe'
Remove-Item $setup -Force -ErrorAction SilentlyContinue
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'setup\build-setup.ps1') -Zip $zip -Out $setup
if (-not (Test-Path $setup)) { throw 'Der Bau hat kein Installationsprogramm ergeben.' }

# Vor dem Veroeffentlichen prueft Windows Sicherheit Paket und Installationsprogramm (ohne etwas zu entfernen).
# Meldet es eine der Dateien, wird nichts veroeffentlicht: sonst bekaemen alle, die aktualisieren, einen Virenalarm.
$mp = Join-Path $env:ProgramFiles 'Windows Defender\MpCmdRun.exe'
if (Test-Path $mp) {
  foreach ($f in $zip, $setup) {
    $scan = (& $mp -Scan -ScanType 3 -File $f -DisableRemediation | Out-String)
    if ($LASTEXITCODE -eq 0 -and $scan -match 'found no threats') { Write-Output "Windows Sicherheit: $(Split-Path $f -Leaf) ohne Befund." }
    elseif ($LASTEXITCODE -eq 2 -or $scan -match 'Threat\s+:') {
      $name = if ($scan -match 'Threat\s+:\s+(\S+)') { $Matches[1] } else { 'unbekannt' }
      throw "Windows Sicherheit meldet $(Split-Path $f -Leaf) als $name. Nichts veroeffentlicht. Noch einmal bauen; bleibt der Befund, die Datei bei Microsoft als Fehlalarm einreichen."
    }
    else { Write-Warning "Windows Sicherheit konnte $(Split-Path $f -Leaf) nicht pruefen (Code $LASTEXITCODE)." }
  }
} else { Write-Warning 'Windows Sicherheit (MpCmdRun) nicht gefunden: Paket wurde nicht auf Virenalarm geprueft.' }

if ($NoPublish) { Write-Output 'Nicht veroeffentlicht (-NoPublish).'; exit 0 }
if (-not $Notes) { $Notes = "Game Hub $Version" }
& gh release create "v$Version" $zip "$zip.sig" $setup --repo $repo --title "Game Hub $Version" --notes $Notes
if ($LASTEXITCODE -ne 0) { throw 'Das Veroeffentlichen bei GitHub hat nicht geklappt.' }
Write-Output "Veroeffentlicht: https://github.com/$repo/releases/tag/v$Version"
