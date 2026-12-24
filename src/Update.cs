using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace GameHub
{
    using Dict = Dictionary<string, object>;

    // Updates ueber GitHub: neueste Veroeffentlichung finden, Paket laden, Unterschrift pruefen, einspielen.
    // Sicherheit: Ein Paket wird nur eingespielt, wenn seine Unterschrift zum eingebauten oeffentlichen Schluessel passt.
    // Der geheime Schluessel liegt nur beim Herausgeber. Selbst wer das GitHub-Konto uebernimmt, kann so kein
    // fremdes Programm unterschieben.
    static class Updater
    {
        public const string Repo = "DtheG-Code/GameHub";
        // Oeffentlicher Schluessel des Herausgebers (ECDSA P-256, als SubjectPublicKeyInfo). Wird von release.ps1 eingetragen.
        public const string PublicKey = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEL/DCNpauiJyEsgjJFnXXB8MAxy/Fj6VWteyP93XsWEY7IW7bNn87fB6n1zaTjRfDVFUCUpcy7Awe0hD5fqKMDg==";
        public static string Api = "https://api.github.com/repos/" + Repo + "/releases/latest";

        public class Release { public string Version, Notes, ZipUrl, SigUrl; public long Size; }

        public static string Current
        {
            get { try { return File.ReadAllText(Path.Combine(Paths.App, "version.txt")).Trim(); } catch (Exception) { return "0"; } }
        }

        // Fassungen wie 2026.12.24.1 der Reihe nach vergleichen
        public static int Compare(string a, string b)
        {
            Func<string, long[]> parts = s => Regex.Matches(s ?? "", @"\d+").Cast<Match>().Select(m => { long v; return long.TryParse(m.Value, out v) ? v : 0; }).ToArray();
            long[] x = parts(a), y = parts(b);
            for (int i = 0; i < Math.Max(x.Length, y.Length); i++)
            {
                long p = i < x.Length ? x[i] : 0, q = i < y.Length ? y[i] : 0;
                if (p != q) return p > q ? 1 : -1;
            }
            return 0;
        }

        static HttpClient Client(int seconds)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | SecurityProtocolType.Tls13;
            var c = new HttpClient { Timeout = TimeSpan.FromSeconds(seconds) };
            c.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "GameHub-Updater");
            c.DefaultRequestHeaders.TryAddWithoutValidation("Accept", "application/vnd.github+json");
            return c;
        }

        public static async Task<Release> Latest()
        {
            using (var http = Client(25))
            using (var res = await http.GetAsync(Api).ConfigureAwait(false))
            {
                if ((int)res.StatusCode == 404) return null;   // noch nichts veroeffentlicht
                res.EnsureSuccessStatusCode();
                var d = new JavaScriptSerializer().DeserializeObject(await res.Content.ReadAsStringAsync().ConfigureAwait(false)) as Dict;
                if (d == null) return null;
                object v;
                var r = new Release { Version = ((d.TryGetValue("tag_name", out v) ? v as string : null) ?? "").TrimStart('v'), Notes = d.TryGetValue("body", out v) ? v as string ?? "" : "" };
                if (r.Notes.Length > 4000) r.Notes = r.Notes.Substring(0, 4000);
                foreach (var a in (d.TryGetValue("assets", out v) ? v as object[] : null) ?? new object[0])
                {
                    var x = a as Dict; if (x == null) continue;
                    var name = x.ContainsKey("name") ? x["name"] as string : null; var url = x.ContainsKey("browser_download_url") ? x["browser_download_url"] as string : null;
                    if (name == "GameHub.zip") { r.ZipUrl = url; r.Size = x.ContainsKey("size") ? Convert.ToInt64(x["size"]) : 0; }
                    else if (name == "GameHub.zip.sig") r.SigUrl = url;
                }
                return r.Version.Length > 0 && r.ZipUrl != null && r.SigUrl != null ? r : null;
            }
        }

        static bool Verify(string file, string signature)
        {
            if (PublicKey.Length == 0) return false;
            var der = Convert.FromBase64String(PublicKey);
            var blob = new byte[72];
            Buffer.BlockCopy(BitConverter.GetBytes(0x31534345), 0, blob, 0, 4);   // "ECS1": oeffentlicher ECDSA-Schluessel auf P-256
            Buffer.BlockCopy(BitConverter.GetBytes(32), 0, blob, 4, 4);
            Buffer.BlockCopy(der, der.Length - 64, blob, 8, 64);
            byte[] hash, sig;
            using (var sha = SHA256.Create()) using (var s = File.OpenRead(file)) hash = sha.ComputeHash(s);
            try { sig = Convert.FromBase64String(signature.Trim()); } catch (Exception) { return false; }
            using (var key = CngKey.Import(blob, CngKeyBlobFormat.EccPublicBlob))
            using (var ec = new ECDsaCng(key)) return ec.VerifyHash(hash, sig);
        }

        // Laedt, prueft und spielt ein. progress meldet (Schritt, Prozent). Wirft mit verstaendlichem Text.
        public static Task Apply(Release r, Action<string, int> progress)
        {
            return Task.Run(async () =>
            {
                var dir = Path.Combine(Paths.Data, "update");
                try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch (Exception) { }
                Directory.CreateDirectory(dir);
                string zip = Path.Combine(dir, "GameHub.zip"), fresh = Path.Combine(dir, "neu"), signature;
                using (var http = Client(600))
                {
                    using (var res = await http.GetAsync(r.ZipUrl, HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false))
                    {
                        res.EnsureSuccessStatusCode();
                        long total = res.Content.Headers.ContentLength ?? r.Size, got = 0; int last = -1;
                        if (total > 400L * 1024 * 1024) throw new Exception("Das Paket ist unerwartet groß.");
                        using (var src = await res.Content.ReadAsStreamAsync().ConfigureAwait(false))
                        using (var dst = File.Create(zip))
                        {
                            var buf = new byte[81920]; int n;
                            while ((n = await src.ReadAsync(buf, 0, buf.Length).ConfigureAwait(false)) > 0)
                            {
                                dst.Write(buf, 0, n); got += n;
                                if (got > 400L * 1024 * 1024) throw new Exception("Das Paket ist unerwartet groß.");
                                int pct = total > 0 ? (int)(got * 100 / total) : 0;
                                if (pct != last) { last = pct; progress("load", pct); }
                            }
                        }
                    }
                    signature = await http.GetStringAsync(r.SigUrl).ConfigureAwait(false);
                }
                progress("check", 0);
                if (signature.Length > 400 || !Verify(zip, signature)) throw new Exception("Die Unterschrift des Pakets stimmt nicht. Das Update wurde verworfen, nichts wurde geändert.");

                progress("apply", 0);
                var root = Path.GetFullPath(fresh) + Path.DirectorySeparatorChar;
                using (var z = ZipFile.OpenRead(zip))
                    foreach (var e in z.Entries)
                    {
                        if (e.FullName.EndsWith("/") || e.FullName.EndsWith("\\")) continue;
                        var target = Path.GetFullPath(Path.Combine(fresh, e.FullName));
                        if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new Exception("Das Paket enthält einen unzulässigen Pfad.");   // kein Schreiben ausserhalb des Ordners
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        e.ExtractToFile(target, true);
                    }
                var ver = File.Exists(Path.Combine(fresh, "version.txt")) ? File.ReadAllText(Path.Combine(fresh, "version.txt")).Trim() : "";
                if (!File.Exists(Path.Combine(fresh, "GameHub.exe")) || ver != r.Version || Compare(ver, Current) <= 0) throw new Exception("Das Paket passt nicht zur angekündigten Fassung.");

                // Dateien tauschen. Was gerade benutzt wird, laesst sich nicht ueberschreiben, aber umbenennen.
                var stamp = ".alt-" + DateTime.Now.ToString("HHmmss");
                foreach (var file in Directory.GetFiles(fresh, "*", SearchOption.AllDirectories))
                {
                    var target = Path.Combine(Paths.App, file.Substring(root.Length));
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    if (File.Exists(target)) File.Move(target, target + stamp);
                    File.Move(file, target);
                }
                // Aeltere Verknuepfungen zeigen noch auf den frueheren Namen des Programms
                var old = Path.Combine(Paths.App, "Spielzentrale.exe");
                if (File.Exists(old)) { File.Move(old, old + stamp); File.Copy(Path.Combine(Paths.App, "GameHub.exe"), old); }
                progress("restart", 0);
            });
        }

        // Reste eines frueheren Updates wegraeumen
        public static void Cleanup()
        {
            try { foreach (var f in Directory.GetFiles(Paths.App, "*.alt-*", SearchOption.AllDirectories)) { try { File.Delete(f); } catch (Exception) { } } } catch (Exception) { }
            try { var dir = Path.Combine(Paths.Data, "update"); if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch (Exception) { }
        }
    }
}
