// Automatische Erkennung: findet Controller-Symbole, die noch niemand gelernt hat.
// 1. Grafikkarte: sucht in mehreren Groessen nach den Beschriftungen A, B, X, Y, LB, RB, LT, RT (gezeichnet in
//    ueblichen Schriften, Helligkeit und Farbe egal).
// 2. Gegenpruefung je Fundstelle: Passt eine andere Beschriftung genauso gut? Steht die Schrift frei auf einer
//    Flaeche? Umgibt sie ein Kreis oder Kasten, also eine Taste?
// 3. Wer zweimal nacheinander an derselben Stelle besteht, wird als Ausschnitt gelernt. Ab dann findet die
//    genaue Suche (hints.js) das Symbol in jedem Bild, auch wenn es sich bewegt.

const AUTO_CAP = 16, AUTO_MARGIN = 4;
const AUTO_TARGETS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT'];
// Was aehnlich aussieht, aber keine dieser Tasten ist
const AUTO_DECOYS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'L', 'R', 'K', 'V', 'H', 'D', 'P', 'E', 'F', 'S', 'W', 'M', 'N', 'T', 'O', 'LS', 'RS', 'L3', 'R3', 'L1', 'R1', 'L2', 'R2'];
// Formregeln fuer die vier Buchstabentasten, Lage im Buchstaben von 0 (links, oben) bis 1 (rechts, unten):
// ink = dort muss Farbe sein, clear = dort darf keine sein. Wer die Regeln verletzt, wird nicht gelernt.
// beats = Zeichen, die die Regeln sicher ausschliessen und deshalb beim Vergleich nicht mehr zaehlen:
// ein B hat links einen durchgehenden Stamm mit Ecken, eine 8 nicht. Bewusst knapp gehalten, damit
// auch ungewoehnliche Schriften bestehen.
const AUTO_RULES = {
  // Das A hat ueber dem Querstrich ein Loch: Ein ausgefuellter Pfeil (Kompass, Wegweiser) hat dort ueberall Farbe.
  // Wo das Loch genau sitzt, haengt von der Schrift ab; deshalb genuegt eine freie Stelle (hole) auf der Mittellinie.
  A: { ink: [], clear: [[.06, .06], [.94, .06], [.5, .95], [-.18, .5], [1.18, .5]], hole: [[.5, .36], [.5, .44], [.5, .52], [.5, .6]], beats: [] },
  B: { ink: [[.12, .1], [.12, .5], [.12, .9]], clear: [[-.18, .5]], beats: ['8', '3', '0', 'O', 'S'] },
  // Links und rechts neben dem Buchstaben muss Tastenflaeche sein: ein K, dessen Schraegen wie ein X passen,
  // verraet sich durch seinen Stamm links daneben.
  X: { ink: [[.5, .5]], clear: [[.06, .5], [.94, .5], [.5, .06], [.5, .94], [-.18, .5], [1.18, .5]], beats: [] },
  Y: { ink: [[.5, .9]], clear: [[.14, .9], [.86, .9], [.5, .05], [-.18, .5], [1.18, .5]], beats: [] },
};
// Die ersten drei Schriften sucht auch die Grafikkarte, alle sechs die Gegenpruefung
const AUTO_FONTS = ["700 %px 'Segoe UI'", '700 %px Arial', '600 %px Bahnschrift', '700 %px Tahoma', '700 %px Calibri', "400 %px 'Segoe UI'"];
// Vergroesserung des Bildes je Durchgang, bezogen auf 1080 Zeilen: deckt Schrifthoehen von etwa 8 bis 44
// Bildpunkten ab (bei 1440 Zeilen 11 bis 58). Die kleinste Stufe ist noetig: GTA VI zeichnet seine Tasten klein.
const AUTO_SCALES = [1.75, 1.45, 1.21, 1.0, 0.83, 0.69, 0.58, 0.48, 0.4];

// Stil eines gelernten Symbols: -1 dunkle Schrift auf heller Taste, +1 helle Schrift auf dunkler Taste, 0 unklar.
// Die Tastenflaeche nimmt in der Mitte den groesseren Teil ein, die Schrift den kleineren. Also zaehlt, ob die
// Ausreisser vom mittleren Helligkeitswert nach oben oder nach unten liegen.
const autoStyleMemo = new Map();
function autoStyle(g) {
  const key = g.w + 'x' + g.h + g.d.slice(0, 48) + g.d.length;
  if (autoStyleMemo.has(key)) return autoStyleMemo.get(key);
  const b = atob(g.d), v = [];
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const dx = (x + .5) / g.w - .5, dy = (y + .5) / g.h - .5;
    if (dx * dx + dy * dy > .16) continue;
    const i = (y * g.w + x) * 3;
    v.push(b.charCodeAt(i) * .299 + b.charCodeAt(i + 1) * .587 + b.charCodeAt(i + 2) * .114);
  }
  v.sort((p, q) => p - q);
  const med = v[v.length >> 1], down = med - v[Math.floor(v.length * .06)], up = v[Math.floor(v.length * .94)] - med;
  const style = Math.max(up, down) < 45 ? 0 : up > down * 1.6 ? 1 : down > up * 1.6 ? -1 : 0;
  if (autoStyleMemo.size > 400) autoStyleMemo.clear();
  autoStyleMemo.set(key, style);
  return style;
}

const WGSL_RESIZE = `
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba8unorm, write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(dst);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let uv = (vec2f(id.xy) + 0.5) / vec2f(size);
  let q = 0.25 / vec2f(size);   // vier Abtastungen je Zielpunkt glaetten beim Verkleinern
  let c = textureSampleLevel(src, smp, uv + vec2f(-q.x, -q.y), 0).rgb + textureSampleLevel(src, smp, uv + vec2f(q.x, -q.y), 0).rgb
        + textureSampleLevel(src, smp, uv + vec2f(-q.x, q.y), 0).rgb + textureSampleLevel(src, smp, uv + vec2f(q.x, q.y), 0).rgb;
  textureStore(dst, id.xy, vec4f(c * 0.25, 1.0));
}`;

// Zeichnet eine Beschriftung so, dass Grossbuchstaben AUTO_CAP hoch sind. Ergebnis mit Rand, Schrift = 1.
function autoRender(text, font) {
  const c = new OffscreenCanvas(200, 90), g = c.getContext('2d', { willReadFrequently: true });
  g.font = font.replace('%', 100);
  const ratio = g.measureText('H').actualBoundingBoxAscent / 100;
  if (!(ratio > 0.3)) return null;
  g.fillStyle = '#000'; g.fillRect(0, 0, 200, 90);
  g.fillStyle = '#fff'; g.font = font.replace('%', (AUTO_CAP / ratio).toFixed(2)); g.textBaseline = 'alphabetic'; g.fillText(text, 40, 55);
  const d = g.getImageData(0, 0, 200, 90).data;
  let x0 = 200, x1 = -1, y0 = 90, y1 = -1;
  for (let y = 0; y < 90; y++) for (let x = 0; x < 200; x++) if (d[(y * 200 + x) * 4] > 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const M = AUTO_MARGIN, w = x1 - x0 + 1 + 2 * M, h = y1 - y0 + 1 + 2 * M, L = new Float32Array(w * h), W = new Float32Array(w * h), D = new Float32Array(w * h), single = text.length === 1;
  let sw = 0, st = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    L[i] = d[((y0 - M + y) * 200 + x0 - M + x) * 4] / 255;
    // Einzelne Buchstaben stehen meist in einem Kreis: Ecken des Rechtecks laegen schon ausserhalb der Taste
    W[i] = single ? (Math.hypot((x + .5) / w * 2 - 1, (y + .5) / h * 2 - 1) <= 1 ? 1 : 0) : 1;
    sw += W[i]; st += W[i] * L[i];
  }
  let norm = 0;
  for (let i = 0; i < L.length; i++) { D[i] = W[i] * (L[i] - st / sw); norm += W[i] * (L[i] - st / sw) ** 2; }
  return { text, w, h, L, W, D, sw, norm };
}

// Vorlage fuer die Suche auf der Grafikkarte, im Format der gelernten Symbole
function autoGlyph(t) {
  const rgb = new Uint8Array(t.w * t.h * 3), m = new Uint8Array(t.w * t.h);
  for (let i = 0; i < t.w * t.h; i++) { rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = Math.round(t.L[i] * 255); m[i] = Math.round(t.W[i] * 255); }
  return { b: t.text, w: t.w, h: t.h, fh: 1, d: bytesToB64(rgb), m: bytesToB64(m), ring: t.text.length === 1 };
}

// Helligkeit an einer Stelle des Bildes (Bildkoordinaten), -1 ausserhalb des gelesenen Ausschnitts
function autoSample(reg, fx, fy) {
  const x = fx - reg.x - .5, y = fy - reg.y - .5;
  if (x < 0 || y < 0 || x > reg.w - 1.001 || y > reg.h - 1.001) return -1;
  const x0 = x | 0, y0 = y | 0, tx = x - x0, ty = y - y0, i = y0 * reg.w + x0, L = reg.L;
  return (L[i] * (1 - tx) + L[i + 1] * tx) * (1 - ty) + (L[i + reg.w] * (1 - tx) + L[i + reg.w + 1] * tx) * ty;
}

// Uebereinstimmung (-1 bis 1) der Vorlage t mit dem Bild: Mitte (cx, cy), k Bildpunkte je Vorlagenpunkt.
// Das Vorzeichen sagt, ob die Schrift heller (+) oder dunkler (-) als ihr Grund ist.
function autoScore(reg, t, cx, cy, k) {
  let si = 0, sii = 0, sdi = 0;
  const fine = k >= 1.4, q = k / 4;
  for (let v = 0; v < t.h; v++) {
    const fy = cy + (v + .5 - t.h / 2) * k;
    for (let u = 0; u < t.w; u++) {
      const i = v * t.w + u, w = t.W[i];
      if (!w) continue;
      const fx = cx + (u + .5 - t.w / 2) * k;
      let l = fine ? (autoSample(reg, fx - q, fy - q) + autoSample(reg, fx + q, fy - q) + autoSample(reg, fx - q, fy + q) + autoSample(reg, fx + q, fy + q)) / 4 : autoSample(reg, fx, fy);
      if (l < 0) return 0;
      si += w * l; sii += w * l * l; sdi += t.D[i] * l;
    }
  }
  const vi = sii - si * si / t.sw;
  return vi < 0.0015 * t.sw ? 0 : sdi / Math.sqrt(t.norm * vi);
}

class AutoFinder {
  constructor(engine) { this.e = engine; this.busy = false; this.pending = []; this.levels = []; this.size = ''; this.last = {}; this.seen = new Map(); this.pause = 35; this.style = 0; }

  async init() {
    const d = this.e.dev;
    this.pResize = await d.createComputePipelineAsync({ layout: 'auto', compute: { module: d.createShaderModule({ code: WGSL_RESIZE }), entryPoint: 'main' } });
    this.cpu = {};
    for (const text of [...AUTO_TARGETS, ...AUTO_DECOYS]) this.cpu[text] = AUTO_FONTS.map(f => autoRender(text, f)).filter(Boolean);
    this.det = new GlyphDetector(this.e, true);
    await this.det.init();
    // Locker eingestellt: hier wird nur vorsortiert, entschieden wird in der Gegenpruefung
    // a und b nicht lockerer: sonst laeuft in unruhigen Bildern die Liste der Verdachtsstellen ueber
    Object.assign(this.det.thr, { a: 0.45, b: 0.58, c: 0.64, p: -2 });
    this.det.setGlyphs(AUTO_TARGETS.flatMap(text => this.cpu[text].slice(0, 3).map(autoGlyph)), 1);
  }

  ensure(w, h) {
    if (this.size === w + 'x' + h) return;
    const d = this.e.dev, T = GPUTextureUsage;
    for (const t of this.owned || []) t.destroy();
    const mk = (tw, th, format, usage) => { const t = d.createTexture({ size: [tw, th], format, usage }); this.owned.push(t); return t; };
    this.owned = []; this.size = w + 'x' + h; this.w = w; this.h = h;
    this.snap = mk(w, h, 'rgba8unorm', T.TEXTURE_BINDING | T.COPY_DST | T.COPY_SRC);
    this.levels = AUTO_SCALES.map(s0 => {
      const s = s0 * 1080 / h, lw = Math.round(w * s), lh = Math.round(h * s);
      return { s, w: lw, h: lh, color: mk(lw, lh, 'rgba8unorm', T.TEXTURE_BINDING | T.STORAGE_BINDING), lum: mk(Math.ceil(lw / 2), Math.ceil(lh / 2), 'rgba16float', T.TEXTURE_BINDING | T.STORAGE_BINDING) };
    });
    this.pending = [];
  }

  // Liest Ausschnitte des eingefrorenen Bildes zurueck (fuer die Gegenpruefung)
  async regions(boxes) {
    const d = this.e.dev, enc = d.createCommandEncoder(), bufs = [];
    for (const b of boxes) {
      const bpr = Math.ceil(b.w * 4 / 256) * 256, buf = d.createBuffer({ size: bpr * b.h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      enc.copyTextureToBuffer({ texture: this.snap, origin: { x: b.x, y: b.y } }, { buffer: buf, bytesPerRow: bpr }, [b.w, b.h]);
      bufs.push([buf, bpr]);
    }
    d.queue.submit([enc.finish()]);
    await Promise.all(bufs.map(([buf]) => buf.mapAsync(GPUMapMode.READ)));
    return boxes.map((b, n) => {
      const [buf, bpr] = bufs[n], src = new Uint8Array(buf.getMappedRange()), L = new Float32Array(b.w * b.h), rgb = new Uint8Array(b.w * b.h * 3);
      for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
        const o = y * bpr + x * 4, i = y * b.w + x;
        rgb[i * 3] = src[o]; rgb[i * 3 + 1] = src[o + 1]; rgb[i * 3 + 2] = src[o + 2];
        L[i] = (src[o] + src[o + 1] + src[o + 2]) / 765;   // alle Farben gleich gewichtet: ein rotes B zaehlt wie ein gruenes A
      }
      buf.destroy();
      return Object.assign({ L, rgb }, b);
    });
  }

  // Gegenpruefung einer Fundstelle. Liefert das gelernte Symbol mit Rahmen oder null.
  verify(reg, cand) {
    // 1. Lage und Groesse verfeinern, beste Schrift waehlen
    let best = { s: 0 };
    for (const sc of [0.86, 0.93, 1, 1.07, 1.15]) {
      const k = cand.cap * sc / AUTO_CAP;
      for (const dy of [-.6, 0, .6]) for (const dx of [-.6, 0, .6]) for (const t of this.cpu[cand.b]) {
        const s = autoScore(reg, t, cand.cx + dx * k, cand.cy + dy * k, k);
        if (Math.abs(s) > Math.abs(best.s)) best = { s, k, cx: cand.cx + dx * k, cy: cand.cy + dy * k, t };
      }
    }
    if (Math.abs(best.s) < this.minScore) return this.reject(cand, 'passt nicht genug', best.s);
    // Helligkeit von Schrift und Grund an dieser Stelle
    const { cx, cy, k, t } = best, cap = k * AUTO_CAP;
    let fg = 0, fgN = 0, bg = 0, bgN = 0;
    for (let v = 0; v < t.h; v++) for (let u = 0; u < t.w; u++) {
      const i = v * t.w + u; if (!t.W[i]) continue;
      const l = autoSample(reg, cx + (u + .5 - t.w / 2) * k, cy + (v + .5 - t.h / 2) * k);
      if (t.L[i] > .7) { fg += l; fgN++; } else if (t.L[i] < .15) { bg += l; bgN++; }
    }
    fg /= fgN; bg /= bgN;
    const contrast = Math.abs(fg - bg), isBg = l => l >= 0 && Math.abs(l - bg) < contrast * .45, edge = Math.max(0.035, contrast * .18);
    if (contrast < 0.12) return this.reject(cand, 'zu wenig Kontrast', best.s);
    // Ein Spiel zeichnet seine Tasten einheitlich. Ist der Stil bekannt (dunkle Schrift auf heller Taste oder
    // umgekehrt), faellt heraus, was andersherum aussieht: etwa weisse Pfeile oder Schrift auf dunklem Grund.
    if (this.style && Math.sign(fg - bg) !== this.style) return this.reject(cand, 'anderer Stil als die bekannten Tasten', best.s);
    // 2a. Formregeln je Buchstabe: wo Farbe sein muss und wo keine sein darf. Das trennt Zeichen, die sich
    // im Ganzen sehr aehnlich sehen (B und 8, X und K, Y und V), unabhaengig von der Schrift.
    const rule = AUTO_RULES[cand.b], hw = (t.w / 2 - AUTO_MARGIN) * k, hh = (t.h / 2 - AUTO_MARGIN) * k;
    const ink = (u, v) => {
      let n = 0;
      for (const [ox, oy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) { const l = autoSample(reg, cx + (u * 2 - 1) * hw + ox * k * .6, cy + (v * 2 - 1) * hh + oy * k * .6); if (Math.abs(l - fg) < Math.abs(l - bg)) n++; }
      return n >= 3;
    };
    if (rule && !(rule.ink.every(p => ink(p[0], p[1])) && rule.clear.every(p => !ink(p[0], p[1])) && (!rule.hole || rule.hole.some(p => !ink(p[0], p[1]))))) return this.reject(cand, 'Form passt nicht zu ' + cand.b, best.s);
    // 2b. Passt eine andere Beschriftung aehnlich gut, ist die Sache nicht eindeutig
    let rival = 0, rivalText = '', twin = 0, twinText = '';
    for (const [text, list] of Object.entries(this.cpu)) {
      if (text === cand.b) continue;
      const close = rule && rule.beats.includes(text);
      for (let f = 0; f < 3 && f < list.length; f++) for (const dx of [-.6, 0, .6]) {
        const s = Math.abs(autoScore(reg, list[f], cx + dx * k, cy, k));
        if (close) { if (s > twin) { twin = s; twinText = text; } } else if (s > rival) { rival = s; rivalText = text; }
      }
    }
    // Je schlechter die eigene Uebereinstimmung, desto deutlicher muss der Abstand zum naechstbesten sein
    const need = this.minMargin + Math.max(0, 0.9 - Math.abs(best.s)) * 0.5;
    if (Math.abs(best.s) - rival < need) return this.reject(cand, 'koennte auch ' + rivalText + ' sein', best.s);
    // Fast gleich aussehende Zeichen (B und 8) trennt kein grosser Abstand: hier reicht es, klar vorn zu liegen
    if (Math.abs(best.s) - twin < 0.005) return this.reject(cand, 'ist eher ' + twinText, best.s);
    // 3. und 4. Freistehend auf einer Flaeche und von einer Tastenform umgeben
    let box = null;
    if (cand.b.length === 1) {
      // Rand der Taste: von der Mitte in 40 Richtungen nach aussen bis zur ersten Kante. Bei runden Tasten liegt
      // sie ueberall gleich weit, bei Kaestchen in den Ecken weiter aussen, gegenueber aber gleich weit.
      const rad = [];
      let inside = 0, paired = 0;
      for (let a = 0; a < 40; a++) {
        const c = Math.cos(a * Math.PI / 20), s = Math.sin(a * Math.PI / 20);
        if (isBg(autoSample(reg, cx + c * cap * .74, cy + s * cap * .74))) inside++;
        let hit = 0;
        for (let r = cap * .8; r <= cap * 1.95 && !hit; r += .5) {
          const l0 = autoSample(reg, cx + c * (r - 1.5), cy + s * (r - 1.5)), l1 = autoSample(reg, cx + c * (r + 1.5), cy + s * (r + 1.5));
          if (!isBg(l0)) break;   // vor dem Rand kam etwas anderes als Tastenflaeche
          if (l1 >= 0 && Math.abs(l1 - l0) >= edge) hit = r;
        }
        rad.push(hit);
      }
      const got = rad.filter(Boolean);
      for (let a = 0; a < 20; a++) if (rad[a] && rad[a + 20] && Math.abs(rad[a] - rad[a + 20]) <= cap * .22) paired++;
      if (inside < 34 || got.length < 35 || paired < 16 || Math.max(...got) > Math.min(...got) * 1.65) return this.reject(cand, 'keine Taste darum', best.s);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;   // Rahmen: aeusserste Randpunkte
      rad.forEach((r, a) => {
        if (!r) return;
        const px = cx + Math.cos(a * Math.PI / 20) * (r + 1.5), py = cy + Math.sin(a * Math.PI / 20) * (r + 1.5);
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      });
      box = { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1) - Math.floor(x0), h: Math.ceil(y1) - Math.floor(y0) };
    } else {
      // Kasten um die Beschriftung: nach allen vier Seiten bis zur ersten durchgehenden Kante gehen
      const hw = (t.w / 2 - AUTO_MARGIN) * k, hh = (t.h / 2 - AUTO_MARGIN) * k, side = [];
      for (const [nx, ny] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        // Erst ein Stueck hinter der Schrift beginnen, sonst zaehlt deren eigene Kante. Schultertasten sind
        // breit: seitlich weiter suchen als nach oben und unten.
        const half = nx ? hh : hw, start = (nx ? hw : hh) + cap * .3, reach = cap * (nx ? 2.2 : 1.3);
        let found = 0;
        for (let d = start; d <= start + reach && !found; d += .5) {
          let edges = 0, clear = 0;
          for (let j = 0; j < 14; j++) {
            const o = (j / 13 * 2 - 1) * half, px = cx + nx * d + (nx ? 0 : o), py = cy + ny * d + (ny ? 0 : o);
            const l0 = autoSample(reg, px - nx * 1.5, py - ny * 1.5), l1 = autoSample(reg, px + nx * 1.5, py + ny * 1.5);
            if (isBg(l0)) { clear++; if (l1 >= 0 && Math.abs(l1 - l0) >= edge) edges++; }
          }
          if (edges >= 10) found = d; else if (clear < 11) break; // vor dem Rand kam etwas anderes als Tastenflaeche
        }
        if (!found) return this.reject(cand, 'kein Kasten darum', best.s);
        side.push(Math.ceil(found + 1.5));
      }
      box = { x: Math.round(cx - side[0]), y: Math.round(cy - side[2]), w: side[0] + side[1], h: side[2] + side[3] };
    }
    if (box.x < reg.x || box.y < reg.y || box.x + box.w > reg.x + reg.w || box.y + box.h > reg.y + reg.h || box.w > 160 || box.h > 160) return this.reject(cand, 'Rahmen passt nicht', best.s);
    return { b: cand.b, cx, cy, cap, box, score: Math.abs(best.s), rival, rivalText };
  }

  reject(cand, why, s) { this.last.rejected.push(`${cand.b}@${Math.round(cand.cx)},${Math.round(cand.cy)} ${why} (${Math.abs(s).toFixed(2)})`); return null; }

  // Durchsucht ein Bild (GPUTexture in Bildgroesse). covered(x, y) sagt, ob die Stelle schon ein gelerntes
  // Symbol ist. Liefert neu gelernte Symbole: [{ b, w, h, fh, d, auto: 1, x, y }].
  async sweep(src, w, h, covered) {
    if (this.busy || this.e.dead) return [];
    this.busy = true;
    const t0 = performance.now();
    try {
      const d = this.e.dev;
      this.ensure(w, h);
      this.last = { rejected: [], found: 0, raw: 0 };
      this.minScore = 0.72; this.minMargin = 0.045;
      const enc = d.createCommandEncoder();
      enc.copyTextureToTexture({ texture: src }, { texture: this.snap }, [w, h]);  // Bild einfrieren
      d.queue.submit([enc.finish()]);
      let found = [];
      for (const lv of this.levels) {
        const e2 = d.createCommandEncoder();
        this.e.pass(e2, this.pResize, [this.e.smp, this.snap, lv.color], [lv.w, lv.h]);
        this.e.pass(e2, this.e.pDown, [this.e.smp, lv.color, lv.lum], [lv.lum.width, lv.lum.height]);
        d.queue.submit([e2.finish()]);
        let hits = null;
        for (let i = 0; i < 40 && !hits; i++) { hits = await this.det.run(lv.color, lv.lum); if (!hits) await new Promise(r => setTimeout(r, 5)); }
        this.last.raw += this.det.last.raw; this.last.cands = Math.max(this.last.cands || 0, this.det.last.b);
        for (const q of hits || []) found.push({ b: q.btn, cx: (q.x + q.w / 2) / lv.s, cy: (q.y + q.h / 2) / lv.s, cap: AUTO_CAP / lv.s, score: q.score });
        // Die Groessen nicht am Stueck rechnen: sonst stockt die Bildglaettung fuer einen Moment
        if (this.pause) await new Promise(r => setTimeout(r, this.pause));
      }
      // Dieselbe Stelle wird in mehreren Groessen und Schriften gefunden: je Beschriftung die beste behalten.
      // Verschiedene Beschriftungen an einer Stelle bleiben alle im Rennen (das B in "RB" ist kein B).
      found.sort((p, q) => q.score - p.score);
      const kept = [];
      for (const f of found) if (!kept.some(k => k.b === f.b && Math.hypot(k.cx - f.cx, k.cy - f.cy) < Math.max(k.cap, f.cap) * .9)) kept.push(f);
      // Was gerade erst durchgefallen ist, nicht bei jedem Durchgang neu pruefen (das Meiste im Bild steht still)
      const now = performance.now(), key = f => `${f.b}@${Math.round(f.cx / 6)},${Math.round(f.cy / 6)}`;
      if (this.seen.size > 3000) this.seen.clear();
      const todo = kept.filter(f => (!covered || !covered(f.cx, f.cy)) && !(this.seen.get(key(f)) > now)).slice(0, 40);
      this.last.found = kept.length;
      this.last.top = kept.slice(0, 60).map(f => `${f.b}@${Math.round(f.cx)},${Math.round(f.cy)}:${f.score.toFixed(2)}`);
      const regs = await this.regions(todo.map(f => {
        const half = Math.ceil(f.cap * 3.6), x = Math.max(0, Math.round(f.cx) - half), y = Math.max(0, Math.round(f.cy) - half);
        return { x, y, w: Math.min(w, Math.round(f.cx) + half) - x, h: Math.min(h, Math.round(f.cy) + half) - y };
      }));
      const ok = [];
      for (let i = 0; i < todo.length; i++) {
        if (ok.some(v => Math.hypot(v.cx - todo[i].cx, v.cy - todo[i].cy) < v.cap)) continue;   // Stelle ist schon vergeben
        const v = this.verify(regs[i], todo[i]);
        if (v) ok.push(Object.assign(v, { reg: regs[i] })); else this.seen.set(key(todo[i]), now + 12000);
        await new Promise(r => setTimeout(r, this.pause ? 4 : 0)); // dem Bildaufbau zwischendurch Luft lassen
      }
      // Erst lernen, was in zwei Durchgaengen nacheinander an derselben Stelle bestanden hat
      const learned = [];
      for (const v of ok) {
        if (!this.pending.some(p => p.b === v.b && Math.hypot(p.cx - v.cx, p.cy - v.cy) < 3 && Math.abs(p.cap / v.cap - 1) < .12)) continue;
        const { box, reg } = v, rgb = new Uint8Array(box.w * box.h * 3);
        for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) for (let c = 0; c < 3; c++) rgb[(y * box.w + x) * 3 + c] = reg.rgb[((box.y - reg.y + y) * reg.w + box.x - reg.x + x) * 3 + c];
        learned.push({ b: v.b, w: box.w, h: box.h, fh: h, d: bytesToB64(rgb), auto: 1, x: box.x, y: box.y, score: v.score });
      }
      this.pending = ok.map(v => ({ b: v.b, cx: v.cx, cy: v.cy, cap: v.cap }));
      this.last.ok = ok.map(v => `${v.b}@${Math.round(v.cx)},${Math.round(v.cy)} ${v.score.toFixed(2)} (naechstbestes ${v.rivalText} ${v.rival.toFixed(2)})`);
      this.last.ms = Math.round(performance.now() - t0);
      return learned;
    } catch (err) { this.last.error = String(err); return []; } finally { this.busy = false; }
  }
}
