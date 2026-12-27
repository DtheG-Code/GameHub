'use strict';
// Ende-zu-Ende-Verschluesselung fuer Raeume, Anhaenge und die Vermittlung von Sprache und Bildschirm.
//
// Bausteine, alle aus dem Browser (WebCrypto) und aus Windows (CNG), nichts Selbstgebautes:
// - Jeder Raum hat je Schluesselnummer einen zufaelligen Schluessel (AES-256-GCM). Der Server kennt ihn nicht.
// - Fuer jedes Geraet wird der Raumschluessel einzeln verpackt: einmaliger ECDH-Schluessel (P-256) des Absenders,
//   gemeinsames Geheimnis mit dem Geraeteschluessel des Empfaengers, SHA-256 darueber samt Verwendungszweck,
//   damit AES-256-GCM. Der Absender unterschreibt das Paket (ECDSA P-256).
// - Jede Nachricht ist mit dem Raumschluessel verschluesselt und vom Geraet des Absenders unterschrieben.
// - Die geheimen Geraeteschluessel liegen im Schluesselspeicher von Windows. Unterschreiben und das Auspacken
//   laufen ueber das Programm; diese Seite sieht sie nie.
// - Raumschluessel gehen nur an Geraete, die dieses Geraet kennt: beim ersten Sehen eines Mitglieds dessen
//   Geraete, spaeter nur solche, die ein schon bekanntes Geraet desselben Mitglieds unterschrieben hat.
const E2E = (() => {
  const te = new TextEncoder(), td = new TextDecoder(), S256 = { name: 'ECDSA', hash: 'SHA-256' }, P256 = { name: 'ECDH', namedCurve: 'P-256' };
  const b64 = buf => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const host = (type, extra) => new Promise((res, rej) => { const tag = 'c' + (++netTag); netWait.set(tag, { res, rej }); say(type, Object.assign({ tag }, extra)); });
  const sign = text => host('netSign', { data: text });
  const my = () => net.me || {};

  let devices = new Map();          // Geraet -> Angaben vom Server plus ok (Schluessel beglaubigt), trusted, code
  const verifyKeys = new Map();     // oeffentlicher Schluessel (Text) -> importierter Schluessel
  const roomKeys = new Map();       // Raum -> Map(Schluesselnummer -> 32 Bytes)
  const aesKeys = new Map();        // Raum|Nummer -> importierter Schluessel
  const info = new Map();           // Raum -> { epoch, exists }
  const busy = new Map();           // Raum -> laufender Abgleich

  // ---- bekannte Geraete (bleibt auf diesem PC) ----
  const trustKey = () => `gh-trust:${net.state.serverId}:${my().id}`;
  const loadTrust = () => { try { return JSON.parse(localStorage.getItem(trustKey())) || {}; } catch (e) { return {}; } };
  const saveTrust = t => localStorage.setItem(trustKey(), JSON.stringify(t));

  async function verifyWith(pub, text, sig) {
    try {
      if (!verifyKeys.has(pub)) verifyKeys.set(pub, await crypto.subtle.importKey('spki', unb64(pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']));
      return await crypto.subtle.verify(S256, verifyKeys.get(pub), unb64(sig), te.encode(text));
    } catch (e) { return false; }
  }
  // Kurzer Zahlencode zu einem Geraeteschluessel, zum Vergleichen am Bildschirm
  async function codeOf(pub) { const h = new DataView(await crypto.subtle.digest('SHA-256', unb64(pub))); const n = String(h.getUint32(0) % 1e8).padStart(8, '0'); return n.slice(0, 4) + ' ' + n.slice(4); }
  const encText = d => `gamehub-enc-v1\n${net.state.serverId}\n${d.user}\n${d.device}\n${d.enc}`;
  const endorseText = d => `gamehub-endorse-v1\n${net.state.serverId}\n${d.user}\n${d.device}\n${d.pub}`;

  // Geraeteliste vom Server pruefen. Liefert, was die Oberflaeche melden soll.
  async function setDevices(list) {
    const trust = loadTrust(), first = !trust['#'], map = new Map(), out = { pendingOwn: [], added: [], changed: [] };
    trust['#'] = 1;
    for (const raw of list) {
      const d = Object.assign({}, raw), known = trust[d.user];
      d.ok = !!d.enc && await verifyWith(d.pub, encText(d), d.encSig);
      d.code = await codeOf(d.pub);
      if (d.device === my().device) { d.trusted = true; (trust[d.user] = trust[d.user] || {})[d.device] = d.pub; }
      else if (!known) d.fresh = true;                                   // Mitglied zum ersten Mal gesehen: unten uebernehmen
      else if (known[d.device] === d.pub) d.trusted = true;
      else if (known[d.device]) { d.trusted = false; d.changed = true; out.changed.push(d); }
      else if (d.endorse && known[d.endorse.by] && await verifyWith(known[d.endorse.by], endorseText(d), d.endorse.sig)) { known[d.device] = d.pub; d.trusted = true; out.added.push(d); }
      else { d.trusted = false; if (d.user === my().id) out.pendingOwn.push(d); }
      map.set(d.device, d);
    }
    for (const d of map.values()) if (d.fresh) { (trust[d.user] = trust[d.user] || {})[d.device] = d.pub; d.trusted = true; if (!first) out.added.push(d); }
    saveTrust(trust); devices = map;
    return out;
  }
  // Der Schluessel eines Geraets, auch wenn es inzwischen abgemeldet ist (fuer aeltere Nachrichten)
  const knownPub = (user, device) => { const d = devices.get(device); return d ? (d.trusted ? d.pub : null) : (loadTrust()[user] || {})[device] || null; };
  function trustNow(deviceId) { const d = devices.get(deviceId), t = loadTrust(); if (!d) return; (t[d.user] = t[d.user] || {})[d.device] = d.pub; saveTrust(t); d.trusted = true; d.changed = false; }
  // Ein neues eigenes Geraet mit diesem Geraet bestaetigen
  async function endorse(deviceId) { const d = devices.get(deviceId); if (!d || d.user !== my().id) throw new Error('Unbekanntes Gerät.'); await netCall('/v1/device/endorse', { deviceId, sig: await sign(endorseText(d)) }); trustNow(deviceId); }

  // ---- Raumschluessel ----
  const audience = room => { const users = new Set(room.private ? room.members : net.members.map(m => m.id)); return [...devices.values()].filter(d => users.has(d.user) && d.ok && d.trusted); };
  const wrapText = (room, ep, dev, w) => `gamehub-wrap-v1|${room}|${ep}|${dev}|${w.e}|${w.iv}|${w.ct}`;
  const wrapCtx = (room, ep, dev) => `gamehub-wrap-v1|${room}|${ep}|${dev}`;

  async function wrapFor(room, ep, raw, dev) {
    const eph = await crypto.subtle.generateKey(P256, true, ['deriveBits']);
    const pub = await crypto.subtle.importKey('spki', unb64(dev.enc), P256, false, []);
    const z = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, eph.privateKey, 256)), ctx = te.encode(wrapCtx(room, ep, dev.device));
    const mix = new Uint8Array(z.length + ctx.length); mix.set(z); mix.set(ctx, z.length);
    const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', mix), 'AES-GCM', false, ['encrypt']), iv = rnd(12);
    const w = { e: b64(await crypto.subtle.exportKey('spki', eph.publicKey)), iv: b64(iv), ct: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, raw)), by: my().device };
    w.sig = await sign(wrapText(room, ep, dev.device, w));
    return w;
  }
  async function unwrap(room, ep, w) {
    const pub = w && devices.get(w.by) && devices.get(w.by).trusted ? devices.get(w.by).pub : null;
    if (!pub || !await verifyWith(pub, wrapText(room, ep, my().device, w), w.sig)) throw new Error('Paket von unbekanntem Gerät');
    const key = await crypto.subtle.importKey('raw', unb64(await host('netEcdh', { e: w.e, ctx: wrapCtx(room, ep, my().device) })), 'AES-GCM', false, ['decrypt']);
    const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(w.iv) }, key, unb64(w.ct)));
    if (raw.length !== 32) throw new Error('Paket beschädigt');
    return raw;
  }

  // Schluessel eines Raums holen, bei Bedarf anlegen und an Geraete weitergeben, denen sie fehlen
  function syncRoom(id) {
    const run = (busy.get(id) || Promise.resolve()).catch(() => {}).then(() => doSync(id, 0));
    busy.set(id, run);
    return run;
  }
  async function doSync(id, depth) {
    const room = net.rooms.find(r => r.id === id), meDev = devices.get(my().device);
    if (!room || !meDev) return false;
    const r = await netCall('/v1/room/keys/get', { room: id }), map = roomKeys.get(id) || new Map();
    roomKeys.set(id, map);
    for (const w of r.mine) if (!map.has(w.epoch)) { try { map.set(w.epoch, await unwrap(id, w.epoch, w.blob)); } catch (e) { console.warn('Raumschlüssel', id, w.epoch, e.message); } }
    info.set(id, { epoch: r.epoch, exists: r.exists });
    if (!r.exists && meDev.ok) {
      // Noch kein Schluessel fuer diese Nummer: anlegen und fuer alle bekannten Geraete des Raums verpacken
      const raw = rnd(32), wraps = {};
      for (const d of audience(room)) wraps[d.device] = await wrapFor(id, r.epoch, raw, d);
      try { await netCall('/v1/room/keys/put', { room: id, epoch: r.epoch, create: true, wraps }); map.set(r.epoch, raw); info.set(id, { epoch: r.epoch, exists: true }); }
      catch (e) { if (depth < 2) return doSync(id, depth + 1); }   // ein anderes Geraet war schneller oder die Nummer ist weitergezaehlt
    } else if (r.missing.length) {
      const per = {};
      for (const m of r.missing) { const d = devices.get(m.device); if (!d || !d.ok || !d.trusted) continue; for (const ep of m.epochs) if (map.has(ep)) (per[ep] = per[ep] || {})[d.device] = await wrapFor(id, ep, map.get(ep), d); }
      for (const [ep, wraps] of Object.entries(per)) { try { await netCall('/v1/room/keys/put', { room: id, epoch: +ep, wraps }); } catch (e) { } }
    }
    return map.has(r.epoch);
  }
  async function syncAll() { for (const r of net.rooms) { try { await syncRoom(r.id); } catch (e) { } } }
  const ready = id => { const i = info.get(id), m = roomKeys.get(id); return !!(i && m && m.has(i.epoch)); };
  const epochOf = id => (info.get(id) || {}).epoch || 0;

  async function aes(room, ep) {
    const k = room + '|' + ep, raw = (roomKeys.get(room) || new Map()).get(ep);
    if (!raw) return null;
    if (!aesKeys.has(k)) aesKeys.set(k, await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']));
    return aesKeys.get(k);
  }

  // ---- Nachrichten und Vermittlung ----
  async function seal(kind, room, extra, obj) {
    if (!ready(room) && !await syncRoom(room)) throw new Error('Für diesen Raum hat dieses Gerät noch keinen Schlüssel. Er kommt, sobald ein anderes Mitglied online ist.');
    const ep = epochOf(room), key = await aes(room, ep), iv = rnd(12);
    const ct = b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(`${kind}|${room}|${ep}|${my().device}${extra}`) }, key, te.encode(JSON.stringify(obj))));
    return { ep, iv: b64(iv), ct, sig: await sign(`${kind}|${room}|${ep}|${b64(iv)}|${ct}`) };
  }
  // Liefert { body } oder { state: 'nokey' | 'bad' }; verified sagt, ob die Unterschrift zu einem bekannten Geraet des Absenders passt
  async function open(kind, room, extra, m) {
    let key = await aes(room, m.ep);
    if (!key) { try { await syncRoom(room); } catch (e) { } key = await aes(room, m.ep); }
    if (!key) return { state: 'nokey' };
    try {
      const body = JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(m.iv), additionalData: te.encode(`${kind}|${room}|${m.ep}|${m.dev}${extra}`) }, key, unb64(m.ct))));
      const pub = knownPub(m.from, m.dev), d = devices.get(m.dev);
      const verified = !!pub && (!d || d.user === m.from) && await verifyWith(pub, `${kind}|${room}|${m.ep}|${m.iv}|${m.ct}`, m.sig);
      return { body, verified };
    } catch (e) { return { state: 'bad' }; }
  }
  const encrypt = (room, obj) => seal('gamehub-msg-v1', room, '', obj);
  const decrypt = (room, m) => open('gamehub-msg-v1', room, '', m);
  const encryptSignal = (room, to, obj) => seal('gamehub-sig-v1', room, '|' + to, obj);
  const decryptSignal = m => open('gamehub-sig-v1', m.room, '|' + my().id, m);

  // ---- Anhaenge: jede Datei bekommt einen eigenen Schluessel, der nur in der verschluesselten Nachricht steht ----
  async function encryptFile(buf) {
    const k = rnd(32), iv = rnd(12), key = await crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt']);
    return { data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buf), k: b64(k), iv: b64(iv) };
  }
  async function decryptFile(buf, k, iv) {
    const key = await crypto.subtle.importKey('raw', unb64(k), 'AES-GCM', false, ['decrypt']);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, buf);
  }

  // ---- Grosse Dateien: ein Schluessel je Datei, jedes Stueck einzeln mit AES-256-GCM. Die Nonce besteht aus acht Zufallsbytes
  // der Datei und der Stuecknummer, wiederholt sich unter einem Schluessel also nie. Die Zusatzdaten binden Nummer, Stueckzahl
  // und Dateigroesse: Vertauschte, weggelassene oder angehaengte Stuecke fallen beim Entschluesseln auf. ----
  async function fileCipher(k, salt) {
    const raw = k ? unb64(k) : rnd(32), s = salt ? unb64(salt) : rnd(8);
    if (raw.length !== 32 || s.length !== 8) throw new Error('schluessel');
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const par = (i, n, size) => { const iv = new Uint8Array(12); iv.set(s); new DataView(iv.buffer).setUint32(8, i); return { name: 'AES-GCM', iv, additionalData: te.encode(`gamehub-file-v1|${i}|${n}|${size}`) }; };
    return { k: b64(raw), iv: b64(s), seal: (i, n, size, buf) => crypto.subtle.encrypt(par(i, n, size), key, buf), open: (i, n, size, buf) => crypto.subtle.decrypt(par(i, n, size), key, buf) };
  }

  function reset() { devices = new Map(); roomKeys.clear(); aesKeys.clear(); info.clear(); busy.clear(); }
  return { setDevices, device: id => devices.get(id), devicesOf: u => [...devices.values()].filter(d => d.user === u), trustNow, endorse, syncRoom, syncAll, ready, epochOf,
    encrypt, decrypt, encryptSignal, decryptSignal, encryptFile, decryptFile, fileCipher, reset };
})();
