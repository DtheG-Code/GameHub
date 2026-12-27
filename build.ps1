# Baut Game Hub nach .\app. Braucht nur die Visual Studio Build Tools, kein Download.
# Laeuft Game Hub gerade, wird das Programm unter neuem Namen daneben gelegt; die neue Fassung gilt ab dem naechsten Start.
# -Out <Ordner> baut in einen anderen Ordner (fuer Tests).
# -Version <Nummer> schreibt die Fassung nach version.txt (macht release.ps1; ohne Angabe bleibt die vorhandene).
param([string]$Out = 'app', [string]$Version = '')
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$app = if ([IO.Path]::IsPathRooted($Out)) { $Out } else { Join-Path $root $Out }
$exe = Join-Path $app 'GameHub.exe'
$running = @(Get-Process GameHub -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }).Count -gt 0
# Frueher hiess das Programm Spielzentrale. Verknuepfungen von damals (etwa an der Taskleiste) zeigen noch auf
# Spielzentrale.exe. Gibt es die Datei, liegt dort deshalb immer dasselbe Programm wie in GameHub.exe.
$oldExe = Join-Path $app 'Spielzentrale.exe'
$oldRunning = @(Get-Process Spielzentrale -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($app, [StringComparison]::OrdinalIgnoreCase) }).Count -gt 0

$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -property installationPath
if (-not $vs) { throw 'Visual Studio Build Tools wurden nicht gefunden.' }
$csc = Join-Path $vs 'MSBuild\Current\Bin\Roslyn\csc.exe'
$ide = Join-Path $vs 'Common7\IDE'
$lib = Join-Path $root 'lib'

# WebView2-Bibliothek einmalig aus den Build Tools uebernehmen (nur mit gueltiger Microsoft-Signatur).
New-Item -ItemType Directory -Force $lib, $app | Out-Null
$need = @{
  'Microsoft.Web.WebView2.Core.dll' = "$ide\PrivateAssemblies\Microsoft.Web.WebView2.Core.dll"
  'WebView2Loader.dll'              = "$ide\CommonExtensions\Microsoft\Markdown\runtimes\win-x64\native\WebView2Loader.dll"
}
foreach ($n in $need.Keys) {
  $dst = Join-Path $lib $n
  if (-not (Test-Path $dst)) {
    $sig = Get-AuthenticodeSignature $need[$n]
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw "Signatur von $n ist nicht gueltig." }
    Copy-Item $need[$n] $dst
  }
  $have = Join-Path $app $n
  if (-not (Test-Path $have) -or (Get-Item $have).Length -ne (Get-Item $dst).Length) { Copy-Item $dst $app -Force }
}

# App-Symbol zeichnen: abgerundetes Quadrat mit warmem Farbverlauf und Abspiel-Dreieck.
$ico = Join-Path $root 'src\app.ico'
if (-not (Test-Path $ico)) {
  Add-Type -AssemblyName System.Drawing
  $sizes = 256, 64, 48, 32, 24, 16
  $pngs = foreach ($s in $sizes) {
    $bmp = New-Object Drawing.Bitmap $s, $s
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'
    $w = [single]$s; $d = [single]($s * 0.48)
    $p = New-Object Drawing.Drawing2D.GraphicsPath
    $p.AddArc(0, 0, $d, $d, 180, 90); $p.AddArc($w - $d, 0, $d, $d, 270, 90)
    $p.AddArc($w - $d, $w - $d, $d, $d, 0, 90); $p.AddArc(0, $w - $d, $d, $d, 90, 90); $p.CloseFigure()
    $br = New-Object Drawing.Drawing2D.LinearGradientBrush (New-Object Drawing.PointF 0, 0), (New-Object Drawing.PointF $w, $w), ([Drawing.Color]::FromArgb(255, 190, 92)), ([Drawing.Color]::FromArgb(255, 112, 84))
    $g.FillPath($br, $p)
    $tri = [Drawing.PointF[]]@((New-Object Drawing.PointF ($w * .38), ($w * .27)), (New-Object Drawing.PointF ($w * .38), ($w * .73)), (New-Object Drawing.PointF ($w * .76), ($w * .5)))
    $g.FillPolygon((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(12, 14, 19))), $tri)
    $ms = New-Object IO.MemoryStream
    $bmp.Save($ms, [Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
    , $ms.ToArray()
  }
  $bw = New-Object IO.BinaryWriter ([IO.File]::Create($ico))
  $bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$sizes.Count)
  $off = 6 + 16 * $sizes.Count
  for ($i = 0; $i -lt $sizes.Count; $i++) {
    $b = [byte]($sizes[$i] % 256)
    $bw.Write($b); $bw.Write($b); $bw.Write([byte]0); $bw.Write([byte]0); $bw.Write([uint16]1); $bw.Write([uint16]32)
    $bw.Write([uint32]$pngs[$i].Length); $bw.Write([uint32]$off); $off += $pngs[$i].Length
  }
  foreach ($png in $pngs) { $bw.Write([byte[]]$png, 0, $png.Length) }
  $bw.Close()
}
# Das Programm selbst laesst sich nicht ersetzen, solange es laeuft.
$src = @(Get-ChildItem "$root\src" -Filter *.cs | ForEach-Object { $_.FullName })
$stale = -not (Test-Path $exe) -or @(Get-Item ($src + $ico) | Where-Object { $_.LastWriteTime -gt (Get-Item $exe).LastWriteTime }).Count -gt 0
if ($running -and $stale) {
  # Ein laufendes Programm laesst sich nicht ueberschreiben, aber umbenennen. Die laufende Sitzung
  # arbeitet mit der umbenannten Datei weiter, der naechste Start nimmt die neue.
  Rename-Item $exe ("GameHub.exe." + (Get-Date -Format 'HHmmss') + ".alt")
} elseif (-not $running -and -not $oldRunning) {
  Get-ChildItem $app -Filter '*.alt' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
}
if (-not $running -or $stale) {
  # Angaben zum Programm (Name, Fassung, Herkunft). Sie stehen in den Dateieigenschaften und im Task-Manager;
  # ein Programm ganz ohne solche Angaben stufen Virenscanner eher als verdaechtig ein.
  $verFile = Join-Path $app 'version.txt'
  $ver = if ($Version) { $Version } elseif (Test-Path $verFile) { ([IO.File]::ReadAllText($verFile)).Trim() } else { '0.0.0.0' }
  if ($ver -notmatch '^\d{1,5}(\.\d{1,5}){1,3}$') { $ver = '0.0.0.0' }
  $info = Join-Path ([IO.Path]::GetTempPath()) ("gamehub-info-" + [Guid]::NewGuid().ToString('N') + ".cs")
  [IO.File]::WriteAllText($info, @"
using System.Reflection;
[assembly: AssemblyTitle("Game Hub")]
[assembly: AssemblyProduct("Game Hub")]
[assembly: AssemblyDescription("Spielebibliothek, Hotbar und Xbox-Stream")]
[assembly: AssemblyCompany("DtheG-Code")]
[assembly: AssemblyCopyright("Quelltext: github.com/DtheG-Code/GameHub")]
[assembly: AssemblyFileVersion("$ver")]
[assembly: AssemblyInformationalVersion("$ver")]
"@, (New-Object Text.UTF8Encoding($false)))
  try {
    & $csc /nologo /target:winexe /platform:x64 /optimize+ /langversion:latest /codepage:65001 `
      "/out:$exe" "/win32manifest:$root\src\app.manifest" "/win32icon:$ico" `
      /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll `
      /r:System.Net.Http.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:Microsoft.CSharp.dll "/r:$lib\Microsoft.Web.WebView2.Core.dll" $src $info
    if ($LASTEXITCODE -ne 0) { throw 'Kompilieren fehlgeschlagen.' }
  } finally { Remove-Item $info -Force -ErrorAction SilentlyContinue }
}

if ((Test-Path $oldExe) -and (Get-FileHash $oldExe).Hash -ne (Get-FileHash $exe).Hash) {
  # Eine laufende Datei laesst sich nicht ueberschreiben, aber umbenennen
  if ($oldRunning) { Rename-Item $oldExe ("Spielzentrale.exe." + (Get-Date -Format 'HHmmss') + ".alt") }
  Copy-Item $exe $oldExe -Force
}

if ($Version) { [IO.File]::WriteAllText((Join-Path $app 'version.txt'), $Version) }
robocopy "$root\web" "$app\web" /MIR /NJH /NJS /NDL /NFL /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'Kopieren der Weboberflaeche fehlgeschlagen.' }
if ($running -or $oldRunning) { Write-Output 'Es laeuft noch eine Sitzung mit der alten Fassung. Die neue gilt ab dem naechsten Start.' }
else { Write-Output "Fertig: $exe" }
exit 0
