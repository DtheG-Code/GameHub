using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace GameHub
{
    using Dict = Dictionary<string, object>;

    // Spiele, die dir gehoeren, aber nicht installiert sind, und der Fortschritt laufender Downloads.
    // Steam und Epic fuehren ihre Bibliothek in lokalen Dateien; fuer Xbox gibt es lokal keine Besitzliste,
    // dort dient der oeffentliche Katalog des PC Game Pass.
    static class Owned
    {
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        public static string LastError;   // fuer das Protokoll

        // ---- Steam ----

        static string SteamUserDir()
        {
            var steam = Scanner.SteamRoot();
            if (steam == null || !Directory.Exists(Path.Combine(steam, "userdata"))) return null;
            // das zuletzt benutzte Konto
            return Directory.GetDirectories(Path.Combine(steam, "userdata"))
                .Where(d => File.Exists(Path.Combine(d, "config", "localconfig.vdf")))
                .OrderByDescending(d => File.GetLastWriteTimeUtc(Path.Combine(d, "config", "localconfig.vdf"))).FirstOrDefault();
        }

        // Steam zaehlt selbst mit: Spielzeit in Minuten und letzter Start je Spiel.
        public static Dictionary<string, long[]> SteamPlaytime()
        {
            var res = new Dictionary<string, long[]>();
            try
            {
                var dir = SteamUserDir();
                if (dir == null) return res;
                var text = File.ReadAllText(Path.Combine(dir, "config", "localconfig.vdf"));
                var at = Regex.Match(text, "\"apps\"\\s*\\{");
                if (!at.Success) return res;
                // Der Abschnitt "apps": je Nummer ein Block mit einfachen Wertepaaren (und vereinzelt Unterbloecken)
                foreach (Match m in Regex.Matches(text.Substring(at.Index, Math.Min(text.Length - at.Index, 600000)), "\"(\\d+)\"\\s*\\{([^{}]*(?:\\{[^{}]*\\}[^{}]*)*)\\}"))
                {
                    var body = m.Groups[2].Value;
                    var play = Regex.Match(body, "\"Playtime\"\\s+\"(\\d+)\"");
                    var last = Regex.Match(body, "\"LastPlayed\"\\s+\"(\\d+)\"");
                    if (!play.Success && !last.Success) continue;
                    res[m.Groups[1].Value] = new[] { play.Success ? long.Parse(play.Groups[1].Value) * 60 : 0, last.Success ? long.Parse(last.Groups[1].Value) * 1000 : 0 };
                }
            }
            catch (Exception) { }
            return res;
        }

        // Fuer alles in deiner Bibliothek legt Steam Bilder ab. Diese Ordner sind die Liste.
        public static List<string> SteamLibraryIds()
        {
            var root = Scanner.SteamArtFolder();
            if (root == null) return new List<string>();
            return Directory.GetDirectories(root).Select(Path.GetFileName).Where(n => Regex.IsMatch(n, "^\\d+$")).ToList();
        }

        // Namen und Art der Eintraege nachschlagen: oeffentliche Auskunft von Steam, ohne Anmeldung, 50 Nummern je Anfrage.
        public static async Task FetchSteamNames(List<string> ids, Dict names, HttpClient http, Action progress)
        {
            var todo = ids.Where(i => !names.ContainsKey(i)).ToList();
            for (int at = 0; at < todo.Count; at += 50)
            {
                var part = todo.Skip(at).Take(50).ToList();
                var url = "https://api.steampowered.com/ICommunityService/GetApps/v1/?" + string.Join("&", part.Select((id, i) => "appids%5B" + i + "%5D=" + id));
                try
                {
                    var res = Json.DeserializeObject(await http.GetStringAsync(url)) as Dict;
                    var apps = res == null || !res.ContainsKey("response") ? null : (res["response"] as Dict);
                    var list = apps != null && apps.ContainsKey("apps") ? apps["apps"] as IEnumerable : null;
                    var got = new HashSet<string>();
                    if (list != null)
                        foreach (var o in list.OfType<Dict>())
                        {
                            var id = Convert.ToString(o["appid"]);
                            got.Add(id);
                            names[id] = new Dict { { "n", o.ContainsKey("name") ? o["name"] as string : null }, { "t", o.ContainsKey("app_type") ? Convert.ToInt32(o["app_type"]) : 0 } };
                        }
                    foreach (var id in part) if (!got.Contains(id)) names[id] = new Dict { { "n", null }, { "t", 0 } };   // unbekannt: nicht erneut fragen
                }
                catch (Exception) { return; }   // kein Netz: beim naechsten Start weiter
                if (progress != null) progress();
            }
        }

        public static List<Game> Steam(HashSet<string> installed, Dict names, Dictionary<string, long[]> play)
        {
            var res = new List<Game>();
            var root = Scanner.SteamArtFolder();
            if (root == null) return res;
            foreach (var id in SteamLibraryIds())
            {
                object o;
                if (installed.Contains("steam-" + id) || !names.TryGetValue(id, out o) || !(o is Dict)) continue;
                var info = (Dict)o;
                var name = info.ContainsKey("n") ? info["n"] as string : null;
                // Art 1 = Spiel. Werkzeuge, Soundtracks, Demos und Zusatzinhalte bleiben draussen.
                if (string.IsNullOrEmpty(name) || Convert.ToInt32(info["t"]) != 1 || Regex.IsMatch(name, @"\b(Dedicated Server|Soundtrack|SDK|Playtest|Public Test|Benchmark)\b", RegexOptions.IgnoreCase)) continue;
                var g = new Game { id = "steam-" + id, name = name, source = "Steam", owned = true, target = "steam://install/" + id, store = "https://store.steampowered.com/app/" + id };
                Scanner.SteamArt(root, id, g);
                if (g.art == null) HashedArt(root, id, g, info);
                long[] p;
                if (play.TryGetValue(id, out p)) { g.play = p[0]; g.last = p[1]; }
                res.Add(g);
            }
            return res;
        }

        // Neuere Steam-Fassungen speichern die Bilder unter Pruefsummen statt sprechenden Namen: am Seitenverhaeltnis erkennen.
        static void HashedArt(string root, string id, Game g, Dict info)
        {
            if (info.ContainsKey("a")) { g.art = info["a"] as string; g.hero = info.ContainsKey("h") ? info["h"] as string : null; g.wide = info.ContainsKey("w") && info["w"] is bool && (bool)info["w"]; return; }
            string art = null, hero = null, header = null;
            try
            {
                foreach (var f in Directory.GetFiles(Path.Combine(root, id), "*.jpg", SearchOption.AllDirectories))
                {
                    var url = "https://steamart.example/" + f.Substring(root.Length + 1).Replace('\\', '/');
                    if (Path.GetFileName(f).Equals("header.jpg", StringComparison.OrdinalIgnoreCase)) { header = url; continue; }
                    using (var fs = File.OpenRead(f))
                    using (var im = Image.FromStream(fs, false, false))
                    {
                        double r = (double)im.Width / im.Height;
                        if (r < 0.8 && art == null) art = url; else if (r > 2.6 && hero == null) hero = url;
                    }
                }
            }
            catch (Exception) { }
            g.art = art ?? header; g.hero = hero ?? header; g.wide = art == null && header != null;
            info["a"] = g.art; info["h"] = g.hero; info["w"] = g.wide;
        }

        // ---- Epic ----

        // Der Epic-Launcher loescht seinen Katalog zeitweise, solange er laeuft. Deshalb merkt sich Game Hub die zuletzt
        // gelesene Liste und nimmt sie, wenn die Datei gerade fehlt.
        public static List<Game> Epic(HashSet<string> installed, string keepFile)
        {
            var all = EpicCatalog();
            try
            {
                if (all.Count > 0) File.WriteAllText(keepFile, Json.Serialize(all), new UTF8Encoding(false));
                else if (File.Exists(keepFile)) all = Json.Deserialize<List<Game>>(File.ReadAllText(keepFile, Encoding.UTF8)) ?? all;
            }
            catch (Exception) { }
            return all.Where(g => !installed.Contains(g.id)).ToList();
        }

        static List<Game> EpicCatalog()
        {
            var res = new List<Game>();
            var installed = new HashSet<string>();
            try
            {
                var file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Epic\EpicGamesLauncher\Data\Catalog\catcache.bin");
                IEnumerable<Dict> arr = null;
                if (File.Exists(file)) { var old = Json.DeserializeObject(Encoding.UTF8.GetString(Convert.FromBase64String(File.ReadAllText(file)))) as object[]; if (old != null) arr = old.OfType<Dict>(); }
                if (arr == null)
                {
                    // Neuer Launcher: Der Katalog nennt Namen und Bilder, die Bibliothek des Kontos sagt, was davon dir gehoert
                    var cat = EpicV2.Catalog();
                    if (cat.Count == 0) return res;
                    var mine = EpicV2.OwnedItems();
                    arr = cat.Where(kv => mine == null || mine.Contains(kv.Key)).Select(kv => kv.Value).ToList();
                }
                foreach (var it in arr)
                {
                    var cats = Items(it, "categories").OfType<Dict>().Select(c => c.ContainsKey("path") ? c["path"] as string : null).ToList();
                    if (!cats.Contains("games") || !cats.Contains("applications")) continue;
                    object main;
                    if (it.TryGetValue("mainGameItem", out main) && main is Dict && ((Dict)main).ContainsKey("id") && !string.IsNullOrEmpty(((Dict)main)["id"] as string)) continue;   // Zusatzinhalt
                    var rel = Items(it, "releaseInfo").OfType<Dict>().FirstOrDefault(r => Items(r, "platform").OfType<string>().Contains("Windows"));
                    var app = rel == null ? null : rel["appId"] as string;
                    var title = it.ContainsKey("title") ? it["title"] as string : null;
                    if (app == null || string.IsNullOrEmpty(title) || installed.Contains("epic-" + app)) continue;
                    var imgs = Items(it, "keyImages").OfType<Dict>().ToList();
                    Func<string, string> img = type => imgs.Where(i => (i["type"] as string) == type).Select(i => i["url"] as string).FirstOrDefault(u => u != null && u.StartsWith("https://"));
                    var key = Uri.EscapeDataString(it["namespace"] + ":" + it["id"] + ":" + app);
                    res.Add(new Game { id = "epic-" + app, name = title, source = "Epic", owned = true, target = "com.epicgames.launcher://apps/" + key + "?action=install",
                        art = img("DieselGameBoxTall"), hero = img("DieselGameBox") ?? img("DieselGameBoxWide") });
                }
            }
            catch (Exception ex) { LastError = "Epic: " + ex.Message; }
            return res.GroupBy(g => g.id).Select(x => x.First()).ToList();
        }

        static List<object> Items(Dict m, string key)
        {
            object v;
            if (m == null || !m.TryGetValue(key, out v) || v == null || v is string || !(v is IEnumerable)) return new List<object>();
            return ((IEnumerable)v).Cast<object>().ToList();
        }

        // ---- Ubisoft Connect ----

        // Welche Produkte dir gehoeren, legt Ubisoft Connect lokal ab, aber nur als Nummern. Die Namen kommen aus einer
        // mitgelieferten Liste; was dort fehlt (vor allem Zusatzinhalte), erscheint nicht.
        public static List<Game> Ubisoft(HashSet<string> installed, string namesFile)
        {
            var res = new List<Game>();
            try
            {
                var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Ubisoft Game Launcher\cache\ownership");
                if (!Directory.Exists(dir) || !File.Exists(namesFile)) return res;
                var names = new Dictionary<uint, string>();
                foreach (var line in File.ReadAllLines(namesFile, Encoding.UTF8))
                {
                    var p = line.Split('\t');
                    uint id;
                    if (p.Length == 2 && uint.TryParse(p[0], out id)) names[id] = p[1];
                }
                var ids = new HashSet<uint>();
                foreach (var f in Directory.GetFiles(dir).Where(x => Path.GetExtension(x) == ""))
                    foreach (var id in OwnershipIds(File.ReadAllBytes(f))) ids.Add(id);
                var seen = new HashSet<string>();
                foreach (var id in ids.OrderBy(x => x))
                {
                    string name;
                    if (!names.TryGetValue(id, out name) || installed.Contains("ubisoft-" + id)) continue;
                    // Fassungen fuer andere Shops und Regionen sind dasselbe Spiel
                    if (Regex.IsMatch(name, @"\((Steam|Epic|RU|JPN|CZ|PL|KR|CN|Asia|ROW|WW|EMEA|NCSA)[^)]*\)|\b(Beta|Demo|Trial|PTS|Test Server|Technical Test)\b", RegexOptions.IgnoreCase)) continue;
                    var clean = Regex.Replace(Regex.Replace(name, @"\s*\((Uplay|Ubisoft Connect|PC)\)", "", RegexOptions.IgnoreCase), "[\u2122\u00AE]", "").Replace('\u2019', '\'').Trim();
                    if (!seen.Add(clean.ToLowerInvariant())) continue;
                    res.Add(new Game { id = "ubisoft-" + id, name = clean, source = "Ubisoft", owned = true, target = "uplay://launch/" + id + "/0" });
                }
            }
            catch (Exception ex) { LastError = "Ubisoft: " + ex.Message; }
            return res;
        }

        // Die Datei beginnt mit einem Vorspann, danach folgen Eintraege im Protobuf-Format; Feld 1 jedes Eintrags ist die Produktnummer.
        static List<uint> OwnershipIds(byte[] d)
        {
            foreach (var start in new[] { 264, 260, 8, 4, 0 })
            {
                var ids = new List<uint>();
                try
                {
                    int p = start;
                    while (p < d.Length)
                    {
                        ulong tag = Var(d, ref p);
                        int wire = (int)(tag & 7);
                        if ((tag >> 3) == 0 || (tag >> 3) > 64) throw new FormatException();
                        if (wire == 0) Var(d, ref p);
                        else if (wire == 2)
                        {
                            int len = (int)Var(d, ref p), end = p + len;
                            if (len < 0 || end > d.Length) throw new FormatException();
                            if ((tag >> 3) == 1 && len > 2)
                            {
                                int q = p;
                                if (Var(d, ref q) == 8) ids.Add((uint)Var(d, ref q));   // Feld 1, Zahl
                            }
                            p = end;
                        }
                        else throw new FormatException();
                    }
                    if (ids.Count > 0) return ids;
                }
                catch (Exception) { }
            }
            return new List<uint>();
        }

        static ulong Var(byte[] d, ref int p)
        {
            ulong v = 0; int s = 0;
            while (true)
            {
                if (p >= d.Length || s > 63) throw new FormatException();
                byte b = d[p++];
                v |= (ulong)(b & 0x7F) << s;
                if ((b & 0x80) == 0) return v;
                s += 7;
            }
        }

        // ---- Battle.net ----

        // Battle.net legt lokal nicht ab, was dir gehoert. Gezeigt wird deshalb der Katalog: Der Knopf oeffnet die Seite des
        // Spiels in Battle.net, dort steht, ob du es installieren kannst. Viele Titel sind kostenlos.
        static readonly string[][] BnetCatalog = {
            new[] { "WoW", "World of Warcraft" }, new[] { "WTCG", "Hearthstone" }, new[] { "Fen", "Diablo IV" }, new[] { "D3", "Diablo III" },
            new[] { "OSI", "Diablo II: Resurrected" }, new[] { "ANBS", "Diablo Immortal" }, new[] { "Pro", "Overwatch 2" }, new[] { "S2", "StarCraft II" },
            new[] { "S1", "StarCraft: Remastered" }, new[] { "W3", "Warcraft III: Reforged" }, new[] { "Hero", "Heroes of the Storm" }, new[] { "GRY", "Warcraft Rumble" },
            new[] { "RTRO", "Blizzard Arcade Collection" }, new[] { "AUKS", "Call of Duty" }, new[] { "ODIN", "Call of Duty: Modern Warfare (2019)" },
            new[] { "ZEUS", "Call of Duty: Black Ops Cold War" }, new[] { "FORE", "Call of Duty: Vanguard" }, new[] { "VIPR", "Call of Duty: Black Ops 4" },
            new[] { "LAZR", "Call of Duty: Modern Warfare 2 Campaign Remastered" }, new[] { "WLBY", "Crash Bandicoot 4: It's About Time" } };

        public static List<Game> BattleNet(List<Game> installed)
        {
            var res = new List<Game>();
            using (var k = Microsoft.Win32.Registry.ClassesRoot.OpenSubKey("battlenet")) if (k == null) return res;   // Battle.net ist nicht installiert
            Func<string, string> key = s => Regex.Replace(s.ToLowerInvariant(), "[^a-z0-9]", "");
            var have = new HashSet<string>(installed.Select(g => key(g.name)));
            foreach (var c in BnetCatalog)
                if (!have.Contains(key(c[1])))
                    res.Add(new Game { id = "bnet-" + c[0], name = c[1], source = "Battle.net", owned = true, target = "battlenet://" + c[0] });
            return res;
        }

        // ---- Xbox: Katalog des PC Game Pass (oeffentlich, einmal am Tag neu geholt) ----

        public static async Task<List<Game>> GamePass(HttpClient http, string cacheFile, List<Game> installed)
        {
            List<Game> list = null;
            try { if (File.Exists(cacheFile) && (DateTime.UtcNow - File.GetLastWriteTimeUtc(cacheFile)).TotalHours < 24) list = Json.Deserialize<List<Game>>(File.ReadAllText(cacheFile, Encoding.UTF8)); } catch (Exception) { }
            if (list == null)
            {
                list = new List<Game>();
                try
                {
                    var sigl = Json.DeserializeObject(await http.GetStringAsync("https://catalog.gamepass.com/sigls/v2?id=fdd9e2a7-0fee-49f6-ad69-4354098401ff&language=de-de&market=DE")) as object[];
                    var ids = sigl == null ? new List<string>() : sigl.OfType<Dict>().Where(d => d.ContainsKey("id")).Select(d => d["id"] as string).Where(s => s != null).ToList();
                    for (int at = 0; at < ids.Count; at += 20)
                    {
                        var res = Json.DeserializeObject(await http.GetStringAsync("https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=" + string.Join(",", ids.Skip(at).Take(20)) + "&market=DE&languages=de-de&MS-CV=DGU1mcuYo0WMMp+F.1")) as Dict;
                        foreach (var p in Items(res, "Products").OfType<Dict>())
                        {
                            var lp = Items(p, "LocalizedProperties").OfType<Dict>().FirstOrDefault();
                            var title = lp == null ? null : lp["ProductTitle"] as string;
                            var pid = p["ProductId"] as string;
                            if (string.IsNullOrEmpty(title) || pid == null) continue;
                            var imgs = Items(lp, "Images").OfType<Dict>().ToList();
                            Func<string, string> img = type => imgs.Where(i => (i["ImagePurpose"] as string) == type).Select(i => i["Uri"] as string).Select(u => u == null ? null : (u.StartsWith("//") ? "https:" + u : u)).FirstOrDefault();
                            var props = p.ContainsKey("Properties") ? p["Properties"] as Dict : null;
                            var poster = img("Poster");
                            list.Add(new Game { id = "gp-" + pid, name = title, source = "Game Pass", owned = true, target = "msxbox://game/?productId=" + pid,
                                art = poster != null ? poster + "?w=400&h=600" : img("BoxArt"), wide = poster == null, hero = img("SuperHeroArt") ?? img("TitledHeroArt"),
                                store = "ms-windows-store://pdp/?ProductId=" + pid, alt = props != null && props.ContainsKey("PackageFamilyName") ? props["PackageFamilyName"] as string : null });
                        }
                    }
                    if (list.Count > 0) File.WriteAllText(cacheFile, Json.Serialize(list), new UTF8Encoding(false));
                }
                catch (Exception) { }
            }
            // Was aus der Xbox-App schon installiert ist, steht in der normalen Bibliothek
            var have = new HashSet<string>(installed.Where(g => g.source == "Xbox").Select(g => g.target.Split('!')[0]), StringComparer.OrdinalIgnoreCase);
            return list.Where(g => g.alt == null || !have.Contains(g.alt)).ToList();
        }

        // ---- Laufende Downloads ----

        public class Download { public string id, name, source, state; public long done, total; public double speed; }

        static readonly Dictionary<string, long[]> seen = new Dictionary<string, long[]>();   // id -> [Bytes, Zeit in ms, letzte Bewegung]
        static readonly HashSet<string> moved = new HashSet<string>();   // hat sich in dieser Sitzung schon bewegt

        // Steam schreibt den Stand in das Manifest des Spiels. Epic nennt nur die Zielgroesse; dort zaehlt, wie der Ordner waechst.
        public static List<Download> Downloads()
        {
            var res = new List<Download>();
            try
            {
                foreach (var lib in Scanner.SteamLibraries())
                {
                    var dir = Path.Combine(lib, "steamapps");
                    if (!Directory.Exists(dir)) continue;
                    foreach (var f in Directory.GetFiles(dir, "appmanifest_*.acf"))
                    {
                        string t;
                        try { t = File.ReadAllText(f); } catch (Exception) { continue; }
                        long total, done;
                        if (!long.TryParse(Vdf(t, "BytesToDownload"), out total) || !long.TryParse(Vdf(t, "BytesDownloaded"), out done) || total <= 0 || done >= total) continue;
                        int flags;
                        int.TryParse(Vdf(t, "StateFlags"), out flags);
                        var d = Track(new Download { id = "steam-" + Vdf(t, "appid"), name = Vdf(t, "name"), source = "Steam", done = done, total = total });
                        // Ein fertig installiertes Spiel mit vorgemerktem Update zaehlt erst, wenn sich der Stand bewegt
                        if ((flags & 4) != 0 && !moved.Contains(d.id)) continue;
                        res.Add(d);
                    }
                }
            }
            catch (Exception) { }
            try
            {
                var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), @"Epic\EpicGamesLauncher\Data\Manifests");
                if (Directory.Exists(dir))
                    foreach (var f in Directory.GetFiles(dir, "*.item"))
                    {
                        var m = Json.DeserializeObject(File.ReadAllText(f, Encoding.UTF8)) as Dict;
                        if (m == null || !m.ContainsKey("bIsIncompleteInstall") || !(m["bIsIncompleteInstall"] is bool) || !(bool)m["bIsIncompleteInstall"]) continue;
                        var loc = m.ContainsKey("InstallLocation") ? m["InstallLocation"] as string : null;
                        long total = 0;
                        try { total = Convert.ToInt64(m["InstallSize"]); } catch (Exception) { }
                        if (loc == null || !Directory.Exists(loc) || total <= 0) continue;
                        long done = Math.Min(total, Shell.DirSize(loc, null));
                        res.Add(Track(new Download { id = "epic-" + m["AppName"], name = m["DisplayName"] as string, source = "Epic", done = done, total = total }));
                    }
            }
            catch (Exception) { }
            try
            {
                // Neuer Epic-Launcher: unfertige Installation plus erwartete Groesse aus der Warteschlange; gezaehlt wird, wie der Ordner waechst
                var open = EpicV2.Installs().Where(i => !i.Complete).ToList();
                if (open.Count > 0)
                {
                    var expected = EpicV2.Expected();
                    foreach (var i in open)
                    {
                        long total;
                        if (!expected.TryGetValue(i.App, out total) || total <= 0 || res.Any(d => d.id == "epic-" + i.App)) continue;
                        long done = Math.Min(total, Shell.DirSize(i.Dir, null));
                        res.Add(Track(new Download { id = "epic-" + i.App, name = EpicV2.TitleCached(i), source = "Epic", done = done, total = total }));
                    }
                }
            }
            catch (Exception) { }

            return res;
        }

        static Download Track(Download d)
        {
            long now = Environment.TickCount & int.MaxValue;
            long[] s;
            if (!seen.TryGetValue(d.id, out s)) seen[d.id] = s = new[] { d.done, now, now, 0L };
            long dt = now - s[1];
            if (dt >= 1500)
            {
                var v = Math.Max(0, d.done - s[0]) * 1000.0 / dt;
                s[3] = (long)(s[3] == 0 ? v : s[3] * 0.5 + v * 0.5);   // geglaettet, sonst springt die Anzeige
                if (d.done > s[0]) { s[2] = now; moved.Add(d.id); }
                s[0] = d.done; s[1] = now;
            }
            d.speed = s[3];
            d.state = now - s[2] > 12000 ? "wartet" : "lädt";
            if (d.state == "wartet") d.speed = 0;
            return d;
        }

        static string Vdf(string text, string key)
        {
            var m = Regex.Match(text, "\"" + Regex.Escape(key) + "\"\\s+\"((?:[^\"\\\\]|\\\\.)*)\"", RegexOptions.IgnoreCase);
            return m.Success ? Regex.Unescape(m.Groups[1].Value) : null;
        }
    }

    // Der neue Epic Games Launcher (seit Ende 2026) wird pro Benutzer installiert und fuehrt seine Daten nicht mehr unter
    // C:\ProgramData\Epic, sondern in %LOCALAPPDATA%\com.epicgames.eglv2: installations.jsonl (ein Eintrag je Installation),
    // download\queue.json (laufende Downloads), cache\<Umgebung>\catalog-cache.json (Namen und Bilder) und je Konto eine
    // library-cache.json (was dir gehoert). Game Hub liest diese Dateien nur; Anmeldedaten im Ordner auth bleiben unberuehrt.
    static class EpicV2
    {
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

        public class Install { public string Id, Dir, Namespace, Item, App, Exe; public bool Complete; }

        public static string Root
        {
            get { return Environment.GetEnvironmentVariable("GAMEHUB_TEST_EPIC") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "com.epicgames.eglv2"); }
        }

        // Der Launcher schreibt waehrend des Lesens weiter: Datei teilen statt sperren
        static string Read(string file)
        {
            using (var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var r = new StreamReader(fs, Encoding.UTF8)) return r.ReadToEnd();
        }

        static string Str(Dict m, string key) { object v; return m != null && m.TryGetValue(key, out v) ? v as string : null; }
        static bool Flag(Dict m, string key) { object v; return m != null && m.TryGetValue(key, out v) && v is bool && (bool)v; }

        // Die Datei ist ein Protokoll: Ein spaeterer Eintrag zur selben Installation ersetzt den frueheren.
        public static List<Install> Installs()
        {
            var map = new Dictionary<string, Install>();
            var order = new List<string>();
            try
            {
                var file = Path.Combine(Root, "installations.jsonl");
                if (!File.Exists(file)) return new List<Install>();
                foreach (var line in Read(file).Split('\n'))
                {
                    if (line.Trim().Length < 2) continue;
                    Dict m;
                    try { m = Json.DeserializeObject(line) as Dict; } catch (Exception) { continue; }   // halb geschriebene letzte Zeile
                    var id = Str(m, "installationId");
                    if (id == null) continue;   // Kopfzeile
                    if (Flag(m, "deleted") || Flag(m, "removed") || Flag(m, "uninstalled")) { map.Remove(id); continue; }
                    if (!map.ContainsKey(id)) order.Add(id);
                    map[id] = new Install { Id = id, Dir = Str(m, "dir"), Namespace = Str(m, "namespace"), Item = Str(m, "itemId"), App = Str(m, "artifactId"), Exe = Str(m, "launchExecutable"), Complete = Flag(m, "complete") };
                }
            }
            catch (Exception ex) { Owned.LastError = "Epic (neu): " + ex.Message; }
            // Eintraege ohne Ordner bleiben uebrig, wenn ein Spiel von Hand geloescht wurde
            return order.Where(map.ContainsKey).Select(id => map[id]).Where(i => !string.IsNullOrEmpty(i.App) && !string.IsNullOrEmpty(i.Dir) && Directory.Exists(i.Dir)).ToList();
        }

        static IEnumerable<string> Environments()
        {
            var cache = Path.Combine(Root, "cache");
            return Directory.Exists(cache) ? Directory.GetDirectories(cache) : new string[0];
        }

        // Katalog: Kennung des Eintrags -> Eintrag (Titel, Bilder, Kategorien), im selben Aufbau wie beim alten Launcher
        public static Dictionary<string, Dict> Catalog()
        {
            var res = new Dictionary<string, Dict>();
            foreach (var env in Environments())
            {
                try
                {
                    var file = Path.Combine(env, "catalog-cache.json");
                    if (!File.Exists(file)) continue;
                    var all = Json.DeserializeObject(Read(file)) as Dict;
                    object items;
                    if (all == null || !all.TryGetValue("items", out items) || !(items is Dict)) continue;
                    foreach (var kv in (Dict)items)
                    {
                        var entry = kv.Value as Dict; object it;
                        if (entry != null && entry.TryGetValue("item", out it) && it is Dict) res[kv.Key] = (Dict)it;
                    }
                }
                catch (Exception ex) { Owned.LastError = "Epic-Katalog (neu): " + ex.Message; }
            }
            return res;
        }

        // Kennungen der Eintraege, die dem angemeldeten Konto gehoeren; null, wenn es dazu keine Datei gibt
        public static HashSet<string> OwnedItems()
        {
            HashSet<string> res = null;
            foreach (var env in Environments())
            {
                var accounts = Path.Combine(env, "account");
                if (!Directory.Exists(accounts)) continue;
                foreach (var acc in Directory.GetDirectories(accounts))
                {
                    try
                    {
                        var file = Path.Combine(acc, "library-cache.json");
                        if (!File.Exists(file)) continue;
                        var all = Json.DeserializeObject(Read(file)) as Dict;
                        object items;
                        if (all == null || !all.TryGetValue("items", out items) || !(items is IEnumerable)) continue;
                        res = res ?? new HashSet<string>();
                        foreach (var rec in ((IEnumerable)items).OfType<Dict>())
                        {
                            object app, own;
                            if (rec.TryGetValue("owned", out own) && own is bool && !(bool)own) continue;
                            if (rec.TryGetValue("appId", out app) && app is Dict) { var id = Str((Dict)app, "itemId"); if (id != null) res.Add(id); }
                        }
                    }
                    catch (Exception ex) { Owned.LastError = "Epic-Bibliothek (neu): " + ex.Message; }
                }
            }
            return res;
        }

        public static string Title(Dictionary<string, Dict> catalog, string item)
        {
            Dict it;
            var t = item != null && catalog.TryGetValue(item, out it) ? Str(it, "title") : null;
            return string.IsNullOrWhiteSpace(t) ? null : t;
        }

        public static string Image(Dictionary<string, Dict> catalog, string item, params string[] types)
        {
            Dict it; object list;
            if (item == null || !catalog.TryGetValue(item, out it) || !it.TryGetValue("keyImages", out list) || !(list is IEnumerable)) return null;
            var imgs = ((IEnumerable)list).OfType<Dict>().ToList();
            foreach (var type in types)
            {
                var url = imgs.Where(i => Str(i, "type") == type).Select(i => Str(i, "url")).FirstOrDefault(u => u != null && u.StartsWith("https://"));
                if (url != null) return url;
            }
            return null;
        }

        // Laufende Downloads: Kennung der Anwendung -> erwartete Groesse in Bytes
        public static Dictionary<string, long> Expected()
        {
            var res = new Dictionary<string, long>();
            try
            {
                var file = Path.Combine(Root, "download", "queue.json");
                if (!File.Exists(file)) return res;
                var all = Json.DeserializeObject(Read(file)) as Dict;
                object ops;
                if (all == null || !all.TryGetValue("operations", out ops) || !(ops is IEnumerable)) return res;
                foreach (var op in ((IEnumerable)ops).OfType<Dict>())
                {
                    object app, bytes;
                    if (!op.TryGetValue("app_id", out app) || !(app is Dict) || !op.TryGetValue("expected_bytes", out bytes) || bytes == null) continue;
                    var name = Str((Dict)app, "appName");
                    try { if (name != null) res[name] = Convert.ToInt64(bytes); } catch (Exception) { }
                }
            }
            catch (Exception) { }
            return res;
        }

        public static string Key(Install i) { return Uri.EscapeDataString(i.Namespace + ":" + i.Item + ":" + i.App); }

        // Namen fuer die Download-Anzeige, die mehrmals in der Sekunde fragt: Katalog nur einmal je Spiel lesen
        static readonly Dictionary<string, string> titles = new Dictionary<string, string>();
        public static string TitleCached(Install i)
        {
            string t;
            lock (titles)
            {
                if (titles.TryGetValue(i.App, out t)) return t;
                t = Title(Catalog(), i.Item) ?? Path.GetFileName(i.Dir.TrimEnd('\\'));
                titles[i.App] = t;
                return t;
            }
        }
    }
}
