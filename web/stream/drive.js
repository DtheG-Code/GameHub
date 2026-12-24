// Erkennt am Bild, ob gerade gefahren wird, und meldet, wann die Steuerung umgestellt werden soll.
// Die App kennt die Anzeigen eines Spiels nicht, sie lernt sie: Schaltet der Spieler mit der Feststelltaste um,
// merkt sie sich, welche festen Kanten (Umrisse von Anzeigen, Symbolen, Schrift) danach am Bildrand stehen.
// Das bewegte Spielbild faellt dabei heraus: Es zaehlt nur, was ueber viele verschiedene Bilder an derselben
// Stelle bleibt. Was nur beim Fahren oder nur zu Fuss da ist, dient spaeter als Erkennungszeichen.
const DRIVE_W = 480, DRIVE_H = 270;   // Arbeitsgroesse: klein genug fuer wenige Millisekunden, gross genug fuer Umrisse
// Eine Kante gilt als "jetzt da", wenn sie in 7 der letzten 8 Bilder (0,8 s) stand. Bewegter Inhalt, etwa das
// Innere einer Minikarte, hat zwar oft Kanten, aber selten so durchgehend an derselben Stelle.
const DRIVE_RING = 8;
const DRIVE_MIN = 40;                 // so viele eigene Kantenpunkte braucht ein Zustand mindestens
const DRIVE_KEEP = 24;                // so viele unterschiedliche Bilder fliessen in das Lernen ein
const DRIVE_LO = 20, DRIVE_HI = 36;   // Kantenstaerke: beim Wiedererkennen nachsichtig, beim Lernen streng

// Bringt das Helligkeitsbild der Glaettung (halbe Bildgroesse) auf die Arbeitsgroesse. Die Kantenstaerke wird
// vorher in der feineren Aufloesung bestimmt und je Zielpunkt die staerkste behalten: So ueberleben auch duenne
// Umrisse und kleine Schrift das Verkleinern. Ausgabe: r = Kantenstaerke, g = mittlere Helligkeit.
const WGSL_DRIVE = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba8unorm, write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let ds = textureDimensions(dst);
  if (id.x >= ds.x || id.y >= ds.y) { return; }
  let ss = vec2i(textureDimensions(src));
  let k = vec2f(ss) / vec2f(ds);
  let a = vec2i(vec2f(id.xy) * k);
  let b = max(a + 1, vec2i((vec2f(id.xy) + 1.0) * k));
  var e = 0.0; var l = 0.0; var n = 0.0;
  for (var y = a.y; y < b.y; y++) {
    for (var x = a.x; x < b.x; x++) {
      let p = min(vec2i(x, y), ss - 2);
      let c = textureLoad(src, p, 0).r;
      e = max(e, abs(textureLoad(src, p + vec2i(1, 0), 0).r - c) + abs(textureLoad(src, p + vec2i(0, 1), 0).r - c));
      l += c; n += 1.0;
    }
  }
  textureStore(dst, id.xy, vec4f(min(e, 1.0), l / n, 0.0, 1.0));
}`;
const driveBits = {
  pack(a) {
    const b = new Uint8Array(Math.ceil(a.length / 8)); let s = '';
    for (let i = 0; i < a.length; i++) if (a[i]) b[i >> 3] |= 1 << (i & 7);
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    return btoa(s);
  },
  unpack(s, n) {
    const t = atob(s), a = new Uint8Array(n);
    for (let i = 0; i < n; i++) a[i] = (t.charCodeAt(i >> 3) >> (i & 7)) & 1;
    return a;
  },
};

class DriveSense {
  constructor() {
    const W = DRIVE_W, H = DRIVE_H, n = W * H;
    this.lum = new Uint8Array(n); this.edge = new Uint8Array(n); this.keep = new Uint8Array(n);
    this.ring = Array.from({ length: DRIVE_RING }, () => new Uint8Array(n));
    this.cnt = new Uint8Array(n); this.at = 0; this.filled = 0;
    // Anzeigen stehen am Rand. Die Bildmitte bleibt aussen vor: Dort steht beim Fahren das eigene Fahrzeug,
    // das je nach Wagen anders aussieht und nichts ueber den Zustand sagt.
    this.zone = new Uint8Array(n); this.zoneN = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (x < W * .27 || x >= W * .73 || y < H * .15) { this.zone[y * W + x] = 1; this.zoneN++; }
    this.idx = new Int32Array(this.zoneN);
    for (let i = 0, k = 0; i < n; i++) if (this.zone[i]) this.idx[k++] = i;
    this.proto = { drive: null, foot: null };   // sicher vorhandene Kanten je Zustand
    this.loose = { drive: null, foot: null };   // alles, was im Zustand oefter eine Kante zeigt, auch schwach
    this.uniq = { drive: new Int32Array(0), foot: new Int32Array(0) }; this.common = new Int32Array(0);
    this.learn = null; this.hold = 0; this.lastAt = 0; this.key = '';
    this.streak = { cls: null, n: 0 }; this.last = {};
  }

  // Gespeicherte Erkennungszeichen laden; bei gleichem Inhalt bleibt alles, wie es ist
  load(sig) {
    const key = sig && sig.w === DRIVE_W && sig.h === DRIVE_H ? (sig.d || '') + '|' + (sig.f || '') + '|' + (sig.dl || '') + '|' + (sig.fl || '') : '';
    if (key === this.key) return;
    this.key = key; this.learn = null; this.streak = { cls: null, n: 0 };
    const n = DRIVE_W * DRIVE_H, get = s => { try { return s ? driveBits.unpack(s, n) : null; } catch (e) { return null; } };
    this.proto = { drive: key ? get(sig.d) : null, foot: key ? get(sig.f) : null };
    this.loose = { drive: key ? get(sig.dl) : null, foot: key ? get(sig.fl) : null };
    this.index();
  }

  save() {
    const p = a => a ? driveBits.pack(a) : '', sig = { w: DRIVE_W, h: DRIVE_H, d: p(this.proto.drive), f: p(this.proto.foot), dl: p(this.loose.drive), fl: p(this.loose.foot) };
    this.key = sig.d + '|' + sig.f + '|' + sig.dl + '|' + sig.fl;
    return sig;
  }

  reset() { this.proto = { drive: null, foot: null }; this.loose = { drive: null, foot: null }; this.learn = null; this.key = ''; this.index(); }

  // Der Spieler hat selbst umgeschaltet: Das ist die Auskunft, was gerade stimmt. Kurz warten, bis das Spiel
  // seine Anzeigen umgestellt hat (Einsteigen dauert), dann lernen.
  label(profile, now) {
    this.learn = { profile, startAt: now + 2500, kept: 0, acc: new Uint8Array(DRIVE_W * DRIVE_H), lo: new Uint8Array(DRIVE_W * DRIVE_H) };
    this.streak = { cls: null, n: 0 };
  }

  index() {
    const W = DRIVE_W, n = W * DRIVE_H;
    const only = (a, b) => {
      const out = [];
      if (a && b) for (let i = W; i < n - W; i++) if (a[i] && !(b[i] || b[i - 1] || b[i + 1] || b[i - W] || b[i + W])) out.push(i);
      return Int32Array.from(out);
    };
    // Eigenes Zeichen eines Zustands: dort sicher vorhanden und im anderen auch schwach kaum je zu sehen
    this.uniq = { drive: only(this.proto.drive, this.loose.foot || this.proto.foot), foot: only(this.proto.foot, this.loose.drive || this.proto.drive) };
    // Was in beiden Zustaenden steht, zeigt nur an, ob die Anzeigen des Spiels ueberhaupt zu sehen sind
    const a = this.proto.drive, b = this.proto.foot, both = [];
    if (a && b) for (let i = W; i < n - W; i++) if (a[i] && b[i]) both.push(i);
    this.common = Int32Array.from(both);
  }

  get known() { return (this.proto.drive ? 1 : 0) + (this.proto.foot ? 1 : 0); }
  get ready() { return this.known === 2 && (this.uniq.drive.length >= DRIVE_MIN || this.uniq.foot.length >= DRIVE_MIN); }
  get status() { return this.learn ? 'lernt ' + this.learn.profile : this.ready ? 'aktiv' : this.known === 2 ? 'kein Unterschied' : this.known ? 'halb gelernt' : 'ungelernt'; }

  // Helligkeitsbild in Arbeitsgroesse von der Grafikkarte holen. Das laeuft nebenher und haelt nichts auf.
  async grab(e, slot) {
    if (this.eng !== e) {
      this.eng = e; this.pipe = null;
      const T = GPUTextureUsage, bpr = Math.ceil(DRIVE_W * 4 / 256) * 256;
      this.bpr = bpr;
      this.tex = e.tex(DRIVE_W, DRIVE_H, 'rgba8unorm', T.STORAGE_BINDING | T.COPY_SRC);
      this.buf = e.dev.createBuffer({ size: bpr * DRIVE_H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const pipe = await e.dev.createComputePipelineAsync({ layout: 'auto', compute: { module: e.dev.createShaderModule({ code: WGSL_DRIVE }), entryPoint: 'main' } });
      if (this.eng !== e) return null;
      this.pipe = pipe;
    }
    if (!this.pipe || e.dead) return null;
    const gen = e.gen, enc = e.dev.createCommandEncoder();
    e.pass(enc, this.pipe, [slot.lum[0], this.tex], [DRIVE_W, DRIVE_H]);
    enc.copyTextureToBuffer({ texture: this.tex }, { buffer: this.buf, bytesPerRow: this.bpr }, [DRIVE_W, DRIVE_H]);
    e.dev.queue.submit([enc.finish()]);
    await this.buf.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(this.buf.getMappedRange()), L = this.lum, E = this.edge, step = this.bpr;
    for (let y = 0, i = 0; y < DRIVE_H; y++) for (let x = 0, j = y * step; x < DRIVE_W; x++, j += 4, i++) { E[i] = src[j]; L[i] = src[j + 1]; }
    this.buf.unmap();
    return gen === e.gen;
  }

  // Ersatzweg ohne Bildglaettung: direkt vom Video. Teurer, deshalb seltener aufgerufen.
  async grabVideo(video) {
    if (!this.g) { const cv = document.createElement('canvas'); cv.width = DRIVE_W; cv.height = DRIVE_H; this.g = cv.getContext('2d', { willReadFrequently: true, alpha: false }); }
    const bmp = await createImageBitmap(video, { resizeWidth: DRIVE_W, resizeHeight: DRIVE_H, resizeQuality: 'medium' });
    this.g.drawImage(bmp, 0, 0); bmp.close();
    const px = this.g.getImageData(0, 0, DRIVE_W, DRIVE_H).data, L = this.lum, E = this.edge, idx = this.idx;
    for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
    for (let k = 0; k < idx.length; k++) { const i = idx[k]; E[i] = Math.min(255, Math.abs(L[i + 1] - L[i]) + Math.abs(L[i + DRIVE_W] - L[i])); }
    return true;
  }

  // Ein Bild auswerten. Liefert null oder { is } (erkannter Zustand), { learned, ready } oder { failed }.
  feed(now) {
    const L = this.lum, E = this.edge, t0 = performance.now(), idx = this.idx, m = idx.length;
    if (now - this.lastAt > 700) {   // Pause (Menue, Maus frei): von vorn zaehlen
      this.filled = 0; this.cnt.fill(0); this.ring.forEach(r => r.fill(0)); this.streak = { cls: null, n: 0 };
      if (this.learn) { this.learn.kept = 0; this.learn.acc.fill(0); this.learn.lo.fill(0); this.learn.startAt = Math.max(this.learn.startAt, now + 800); }
    }
    this.lastAt = now;
    const cnt = this.cnt, slot = this.ring[this.at], lr = this.learn && now >= this.learn.startAt ? this.learn : null;
    // Lernen nur aus Bildern, die sich vom letzten gezaehlten deutlich unterscheiden. Steht das Bild still,
    // sind auch Kanten der Spielwelt fest und von Anzeigen nicht zu trennen.
    let take = false;
    if (lr) {
      let moved = 0; const keep = this.keep;
      if (lr.kept) for (let k = 0; k < m; k++) { const i = idx[k]; if (Math.abs(L[i] - keep[i]) > 12) moved++; }
      take = !lr.kept || moved >= this.zoneN * .15;
    }
    for (let k = 0; k < m; k++) {
      const i = idx[k];
      const e = E[i], lo = e >= DRIVE_LO ? 1 : 0;
      cnt[i] += lo - slot[i]; slot[i] = lo;
      if (take) { if (e >= DRIVE_HI) lr.acc[i]++; if (lo) lr.lo[i]++; }
    }
    this.at = (this.at + 1) % DRIVE_RING; this.filled = Math.min(DRIVE_RING, this.filled + 1);
    if (take) { lr.kept++; this.keep.set(L); }
    this.last.ms = performance.now() - t0;
    if (lr && (lr.kept >= DRIVE_KEEP || now - lr.startAt > 30000)) return this.finish(now);
    if (this.learn || now < this.hold || this.filled < DRIVE_RING) return null;
    return this.classify();
  }

  finish(now) {
    const lr = this.learn, p = lr.profile, W = DRIVE_W, n = W * DRIVE_H;
    this.learn = null; this.hold = now + 1200; this.streak = { cls: null, n: 0 };
    if (lr.kept < 10) return { failed: p };
    const need = Math.ceil(lr.kept * .85), some = Math.ceil(lr.kept * .75), fresh = new Uint8Array(n), wide = new Uint8Array(n), old = this.proto[p], oldWide = this.loose[p];
    let count = 0;
    for (let i = 0; i < n; i++) { if (lr.acc[i] >= need) { fresh[i] = 1; count++; } if (lr.lo[i] >= some) wide[i] = 1; }
    this.proto[p] = fresh; this.loose[p] = wide;
    if (old) {
      // Schon einmal gelernt: nur behalten, was beide Male da war. So fallen Anzeigen heraus, die nur zeitweise
      // erscheinen. Bleibt dabei zu wenig uebrig, hat sich die Anzeige geaendert: dann gilt das Neue.
      const both = new Uint8Array(n); let c = 0;
      for (let i = W; i < n - W; i++) if (fresh[i] && (old[i] || old[i - 1] || old[i + 1] || old[i - W] || old[i + W])) { both[i] = 1; c++; }
      if (c >= count * .5 && c >= DRIVE_MIN) { this.proto[p] = both; count = c; if (oldWide) for (let i = 0; i < n; i++) wide[i] |= oldWide[i]; }
    }
    this.index();
    return { learned: p, ready: this.ready, points: count, own: this.uniq[p].length };
  }

  score(list) {
    const c = this.cnt, T = DRIVE_RING - 1, W = DRIVE_W;
    let hit = 0;
    for (let k = 0; k < list.length; k++) { const i = list[k]; if (c[i] >= T || c[i - 1] >= T || c[i + 1] >= T || c[i - W] >= T || c[i + W] >= T) hit++; }
    return list.length ? hit / list.length : 0;
  }

  classify() {
    if (!this.ready) return null;
    const ud = this.uniq.drive, uf = this.uniq.foot, hasD = ud.length >= DRIVE_MIN, hasF = uf.length >= DRIVE_MIN;
    const sd = this.score(ud), sf = this.score(uf), hasC = this.common.length >= DRIVE_MIN, sc = hasC ? this.score(this.common) : -1;
    let cls = null, need = 3;
    // Haben beide Zustaende eigene Zeichen, muss das eine da und das andere weg sein. Hat nur einer welche,
    // zaehlt fuer den anderen ihr Fehlen. Das gilt nur, solange die gemeinsamen Anzeigen zu sehen sind: Verdeckt
    // ein Menue oder eine Zwischensequenz alles, sagt das Fehlen nichts. Gibt es keine gemeinsamen Anzeigen,
    // muss das Fehlen deutlich laenger anhalten.
    const gone = hasC ? 6 : 20, seen = !hasC || sc >= .6;
    if (hasD && hasF) cls = sd >= .6 && sf <= .35 ? 'drive' : sf >= .6 && sd <= .35 ? 'foot' : null;
    else if (hasD) { cls = sd >= .6 ? 'drive' : sd <= .2 && seen ? 'foot' : null; if (cls === 'foot') need = gone; }
    else { cls = sf >= .6 ? 'foot' : sf <= .2 && seen ? 'drive' : null; if (cls === 'drive') need = gone; }
    this.last.sc = +sc.toFixed(2);
    Object.assign(this.last, { sd: +sd.toFixed(2), sf: +sf.toFixed(2), nd: ud.length, nf: uf.length, cls });
    if (cls && cls === this.streak.cls) this.streak.n++; else this.streak = { cls, n: cls ? 1 : 0 };
    return cls && this.streak.n >= need ? { is: cls } : null;
  }
}
