using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Security;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace GameHub
{
    using Dict = Dictionary<string, object>;

    // Verbindung zum eigenen Game-Hub-Server: Freunde, Lobbys, Chat, Abgleich.
    // - Die Verbindung ist TLS. Nennt die Einladung einen Fingerabdruck, wird nur genau dieses Zertifikat angenommen.
    // - Der Schluessel dieses Geraets liegt im Schluesselspeicher von Windows und laesst sich nicht auslesen.
    //   Zur Anmeldung unterschreibt er eine Zufallszahl des Servers; ein Passwort gibt es nicht.
    class NetClient
    {
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 4 * 1024 * 1024 };
        readonly string file, keyBase;
        readonly SynchronizationContext ui = SynchronizationContext.Current;
        Dict cfg;
        HttpClient http, stream, slow;   // slow: Stuecke grosser Dateien, die auf langsamen Leitungen laenger als 20 Sekunden brauchen
        CancellationTokenSource cts;
        string token;
        public Action<string, object> OnEvent;   // Ereignis des Servers oder "state"
        public string Status = "aus";            // aus, verbindet, verbunden, getrennt, fehler: ...

        public NetClient(string dataDir)
        {
            file = Path.Combine(dataDir, "net.json");
            keyBase = "GameHub-Geraet-" + Scanner.Hash(dataDir.ToLowerInvariant());
            try { if (File.Exists(file)) cfg = json.DeserializeObject(File.ReadAllText(file, Encoding.UTF8)) as Dict; } catch (Exception) { }
        }

        public bool Configured { get { return cfg != null && cfg.ContainsKey("userId"); } }
        public bool Connected { get { return Status == "verbunden"; } }
        string S(string k) { object v; return cfg != null && cfg.TryGetValue(k, out v) ? v as string : null; }
        public Dict State()
        {
            return new Dict { { "configured", Configured }, { "status", Status }, { "url", Configured ? new Uri(S("url")).Host : null }, { "name", S("name") }, { "role", S("role") }, { "userId", S("userId") }, { "deviceId", S("deviceId") }, { "serverId", S("serverId") }, { "pinned", !string.IsNullOrEmpty(S("pin")) } };
        }
        void Raise(string type, object data) { var h = OnEvent; if (h != null) ui.Post(_ => h(type, data), null); }
        void SetStatus(string s) { if (Status == s) return; Status = s; Raise("state", State()); }

        // ---- Schluessel dieses Geraets ----

        // Der private Teil entsteht im Schluesselspeicher von Windows und ist dort als nicht auslesbar angelegt.
        static CngKey NewKey(string name)
        {
            return CngKey.Create(CngAlgorithm.ECDsaP256, name, new CngKeyCreationParameters { ExportPolicy = CngExportPolicies.None, KeyUsage = CngKeyUsages.Signing });
        }
        CngKey Key() { var n = S("key"); return n != null && CngKey.Exists(n) ? CngKey.Open(n) : null; }
        static void DropKey(string name)
        {
            foreach (var n in new[] { name, name + "-e" })
                try { if (name != null && CngKey.Exists(n)) CngKey.Open(n).Delete(); } catch (Exception) { }
        }

        // Zweiter Schluessel dieses Geraets, nur zum Auspacken von Raumschluesseln (ECDH P-256). Auch er verlaesst Windows nicht.
        CngKey EncKey()
        {
            var n = S("key") + "-e";
            if (CngKey.Exists(n)) return CngKey.Open(n);
            return CngKey.Create(CngAlgorithm.ECDiffieHellmanP256, n, new CngKeyCreationParameters { ExportPolicy = CngExportPolicies.None, KeyUsage = CngKeyUsages.KeyAgreement });
        }

        // Unterschrift dieses Geraets unter einen Text (ECDSA P-256, SHA-256)
        public string Sign(string text)
        {
            using (var key = Key())
            {
                if (key == null) throw new InvalidOperationException("Der Schlüssel dieses Geräts fehlt.");
                using (var ec = new ECDsaCng(key)) return Convert.ToBase64String(ec.SignData(Encoding.UTF8.GetBytes(text), HashAlgorithmName.SHA256));
            }
        }

        // Schluesselvereinbarung mit dem einmaligen Schluessel eines Absenders. Heraus kommt SHA-256(gemeinsames Geheimnis || Zusatz);
        // damit packt die Oberflaeche genau ein Paket aus. Der eigene geheime Teil bleibt im Schluesselspeicher.
        public string Ecdh(string otherSpki, string context)
        {
            var der = Convert.FromBase64String(otherSpki);
            if (der.Length != SpkiHead.Length + 64 || !der.Take(SpkiHead.Length).SequenceEqual(SpkiHead)) throw new Exception("Der Schlüssel des Absenders hat ein falsches Format.");
            var blob = new byte[72];
            Buffer.BlockCopy(BitConverter.GetBytes(0x314B4345), 0, blob, 0, 4);   // "ECK1": oeffentlicher ECDH-Schluessel auf P-256
            Buffer.BlockCopy(BitConverter.GetBytes(32), 0, blob, 4, 4);
            Buffer.BlockCopy(der, SpkiHead.Length, blob, 8, 64);
            using (var mine = EncKey())
            using (var ec = new ECDiffieHellmanCng(mine))
            using (var other = ECDiffieHellmanCngPublicKey.FromByteArray(blob, CngKeyBlobFormat.EccPublicBlob))
                return Convert.ToBase64String(ec.DeriveKeyFromHash(other, HashAlgorithmName.SHA256, null, Encoding.UTF8.GetBytes(context)));
        }

        // Hat der Server fuer dieses Geraet schon genau diesen Verschluesselungsschluessel?
        bool EncKeyNeeded(Dict hello)
        {
            try
            {
                string mine;
                using (var k = EncKey()) mine = PublicKey(k);
                object list;
                if (hello == null || !hello.TryGetValue("devices", out list) || !(list is System.Collections.IEnumerable)) return true;
                foreach (var x in ((System.Collections.IEnumerable)list).OfType<Dict>())
                {
                    object dev, enc;
                    if (x.TryGetValue("device", out dev) && (dev as string) == S("deviceId")) return !(x.TryGetValue("enc", out enc) && (enc as string) == mine);
                }
            }
            catch (Exception) { }
            return true;
        }

        // Den oeffentlichen Teil des Verschluesselungsschluessels beim Server hinterlegen, beglaubigt mit dem Anmeldeschluessel
        async Task PublishEncKey()
        {
            string enc;
            using (var k = EncKey()) enc = PublicKey(k);
            var sig = Sign("gamehub-enc-v1\n" + S("serverId") + "\n" + S("userId") + "\n" + S("deviceId") + "\n" + enc);
            cfg["enc"] = enc;
            await Send(http, S("url"), HttpMethod.Post, "/v1/device/key", new Dict { { "enc", enc }, { "encSig", sig } }, token);
        }

        // Dateien (verschluesselte Anhaenge, Profilbilder) holen oder ablegen
        public async Task<Tuple<int, byte[], string>> Raw(HttpMethod method, string pathAndQuery, byte[] body, string type, bool big = false)
        {
            var client = big ? slow : http;
            if (client == null || http == null || token == null) return Tuple.Create(503, new byte[0], "");
            for (int attempt = 0; ; attempt++)
            {
                var req = new HttpRequestMessage(method, S("url") + pathAndQuery);
                req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
                if (body != null) { req.Content = new ByteArrayContent(body); req.Content.Headers.TryAddWithoutValidation("Content-Type", string.IsNullOrEmpty(type) ? "application/octet-stream" : type); }
                using (var res = await client.SendAsync(req).ConfigureAwait(false))
                {
                    if ((int)res.StatusCode == 401 && attempt == 0) { bool again = false; try { again = await Login(http); } catch (Exception) { } if (again) continue; }
                    var bytes = await res.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                    var ct = res.Content.Headers.ContentType;
                    return Tuple.Create((int)res.StatusCode, bytes, ct == null ? "" : ct.MediaType);
                }
            }
        }

        // Oeffentlicher Teil im ueblichen Format (SubjectPublicKeyInfo) fuer den Server
        static readonly byte[] SpkiHead = { 0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04 };
        static string PublicKey(CngKey key)
        {
            // Blob: Kennung (4), Laenge (4), dann X und Y mit je 32 Bytes
            var blob = key.Export(CngKeyBlobFormat.EccPublicBlob);
            return Convert.ToBase64String(SpkiHead.Concat(blob.Skip(8).Take(64)).ToArray());
        }

        // ---- Verbindung ----

        HttpClient Client(string pin, TimeSpan timeout)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | SecurityProtocolType.Tls13;
            var h = new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false };
            h.ServerCertificateCustomValidationCallback = (msg, cert, chain, errors) =>
            {
                // Mit Fingerabdruck zaehlt nur das eine Zertifikat des eigenen Servers. Ohne gilt die uebliche Pruefung.
                if (string.IsNullOrEmpty(pin)) return errors == SslPolicyErrors.None;
                if (cert == null) return false;
                using (var sha = SHA256.Create())
                    return string.Equals(BitConverter.ToString(sha.ComputeHash(cert.RawData)).Replace("-", ""), pin, StringComparison.OrdinalIgnoreCase);
            };
            return new HttpClient(h) { Timeout = timeout };
        }

        static Dict ParseInvite(string invite)
        {
            invite = (invite ?? "").Trim();
            if (!invite.StartsWith("gh1.")) throw new Exception("Das ist keine Einladung für Game Hub.");
            var b = invite.Substring(4).Replace('-', '+').Replace('_', '/');
            b = b.PadRight(b.Length + (4 - b.Length % 4) % 4, '=');
            var d = new JavaScriptSerializer().DeserializeObject(Encoding.UTF8.GetString(Convert.FromBase64String(b))) as Dict;
            Uri u;
            if (d == null || !Uri.TryCreate(d["u"] as string, UriKind.Absolute, out u) || u.Scheme != "https") throw new Exception("Die Einladung nennt keine sichere Adresse (https).");
            return d;
        }

        async Task<Dict> Send(HttpClient c, string baseUrl, HttpMethod method, string path, object body, string bearer)
        {
            var req = new HttpRequestMessage(method, baseUrl + path);
            if (body != null) req.Content = new StringContent(json.Serialize(body), Encoding.UTF8, "application/json");
            if (bearer != null) req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + bearer);
            using (var res = await c.SendAsync(req).ConfigureAwait(false))
            {
                var text = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
                Dict d = null;
                try { d = json.DeserializeObject(text) as Dict; } catch (Exception) { }
                d = d ?? new Dict();
                d["_status"] = (int)res.StatusCode;
                return d;
            }
        }

        // Mit einer Einladung beitreten: Schluessel erzeugen, oeffentlichen Teil beim Server hinterlegen.
        public async Task Join(string invite, string name, string device)
        {
            var inv = ParseInvite(invite);
            string url = ((string)inv["u"]).TrimEnd('/'), pin = inv.ContainsKey("f") ? inv["f"] as string : "";
            // Jeder Beitritt bekommt einen neuen Schluessel. Der bisherige Zugang bleibt unberuehrt, bis der neue steht.
            var keyName = keyBase + "-" + Guid.NewGuid().ToString("N").Substring(0, 12);
            string pub;
            using (var key = NewKey(keyName)) pub = PublicKey(key);
            Dict r;
            try
            {
                using (var c = Client(pin, TimeSpan.FromSeconds(20)))
                {
                    try { r = await Send(c, url, HttpMethod.Post, "/v1/register", new Dict { { "invite", inv["c"] }, { "name", name }, { "pub", pub }, { "device", device } }, null); }
                    catch (Exception ex) { throw new Exception(Explain(ex)); }
                    if ((int)r["_status"] != 200) throw new Exception(Reason(r));
                }
            }
            catch (Exception) { DropKey(keyName); throw; }
            Stop();
            var old = S("key");
            cfg = new Dict { { "url", url }, { "pin", pin }, { "key", keyName }, { "userId", r["userId"] }, { "deviceId", r["deviceId"] }, { "name", r["name"] }, { "role", r["role"] }, { "serverId", r["serverId"] } };
            File.WriteAllText(file, json.Serialize(cfg), new UTF8Encoding(false));
            DropKey(old);
            Start();
        }

        static string Explain(Exception ex)
        {
            var text = ex.ToString();
            if (text.Contains("RemoteCertificate") || text.Contains("SSL") || text.Contains("TLS") || text.Contains("trust relationship") || text.Contains("Vertrauensstellung")) return "Das Zertifikat des Servers passt nicht zur Einladung. Die Verbindung wurde abgelehnt.";
            return "Der Server ist nicht erreichbar.";
        }

        static string Reason(Dict r)
        {
            var e = r.ContainsKey("error") ? r["error"] as string : null;
            switch (e)
            {
                case "einladung_ungueltig": return "Die Einladung ist ungültig, abgelaufen oder schon benutzt.";
                case "name_zu_kurz": return "Der Name braucht mindestens zwei Zeichen.";
                case "zu_viele_anfragen": return "Zu viele Versuche. Warte ein paar Minuten.";
                case "server_voll": return "Der Server hat schon die Höchstzahl an Mitgliedern.";
                case "nur_besitzer": case "nicht_erlaubt": return "Das darf nur der Besitzer des Servers.";
                case "nicht_angemeldet": return "Dieses Gerät ist beim Server nicht mehr angemeldet.";
                case "lobby_voll": return "Die Lobby ist voll.";
                case "raum_unbekannt": return "Diesen Raum gibt es nicht mehr.";
                case "raum_voll": return "Der Sprachraum ist voll (höchstens acht).";
                case "zu_viele_raeume": return "Mehr Räume lässt der Server nicht zu.";
                case "speicher_voll": return "Der Speicher für Anhänge auf dem Server ist voll.";
                case "zu_gross": return "Die Datei ist zu groß.";
                case "anteil_voll": return "Dein Anteil am Speicher für Dateien auf dem Server ist voll. Lösch ältere Nachrichten mit Dateien.";
                case "zu_viele_uploads": return "Es laufen schon zu viele Uploads von dir. Warte, bis einer fertig ist.";
                case "datei_unvollstaendig": return "Die Datei ist auf dem Server nicht vollständig angekommen.";
                case "schluessel_veraltet": return "schluessel_veraltet";
                case "schon_vorhanden": return "schon_vorhanden";
                case "unbekannt": return "Das gibt es auf dem Server nicht. Ist der Server auf dem neuesten Stand?";
                case "lobby_unbekannt": return "Diese Lobby gibt es nicht mehr.";
                case "besitzer_kann_nicht_gehen": return "Als Besitzer kannst du erst gehen, wenn keine anderen Mitglieder mehr da sind.";
                default: return "Der Server hat abgelehnt (" + (e ?? r["_status"]) + ").";
            }
        }

        public void Start()
        {
            if (!Configured || cts != null) return;
            cts = new CancellationTokenSource();
            http = Client(S("pin"), TimeSpan.FromSeconds(20));
            stream = Client(S("pin"), Timeout.InfiniteTimeSpan);
            slow = Client(S("pin"), TimeSpan.FromSeconds(125));   // der Server gibt einer Anfrage zwei Minuten
            var t = cts.Token;
            Task.Run(() => Loop(t));
        }

        public void Stop()
        {
            if (cts != null) { cts.Cancel(); cts = null; }
            if (http != null) { http.Dispose(); http = null; }
            if (stream != null) { stream.Dispose(); stream = null; }
            if (slow != null) { slow.Dispose(); slow = null; }
            token = null;
            SetStatus(Configured ? "getrennt" : "aus");
        }

        // Verbindung ganz aufgeben: beim Server abmelden, Schluessel und Zugang loeschen
        public async Task Leave()
        {
            try { if (token != null) await Call("/v1/leave", new Dict()); } catch (Exception) { }
            Stop();
            DropKey(S("key"));
            try { File.Delete(file); } catch (Exception) { }
            cfg = null;
            SetStatus("aus");
        }

        // Liefert false nur, wenn der Server dieses Geraet ausdruecklich ablehnt. Alles andere gilt als Stoerung und wirft.
        async Task<bool> Login(HttpClient c)
        {
            string url = S("url"), user = S("userId"), dev = S("deviceId");
            var ch = await Send(c, url, HttpMethod.Post, "/v1/challenge", new Dict { { "userId", user }, { "deviceId", dev } }, null);
            if ((int)ch["_status"] != 200) throw new IOException("challenge " + ch["_status"]);
            // Meldet sich unter der Adresse ein anderer Server als beim Beitritt, wird gar nicht erst unterschrieben.
            if ((ch["serverId"] as string) != S("serverId")) return false;
            // Ein fremder Server kann die Anmeldung nicht weiterreichen: Unterschrieben wird samt der Kennung, die beim Beitritt galt.
            var msg = Encoding.UTF8.GetBytes("gamehub-login-v1\n" + S("serverId") + "\n" + user + "\n" + dev + "\n" + ch["nonce"]);
            string sig;
            using (var key = Key())
            {
                if (key == null) throw new InvalidOperationException("Der Schlüssel dieses Geräts fehlt. Tritt mit einer neuen Einladung bei.");
                using (var ec = new ECDsaCng(key)) sig = Convert.ToBase64String(ec.SignData(msg, HashAlgorithmName.SHA256));
            }
            var r = await Send(c, url, HttpMethod.Post, "/v1/login", new Dict { { "userId", user }, { "deviceId", dev }, { "nonce", ch["nonce"] }, { "sig", sig } }, null);
            if ((int)r["_status"] == 401) return false;
            if ((int)r["_status"] != 200) throw new IOException("login " + r["_status"]);
            token = r["token"] as string;
            cfg["name"] = r["name"]; cfg["role"] = r["role"];
            return true;
        }

        async Task Loop(CancellationToken t)
        {
            int wait = 2;
            while (!t.IsCancellationRequested)
            {
                try
                {
                    SetStatus("verbindet");
                    if (!await Login(http))
                    {
                        // Der Server kennt dieses Geraet nicht mehr: entfernt oder Server neu aufgesetzt
                        SetStatus("fehler: Der Server kennt dieses Gerät nicht mehr. Tritt mit einer neuen Einladung bei.");
                        await Task.Delay(60000, t);
                        continue;
                    }
                    var req = new HttpRequestMessage(HttpMethod.Get, S("url") + "/v1/events");
                    req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
                    using (var res = await stream.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, t))
                    {
                        if (!res.IsSuccessStatusCode) throw new IOException("events " + (int)res.StatusCode);
                        SetStatus("verbunden");
                        wait = 2;
                        using (var reader = new StreamReader(await res.Content.ReadAsStreamAsync(), Encoding.UTF8))
                        {
                            string type = null, data = null;
                            while (!t.IsCancellationRequested)
                            {
                                var read = reader.ReadLineAsync();
                                // Der Server meldet sich alle 20 s. Bleibt er eine Minute still, ist die Leitung tot.
                                if (await Task.WhenAny(read, Task.Delay(60000, t)) != read) throw new IOException("still");
                                var line = read.Result;
                                if (line == null) throw new IOException("ende");
                                if (line.StartsWith("event: ")) type = line.Substring(7);
                                else if (line.StartsWith("data: ")) data = line.Substring(6);
                                else if (line.Length == 0 && type != null && data != null)
                                {
                                    object d = null;
                                    try { d = json.DeserializeObject(data); } catch (Exception) { }
                                    // Der Verschluesselungsschluessel wird nur hinterlegt, wenn der Server ihn noch nicht oder einen anderen hat.
                                    // Frueher geschah das bei jedem Verbinden; der Server wertete es als Schluesselwechsel, loeschte alle
                                    // Schluesselpakete dieses Geraets und zaehlte jeden Raum weiter: Nach jedem Neustart war der Verlauf unlesbar.
                                    if (type == "hello" && EncKeyNeeded(d as Dict)) await PublishEncKey();
                                    Raise(type, d);
                                    type = data = null;
                                }
                            }
                        }
                    }
                }
                catch (OperationCanceledException) { return; }
                catch (InvalidOperationException ex) { SetStatus("fehler: " + ex.Message); return; }
                catch (Exception ex)
                {
                    if (t.IsCancellationRequested) return;
                    SetStatus(ex is HttpRequestException ? "fehler: " + Explain(ex) : "getrennt");
                }
                try { await Task.Delay(wait * 1000, t); } catch (OperationCanceledException) { return; }
                wait = Math.Min(60, wait * 2);
            }
        }

        // Aufruf an den Server. Wirft mit verstaendlichem Text, wenn er ablehnt.
        public async Task<Dict> Call(string path, object body, HttpMethod method = null)
        {
            if (http == null || token == null) throw new Exception("Keine Verbindung zum Server.");
            var c = http;
            var r = await Send(c, S("url"), method ?? HttpMethod.Post, path, method == HttpMethod.Get ? null : body, token);
            if ((int)r["_status"] == 401)
            {
                // Die Anmeldung gilt zwoelf Stunden. Ist sie abgelaufen: neu anmelden und einmal wiederholen.
                bool again = false;
                try { again = await Login(c); } catch (Exception) { }
                if (again) r = await Send(c, S("url"), method ?? HttpMethod.Post, path, method == HttpMethod.Get ? null : body, token);
            }
            if ((int)r["_status"] != 200) throw new Exception(Reason(r));
            return r;
        }
    }
}
