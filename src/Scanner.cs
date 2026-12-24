using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace GameHub
{
    // Kleinbuchstaben, weil die Felder so als JSON in der Oberflaeche landen.
    public class Game
    {
        public string id;
        public string name;
        public string source;  // Steam, Xbox, Epic, Ubisoft, Battle.net, GOG, EA, Rockstar, Riot, Lokal, Manuell
        public string target;  // Adresse des Launchers oder Programmdatei
        public string args;
        public string art;     // Cover (hochkant) oder quadratisches Logo
        public string hero;    // grosses Titelbild
        public string logo;    // freigestellter Schriftzug
        public string icon;    // Programmsymbol, wenn es kein Cover gibt
        public bool wide;
        public string dir;     // Installationsordner
        public string alt;     // zweiter Ordner, aus dem das Spiel laufen kann (Xbox-App)
        public string exe;     // Programmdatei, soweit bekannt
        public string store;   // Shopseite
        public long size;      // Bytes, 0 = noch nicht bekannt
        public long added;     // Installationszeit, Millisekunden seit 1970
        public bool owned;     // gehoert dir, ist aber nicht installiert: target oeffnet dann die Installation
        public long play;      // Spielzeit laut Launcher, Sekunden
        public long last;      // zuletzt gespielt laut Launcher, Millisekunden seit 1970
    }

    public static class Scanner
    {
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

        // Schnelle Quellen: was die Launcher selbst ueber ihre Spiele wissen.
        public static List<Game> ScanLaunchers(string artDir, List<Game> manual)
        {
            Directory.CreateDirectory(artDir);
            var all = new List<Game>();
            foreach (var scan in new Func<List<Game>>[] { Steam, Epic, EpicNew, Ubisoft, Gog, () => Xbox(artDir), Uninstall, () => manual ?? new List<Game>() })
            {
                try { foreach (var g in scan()) Add(all, g); }
                catch (Exception ex) { Trace.WriteLine(ex); } // eine kaputte Quelle darf die anderen nicht blockieren
            }
            return Finish(all, artDir);
        }

        public static List<Game> ScanManual(string artDir, List<Game> manual)
        {
            Directory.CreateDirectory(artDir);
            var all = new List<Game>();
            foreach (var g in manual ?? new List<Game>()) Add(all, g);
            return Finish(all, artDir);
        }

        // Gruendliche Suche: alle Festplatten nach Spielen durchsehen, die kein Launcher gemeldet hat.
        public static List<Game> ScanDrives(List<Game> known, IEnumerable<string> extraFolders, string artDir, Func<bool> stop)
        {
            var all = new List<Game>(known);
            try { foreach (var g in new DriveSearch(all, stop).Run(extraFolders)) Add(all, g); }
            catch (Exception ex) { Trace.WriteLine(ex); }
            return Finish(all, artDir);
        }

        static List<Game> Finish(List<Game> all, string artDir)
        {
            foreach (var g in all)
            {
                if (g.dir != null && g.added == 0) try { g.added = (long)(Directory.GetCreationTimeUtc(g.dir) - new DateTime(1970, 1, 1)).TotalMilliseconds; } catch (Exception) { }
                // Ohne Cover: das Symbol des Programms zeigen
                if (g.art == null && g.icon == null)
                {
                    var from = g.exe != null && File.Exists(g.exe) ? g.exe : null;
                    if (from == null) continue;
                    var file = "ico-" + Hash(from.ToLowerInvariant()) + ".png";
                    if (Shell.SaveIconPng(from, Path.Combine(artDir, file), 256)) g.icon = "https://art.example/" + file;
                }
            }
            return all.OrderBy(g => g.name, StringComparer.CurrentCultureIgnoreCase).ToList();
        }

        // ---- Doppelte vermeiden: zwei Eintraege im selben Ordner sind dasselbe Spiel ----

        public static string Norm(string dir)
        {
            if (string.IsNullOrEmpty(dir)) return null;
            try { return Path.GetFullPath(dir.Replace('/', '\\')).TrimEnd('\\').ToLowerInvariant(); }
            catch (Exception) { return null; }
        }

        static bool Inside(string a, string b) { return a == b || a.StartsWith(b + "\\"); }

        static void Add(List<Game> all, Game g)
        {
            if (g == null || string.IsNullOrWhiteSpace(g.name) || all.Any(x => x.id == g.id)) return;
            var d = Norm(g.dir);
            g.dir = d == null ? null : Path.GetFullPath(g.dir.Replace('/', '\\')).TrimEnd('\\');
            if (d != null && all.Any(x => { var o = Norm(x.dir); return o != null && (Inside(d, o) || Inside(o, d)); })) return;
            all.Add(g);
        }

        // ---- Steam --------------------------------------------------------

        static string SteamPath()
        {
            var p = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) as string;
            return p == null ? null : p.Replace('/', '\\');
        }

        public static string SteamRoot() { return SteamPath(); }

        // Alle Ordner, in denen Steam Spiele ablegt
        public static List<string> SteamLibraries()
        {
            var steam = SteamPath();
            var libs = new List<string>();
            if (steam == null) return libs;
            libs.Add(steam);
            var vdf = Path.Combine(steam, "steamapps", "libraryfolders.vdf");
            if (File.Exists(vdf))
                foreach (Match m in Regex.Matches(File.ReadAllText(vdf), "\"path\"\\s+\"([^\"]+)\""))
                {
                    var p = m.Groups[1].Value.Replace("\\\\", "\\");
                    if (!libs.Any(x => string.Equals(x, p, StringComparison.OrdinalIgnoreCase))) libs.Add(p);
                }
            return libs;
        }

        public static string SteamArtFolder()
        {
            var s = SteamPath();
            if (s == null) return null;
            var p = Path.Combine(s, "appcache", "librarycache");
            return Directory.Exists(p) ? p : null;
        }

        static string Vdf(string text, string key)
        {
            var m = Regex.Match(text, "\"" + Regex.Escape(key) + "\"\\s+\"((?:[^\"\\\\]|\\\\.)*)\"", RegexOptions.IgnoreCase);
            return m.Success ? Regex.Unescape(m.Groups[1].Value) : null;
        }

        static List<Game> Steam()
        {
            var res = new List<Game>();
            var steam = SteamPath();
            if (steam == null) return res;
            var libs = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { steam };
            var vdf = Path.Combine(steam, "steamapps", "libraryfolders.vdf");
            if (File.Exists(vdf))
                foreach (Match m in Regex.Matches(File.ReadAllText(vdf), "\"path\"\\s+\"([^\"]+)\""))
                    libs.Add(m.Groups[1].Value.Replace("\\\\", "\\"));

            var artRoot = SteamArtFolder();
            var seen = new HashSet<string>();
            foreach (var lib in libs)
            {
                var dir = Path.Combine(lib, "steamapps");
                if (!Directory.Exists(dir)) continue;
                foreach (var f in Directory.GetFiles(dir, "appmanifest_*.acf"))
                {
                    var t = File.ReadAllText(f, Encoding.UTF8);
                    var id = Vdf(t, "appid");
                    var name = Vdf(t, "name");
                    if (id == null || name == null || !seen.Add(id)) continue;
                    if (id == "228980" || Regex.IsMatch(name, @"^(Proton|Steam Linux Runtime|Steamworks)")) continue;
                    var g = new Game { id = "steam-" + id, name = name, source = "Steam", target = "steam://rungameid/" + id, store = "https://store.steampowered.com/app/" + id };
                    var inst = Vdf(t, "installdir");
                    if (inst != null && Directory.Exists(Path.Combine(dir, "common", inst))) g.dir = Path.Combine(dir, "common", inst);
                    long size;
                    if (long.TryParse(Vdf(t, "SizeOnDisk"), out size)) g.size = size;
                    SteamArt(artRoot, id, g);
                    res.Add(g);
                }
            }
            return res;
        }

        // Steam legt die Bilder je nach Version direkt im Ordner des Spiels oder in Unterordnern ab.
        public static void SteamArt(string root, string id, Game g)
        {
            if (root == null) return;
            var dir = Path.Combine(root, id);
            var files = Directory.Exists(dir) ? Directory.GetFiles(dir, "*", SearchOption.AllDirectories) : new string[0];
            Func<string, string> find = start =>
            {
                var hit = files.FirstOrDefault(f => Path.GetFileName(f).StartsWith(start, StringComparison.OrdinalIgnoreCase));
                return hit == null ? null : "https://steamart.example/" + hit.Substring(root.Length + 1).Replace('\\', '/');
            };
            g.art = find("library_600x900") ?? find("library_capsule");
            if (g.art == null && File.Exists(Path.Combine(root, id + "_library_600x900.jpg")))
                g.art = "https://steamart.example/" + id + "_library_600x900.jpg";
            g.hero = find("library_hero.");
            g.logo = find("logo.");
        }

        // ---- Epic ---------------------------------------------------------

        static List<Game> Epic()
        {
            var res = new List<Game>();
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Epic\EpicGamesLauncher\Data\Manifests");
            if (!Directory.Exists(dir)) return res;
            foreach (var f in Directory.GetFiles(dir, "*.item"))
            {
                var m = Json.DeserializeObject(File.ReadAllText(f, Encoding.UTF8)) as Dictionary<string, object>;
                if (m == null) continue;
                Func<string, string> s = k => { object v; return m.TryGetValue(k, out v) ? v as string : null; };
                var app = s("AppName");
                if (app == null || s("DisplayName") == null || string.IsNullOrEmpty(s("LaunchExecutable"))) continue;
                var key = Uri.EscapeDataString(s("CatalogNamespace") + ":" + s("CatalogItemId") + ":" + app);
                var g = new Game { id = "epic-" + app, name = s("DisplayName"), source = "Epic", target = "com.epicgames.launcher://apps/" + key + "?action=launch&silent=true" };
                // Der Launcher behaelt Eintraege von Spielen, deren Ordner laengst geloescht ist
                var loc = s("InstallLocation");
                if (loc == null || !Directory.Exists(loc)) continue;
                g.dir = loc;
                var exe = Path.Combine(loc, s("LaunchExecutable").Replace('/', '\\'));
                if (File.Exists(exe)) g.exe = exe;
                object sz;
                if (m.TryGetValue("InstallSize", out sz) && sz != null) try { g.size = Convert.ToInt64(sz); } catch (Exception) { }
                res.Add(g);
            }
            return res;
        }

        // Neuer Epic Games Launcher: fertig installierte Spiele aus seiner Liste, Namen und Bilder aus seinem Katalog
        static List<Game> EpicNew()
        {
            var res = new List<Game>();
            var installs = EpicV2.Installs().Where(i => i.Complete).ToList();
            if (installs.Count == 0) return res;
            var cat = EpicV2.Catalog();
            foreach (var i in installs)
            {
                var g = new Game { id = "epic-" + i.App, name = EpicV2.Title(cat, i.Item) ?? Path.GetFileName(i.Dir.TrimEnd('\\')), source = "Epic", dir = i.Dir,
                    target = "com.epicgames.launcher://apps/" + EpicV2.Key(i) + "?action=launch&silent=true",
                    art = EpicV2.Image(cat, i.Item, "DieselGameBoxTall"), hero = EpicV2.Image(cat, i.Item, "DieselGameBox", "DieselGameBoxWide") };
                if (!string.IsNullOrEmpty(i.Exe)) { var exe = Path.Combine(i.Dir, i.Exe.Replace('/', '\\')); if (File.Exists(exe)) g.exe = exe; }
                res.Add(g);
            }
            return res;
        }

        // ---- Ubisoft Connect ----------------------------------------------

        static List<Game> Ubisoft()
        {
            var res = new List<Game>();
            using (var root = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry32))
            using (var k = root.OpenSubKey(@"SOFTWARE\Ubisoft\Launcher\Installs"))
            {
                if (k == null) return res;
                foreach (var id in k.GetSubKeyNames())
                    using (var g = k.OpenSubKey(id))
                    {
                        var dir = (g.GetValue("InstallDir") as string ?? "").Replace('/', '\\').TrimEnd('\\');
                        if (dir.Length == 0 || !Directory.Exists(dir)) continue;
                        string name = null;
                        using (var u = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Uplay Install " + id))
                            if (u != null) name = u.GetValue("DisplayName") as string;
                        res.Add(new Game { id = "ubisoft-" + id, name = name ?? Path.GetFileName(dir), source = "Ubisoft", target = "uplay://launch/" + id + "/0", dir = dir, exe = DriveSearch.MainExe(dir, 3) });
                    }
            }
            return res;
        }

        // ---- GOG ----------------------------------------------------------

        static List<Game> Gog()
        {
            var res = new List<Game>();
            using (var root = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry32))
            using (var k = root.OpenSubKey(@"SOFTWARE\GOG.com\Games"))
            {
                if (k == null) return res;
                foreach (var id in k.GetSubKeyNames())
                    using (var g = k.OpenSubKey(id))
                    {
                        var dir = g.GetValue("path") as string;
                        var exe = g.GetValue("exe") as string;
                        var name = g.GetValue("gameName") as string;
                        if (dir == null || exe == null || name == null || !File.Exists(exe)) continue;
                        if (!string.IsNullOrEmpty(g.GetValue("dependsOn") as string)) continue; // Erweiterungen
                        res.Add(new Game { id = "gog-" + id, name = name, source = "GOG", target = exe, args = g.GetValue("launchParam") as string, dir = dir, exe = exe, store = "https://www.gog.com/de/games?query=" + Uri.EscapeDataString(name) });
                    }
            }
            return res;
        }

        // ---- Installierte Programme bekannter Spielehersteller -------------

        static readonly Regex GamePublisher = new Regex(@"Blizzard|Electronic Arts|Rockstar Games|Riot Games|Roblox|Mojang|Wargaming|Gaijin|miHoYo|HoYoverse|COGNOSPHERE|Kuro ?Games|NetEase|Digital Extremes|Grinding Gear|Jagex|CCP|Innersloth|Bethesda|Square Enix|SEGA|Capcom|BANDAI|2K|Activision|Ubisoft|CD PROJEKT|Paradox|Krafton|Nexon|Pearl Abyss|Smilegate|Amazon Games|Bungie|Hi-Rez|Behaviour|Re-Logic|Mihoyo|Garena|Tencent|Level Infinite", RegexOptions.IgnoreCase);
        static readonly Regex NotAGame = new Regex(@"launcher|battle\.net|connect|uninstall|redistributable|prerequisite|studio|service|helper|anti-?cheat|vanguard|sdk|runtime|driver|overlay|client|update|tools?\b|editor|benchmark|EA app|origin\b|social club|loading ?bay", RegexOptions.IgnoreCase);

        static List<Game> Uninstall()
        {
            var res = new List<Game>();
            var views = new[] { new { hive = RegistryHive.LocalMachine, view = RegistryView.Registry64 }, new { hive = RegistryHive.LocalMachine, view = RegistryView.Registry32 }, new { hive = RegistryHive.CurrentUser, view = RegistryView.Default } };
            foreach (var v in views)
                using (var root = RegistryKey.OpenBaseKey(v.hive, v.view))
                using (var k = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"))
                {
                    if (k == null) continue;
                    foreach (var sub in k.GetSubKeyNames())
                        using (var e = k.OpenSubKey(sub))
                        {
                            var name = (e.GetValue("DisplayName") as string ?? "").Trim();
                            var pub = e.GetValue("Publisher") as string ?? "";
                            var un = e.GetValue("UninstallString") as string ?? "";
                            var dir = (e.GetValue("InstallLocation") as string ?? "").Replace('/', '\\').Trim('"', ' ').TrimEnd('\\');
                            var blizz = un.IndexOf("Blizzard Uninstaller", StringComparison.OrdinalIgnoreCase) >= 0;
                            if (name.Length == 0 || dir.Length < 4 || !Directory.Exists(dir)) continue;
                            if (!blizz && !GamePublisher.IsMatch(pub)) continue;
                            if (NotAGame.IsMatch(name) || Regex.IsMatch(sub, @"^Steam App ")) continue;
                            if (dir.IndexOf("\\steamapps\\", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                            var exe = DriveSearch.MainExe(dir, 3);
                            if (exe == null) continue;
                            name = Regex.Replace(name, @"\s+for\s+\S+\s*$", "");  // "Roblox Player for <Nutzer>"
                            var source = blizz || pub.StartsWith("Blizzard") ? "Battle.net" : pub.StartsWith("Electronic Arts") ? "EA" : pub.StartsWith("Rockstar") ? "Rockstar" : pub.StartsWith("Riot") ? "Riot" : "Lokal";
                            res.Add(new Game { id = "inst-" + Hash(Norm(dir)), name = name, source = source, target = DriveSearch.StartExe(dir, exe), dir = dir, exe = exe });
                        }
                }
            return res;
        }

        // ---- Xbox-App -----------------------------------------------------

        // Spiele haben eine MicrosoftGame.config mit Executable und einen Programmeintrag im Manifest; DLC-Pakete nicht.
        const string XboxScript = @"
$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$out=foreach($p in Get-AppxPackage){
  if($p.IsFramework -or -not $p.InstallLocation){continue}
  $c=Join-Path $p.InstallLocation 'MicrosoftGame.config'
  if(-not (Test-Path -LiteralPath $c)){continue}
  [xml]$g=Get-Content -LiteralPath $c -Raw -Encoding UTF8
  if(-not $g.Game.ExecutableList.Executable){continue}
  $m=$p|Get-AppxPackageManifest
  $a=@($m.Package.Applications.Application)[0]
  if(-not $a){continue}
  $v=$g.Game.ShellVisuals
  $n=$v.DefaultDisplayName
  if(-not $n -or $n -like 'ms-resource*'){$n=$m.Package.Properties.DisplayName}
  if(-not $n -or $n -like 'ms-resource*'){$n=$p.Name.Split('.')[-1]}
  $l=$null
  foreach($k in $v.Square480x480Logo,$v.Square150x150Logo,$v.StoreLogo){ if($k){$q=Join-Path $p.InstallLocation $k; if(Test-Path -LiteralPath $q){$l=$q;break}} }
  $s=$null
  if($v.SplashScreenImage){$q=Join-Path $p.InstallLocation $v.SplashScreenImage; if(Test-Path -LiteralPath $q){$s=$q}}
  $d=(Get-Item -LiteralPath $p.InstallLocation).Target
  if($d){$d=@($d)[0]}else{$d=$p.InstallLocation}
  [pscustomobject]@{name=[string]$n;target=$p.PackageFamilyName+'!'+$a.Id;logo=$l;splash=$s;dir=[string]$d;store=[string]$g.Game.StoreId}
}
ConvertTo-Json -Compress -InputObject @($out)";

        static List<Game> Xbox(string artDir)
        {
            var psi = new ProcessStartInfo("powershell.exe",
                "-NoProfile -NonInteractive -EncodedCommand " + Convert.ToBase64String(Encoding.Unicode.GetBytes(XboxScript)))
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, StandardOutputEncoding = Encoding.UTF8
            };
            string text;
            using (var p = Process.Start(psi))
            {
                var read = p.StandardOutput.ReadToEndAsync();
                if (!p.WaitForExit(45000)) { p.Kill(); return new List<Game>(); }
                text = read.Result;
            }
            var res = new List<Game>();
            var arr = Json.DeserializeObject(text.Trim('\uFEFF', ' ', '\r', '\n')) as object[];
            if (arr == null) return res;
            // Die Spieldateien liegen im Xbox-Ordner des Laufwerks (z. B. I:\Xbox Games\<Spiel>\Content). Windows nennt
            // als Ort nur seinen geschuetzten Paketordner, deshalb hier ueber den Paketnamen zuordnen.
            var content = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var d in DriveInfo.GetDrives())
            {
                if (d.DriveType != DriveType.Fixed || !d.IsReady) continue;
                var root = DriveSearch.XboxRoot(d.Name);
                if (root == null || !Directory.Exists(Path.Combine(d.Name, root))) continue;
                foreach (var gd in Directory.GetDirectories(Path.Combine(d.Name, root)))
                    try
                    {
                        var mf = Path.Combine(gd, "Content", "appxmanifest.xml");
                        if (!File.Exists(mf)) continue;
                        var id = Regex.Match(File.ReadAllText(mf), "<Identity[^>]*\\sName=\"([^\"]+)\"");
                        if (id.Success) content[id.Groups[1].Value] = gd;
                    }
                    catch (Exception) { }
            }
            foreach (var o in arr.OfType<Dictionary<string, object>>())
            {
                var target = o["target"] as string;
                var g = new Game { id = "xbox-" + target, name = o["name"] as string, source = "Xbox", target = target, wide = true };
                g.art = CopyArt(o["logo"] as string, artDir, Hash(target));
                g.hero = CopyArt(o["splash"] as string, artDir, Hash(target) + "-hero");
                var pkg = o.ContainsKey("dir") ? o["dir"] as string : null;
                string real;
                if (content.TryGetValue(target.Split('_')[0], out real)) { g.dir = real; g.alt = pkg; }
                else if (!string.IsNullOrEmpty(pkg)) g.dir = pkg;
                var store = o.ContainsKey("store") ? o["store"] as string : null;
                if (!string.IsNullOrEmpty(store)) g.store = "ms-windows-store://pdp/?ProductId=" + store;
                res.Add(g);
            }
            return res;
        }

        // Die Oberflaeche darf den geschuetzten App-Ordner nicht lesen, deshalb eine Kopie im Datenordner.
        public static string CopyArt(string src, string artDir, string name)
        {
            if (src == null) return null;
            try
            {
                var file = name + Path.GetExtension(src).ToLowerInvariant();
                var dst = Path.Combine(artDir, file);
                if (!File.Exists(dst) || new FileInfo(dst).Length != new FileInfo(src).Length) File.Copy(src, dst, true);
                return "https://art.example/" + file;
            }
            catch (Exception) { return null; } // ohne Bild zeigt die Oberflaeche eine Textkachel
        }

        public static string Hash(string s)
        {
            using (var h = SHA256.Create())
                return BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(s ?? "")), 0, 8).Replace("-", "").ToLowerInvariant();
        }
    }

    // Durchsucht Festplatten nach Spielen ohne Launcher. Erkennt sie an dem, was Spiele in ihrem Ordner mitbringen:
    // die Bausteine der gaengigen Spiel-Engines und Shop-Anbindungen.
    class DriveSearch
    {
        readonly List<string> known = new List<string>();
        readonly List<Game> found = new List<Game>();
        readonly Func<bool> stop;
        readonly Stopwatch clock = Stopwatch.StartNew();
        int visited;
        const int MaxDirs = 120000, MaxMs = 40000;

        static readonly Regex SkipDir = new Regex(@"^(\$.*|\..*|Windows(\.old)?|ProgramData|Users|Benutzer|System Volume Information|Recovery|PerfLogs|Config\.Msi|MSOCache|WpSystem|WindowsApps|ModifiableWindowsApps|inetpub|OneDriveTemp|ESD|Dokumente und Einstellungen|Documents and Settings|Programme|node_modules|__pycache__|Common Files|Windows .*|Microsoft(?! (Games|Studios)).*|MSBuild|Internet Explorer|dotnet|Reference Assemblies|NVIDIA.*|AMD|Intel|Realtek|Hyper-V|Package Cache|Temp|tmp|Backup.*|Logs?|Cache|GameSave|steamapps|Epic Online Services|DirectXRedist|_CommonRedist|Redist(ributables?)?|.*Launcher|Battle\.net|GOG Galaxy|EA Desktop|Origin|Riot Client|Social Club|LoadingBay|Engine)$", RegexOptions.IgnoreCase);
        static readonly Regex GamesFolder = new Regex(@"(^|[^a-z])(games?|spiele|gaming)([^a-z]|$)", RegexOptions.IgnoreCase);
        static readonly Regex NotGameDir = new Regex(@"launcher|redist|prerequisite|online services|^ue_|sdk|editor|^tools?$|uninstall|^common$|^data$|^mods?$", RegexOptions.IgnoreCase);
        static readonly Regex NotGameExe = new Regex(@"^(unins|uninstall|setup|install|vc_?redist|vcredist|dxsetup|dxwebsetup|dotnet|crash|bugsplat|bugreport|report|notification_helper|cef|qtwebengineprocess|unitycrashhandler|ue4prereq|ueprereq|easyanticheat|eac|beservice|battleye|start_protected|activation|touchup|cleanup|updat|patcher|helper|7z|ffmpeg|python|oalinst|physx|redist|benchmark|diagnos|errorreport|sender|subprocess|elevat|blizzard(error|browser)|d3d|vulkan|createdump|wow_helper|handler)|crash|report|uninst|installer|helper|bootstrap|prereq|server\b", RegexOptions.IgnoreCase);
        static readonly Regex GenericDir = new Regex(@"^(bin|bin64|bin32|x64|x86|win64|win32|binaries|game|retail|shipping|release|build|windows|pc|system|client|_retail_|live)$", RegexOptions.IgnoreCase);
        static readonly string[] Markers = { "steam_api64.dll", "steam_api.dll", "eossdk-win64-shipping.dll", "galaxy64.dll", "galaxy.dll", "bink2w64.dll", "binkw64.dll", "binkw32.dll", "gameassembly.dll", ".build.info", "oo2core_9_win64.dll", "oo2core_8_win64.dll", "oo2core_7_win64.dll" };

        public DriveSearch(List<Game> all, Func<bool> stop)
        {
            this.stop = stop ?? (() => false);
            foreach (var g in all) { var d = Scanner.Norm(g.dir); if (d != null) known.Add(d); }
        }

        bool Over { get { return visited > MaxDirs || clock.ElapsedMilliseconds > MaxMs || stop(); } }
        bool IsKnown(string dir) { var d = Scanner.Norm(dir); return d == null || known.Any(k => d == k || d.StartsWith(k + "\\")); }
        bool HoldsKnown(string dir) { var d = Scanner.Norm(dir); return d != null && known.Any(k => k.StartsWith(d + "\\")); }

        public List<Game> Run(IEnumerable<string> extra)
        {
            // Ordner, die du selbst angegeben hast, zuerst und tiefer
            foreach (var f in extra ?? new string[0]) if (Directory.Exists(f)) Walk(f, 0, 6, true);
            foreach (var d in DriveInfo.GetDrives())
            {
                if (d.DriveType != DriveType.Fixed || !d.IsReady) continue;
                var xbox = XboxRoot(d.Name);
                foreach (var top in Dirs(d.Name))
                {
                    var name = Path.GetFileName(top);
                    if (xbox != null && string.Equals(name, xbox, StringComparison.OrdinalIgnoreCase)) continue; // Spiele der Xbox-App kommen aus der Xbox-App
                    if (name.Equals("Program Files", StringComparison.OrdinalIgnoreCase) || name.Equals("Program Files (x86)", StringComparison.OrdinalIgnoreCase)) { foreach (var sub in Dirs(top)) Walk(sub, 1, 4, false); continue; }
                    Walk(top, 0, 5, false);
                }
            }
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            foreach (var sub in new[] { "Desktop", "Downloads", "Documents", "Games", @"AppData\Local\Programs" })
                Walk(Path.Combine(home, sub), 1, 4, sub == "Games");
            return found;
        }

        // Die Xbox-App vermerkt ihren Spieleordner in einer Datei im Laufwerksstamm.
        public static string XboxRoot(string drive)
        {
            try
            {
                var f = Path.Combine(drive, ".GamingRoot");
                if (!File.Exists(f)) return null;
                var b = File.ReadAllBytes(f);
                return b.Length > 8 ? Encoding.Unicode.GetString(b, 8, b.Length - 8).Trim('\0', '\\', ' ') : null;
            }
            catch (Exception) { return null; }
        }

        static IEnumerable<string> Dirs(string dir)
        {
            string[] list;
            try { list = Directory.GetDirectories(dir); } catch (Exception) { yield break; }
            foreach (var d in list)
            {
                FileAttributes a;
                try { a = File.GetAttributes(d); } catch (Exception) { continue; }
                if ((a & FileAttributes.ReparsePoint) != 0) continue; // Verweise fuehren im Kreis oder auf andere Laufwerke
                yield return d;
            }
        }

        void Walk(string dir, int depth, int max, bool gamesParent)
        {
            if (Over || !Directory.Exists(dir)) return;
            var name = Path.GetFileName(dir.TrimEnd('\\'));
            if (SkipDir.IsMatch(name) || IsKnown(dir)) return;
            if (Directory.Exists(Path.Combine(dir, "steamapps"))) return;   // Steam selbst oder eine Steam-Bibliothek: deren Spiele meldet Steam
            visited++;
            var g = Detect(dir, name, gamesParent && !HoldsKnown(dir));
            if (g != null) { found.Add(g); known.Add(Scanner.Norm(g.dir)); return; }
            if (depth >= max) return;
            var isGames = depth <= 1 && GamesFolder.IsMatch(name);
            foreach (var sub in Dirs(dir)) Walk(sub, depth + 1, max, isGames);
        }

        Game Detect(string dir, string name, bool candidate)
        {
            string[] files, subs;
            try { files = Directory.GetFiles(dir); subs = Directory.GetDirectories(dir); } catch (Exception) { return null; }
            var exes = files.Where(f => f.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && !NotGameExe.IsMatch(Path.GetFileNameWithoutExtension(f))).ToList();
            var names = new HashSet<string>(files.Select(f => Path.GetFileName(f).ToLowerInvariant()));
            var subNames = new HashSet<string>(subs.Select(s => Path.GetFileName(s)), StringComparer.OrdinalIgnoreCase);
            string exe = null, source = "Lokal";

            // Unity: Spiel.exe neben Spiel_Data
            exe = exes.FirstOrDefault(e => subNames.Contains(Path.GetFileNameWithoutExtension(e) + "_Data"));
            // Unreal: Engine-Ordner neben einem Projektordner mit Spielinhalt
            if (exe == null && exes.Count > 0 && subNames.Contains("Engine") && subs.Any(s => Directory.Exists(Path.Combine(s, "Content", "Paks")) || Directory.Exists(Path.Combine(s, "Binaries", "Win64"))))
                exe = Biggest(exes, name);
            // Bausteine, die fast nur Spiele mitbringen
            if (exe == null && exes.Count > 0 && Markers.Any(names.Contains)) exe = Biggest(exes, name);
            // Unterordner eines Ordners, der "Games" oder "Spiele" heisst: ein Programm darin genuegt
            if (exe == null && candidate && !NotGameDir.IsMatch(name))
            {
                exe = Biggest(exes.Where(e => new FileInfo(e).Length > 2 * 1024 * 1024).ToList(), name) ?? MainExe(dir, 3);
                if (exe != null && new FileInfo(exe).Length < 2 * 1024 * 1024) exe = null;
            }
            if (exe == null) return null;

            // Spielordner und Name: aus technischen Unterordnern (bin, x64, ...) nach oben gehen
            var root = dir;
            while (GenericDir.IsMatch(Path.GetFileName(root)) && Path.GetDirectoryName(root) != null && Path.GetDirectoryName(root).Length > 3) root = Path.GetDirectoryName(root);
            if (NotGameDir.IsMatch(Path.GetFileName(root)) || IsKnown(root) || HoldsKnown(root)) return null;
            if (File.Exists(Path.Combine(root, ".build.info")) || Directory.Exists(Path.Combine(root, ".battle.net"))) source = "Battle.net";
            else if (Directory.GetFiles(root, "goggame-*.info").Length > 0) source = "GOG";
            return new Game { id = "local-" + Scanner.Hash(Scanner.Norm(root)), name = Pretty(Path.GetFileName(root)), source = source, target = StartExe(root, exe), dir = root, exe = exe };
        }

        // Manche Spiele starten ueber ein eigenes kleines Startprogramm ("<Name> Launcher.exe") richtig.
        public static string StartExe(string root, string exe)
        {
            try
            {
                if (!File.Exists(Path.Combine(root, ".build.info")) && !Directory.Exists(Path.Combine(root, ".battle.net")) && !File.Exists(Path.Combine(root, ".product.db"))) return exe;
                return Directory.GetFiles(root, "*Launcher.exe").FirstOrDefault(f => !NotGameExe.IsMatch(Path.GetFileNameWithoutExtension(f))) ?? exe;
            }
            catch (Exception) { return exe; }
        }

        static string Key(string s) { return Regex.Replace(s.ToLowerInvariant(), "[^a-z0-9]", ""); }

        static string Biggest(List<string> exes, string folder)
        {
            if (exes.Count == 0) return null;
            var key = Key(folder);
            var byName = exes.Where(e => { var k = Key(Path.GetFileNameWithoutExtension(e)); return k.Length > 2 && (key.Contains(k) || k.Contains(key)); }).ToList();
            var pick = byName.Count > 0 ? byName : exes;
            return pick.OrderByDescending(e => { try { return new FileInfo(e).Length; } catch (Exception) { return 0L; } }).First();
        }

        // Hauptprogramm eines Spielordners: bevorzugt das, das wie der Ordner heisst, sonst das groesste.
        public static string MainExe(string dir, int depth)
        {
            var all = new List<string>();
            Action<string, int> walk = null;
            walk = (d, n) =>
            {
                try
                {
                    all.AddRange(Directory.GetFiles(d, "*.exe").Where(f => !NotGameExe.IsMatch(Path.GetFileNameWithoutExtension(f))));
                    if (n < depth && all.Count < 400) foreach (var s in Directory.GetDirectories(d)) if (!Regex.IsMatch(Path.GetFileName(s), @"^(_CommonRedist|Redist|DirectX|Support|Engine|Tools|EasyAntiCheat|BattlEye|Installer|__Installer|Logs?)$", RegexOptions.IgnoreCase)) walk(s, n + 1);
                }
                catch (Exception) { }
            };
            walk(dir, 0);
            return Biggest(all, Path.GetFileName(dir.TrimEnd('\\')));
        }

        static string Pretty(string folder)
        {
            var s = Regex.Replace(folder.Replace('_', ' '), @"\s+", " ").Trim();
            if (s.Length > 4 && s == s.ToUpperInvariant() && Regex.IsMatch(s, "[A-Z]")) s = System.Globalization.CultureInfo.CurrentCulture.TextInfo.ToTitleCase(s.ToLowerInvariant());
            return s;
        }
    }
}
