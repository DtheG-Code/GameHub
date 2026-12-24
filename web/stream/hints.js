// Tastensymbole: findet gelernte Controller-Symbole im Spielbild und legt die passende Taste darueber.
// Erkennung in Stufen auf der Grafikkarte: 8 Punkte im halben Bild -> 24 Punkte im vollen Bild
// -> vollstaendiger Farbvergleich -> Vergleich der Form. Nur was alle Stufen besteht, gilt als Treffer.

const HINT_CELL = 40, HINT_MAX = 32, HINT_HITS = 2048, HINT_CANDS = 262144;
const HINT_BUTTONS = {
  A: 'A', B: 'B', X: 'X', Y: 'Y', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT',
  LS: 'Linker Stick', RS: 'Rechter Stick', L3: 'Linker Stick drücken', R3: 'Rechter Stick drücken',
  UP: 'Steuerkreuz hoch', DOWN: 'Steuerkreuz runter', LEFT: 'Steuerkreuz links', RIGHT: 'Steuerkreuz rechts', DPAD: 'Steuerkreuz',
  VIEW: 'Ansicht', MENU: 'Menü', NONE: 'Ignoriert',
};

const WGSL_GLYPH = `
struct Tpl {
  size: vec4f,            // xy: Groesse im Bild, zw: Zellen des dichten Vergleichs
  stat: vec4f,            // x: Schrittweite, y: 1 = einzelner Buchstabe im Kreis (nur allgemeine Suche)
  a: array<vec4f, 8>,     // halbes Bild: Versatz xy, Sollwert z
  b: array<vec4f, 24>,    // volles Bild: Versatz xy, Sollwert z
};
struct U { count: u32, thrA: f32, thrB: f32, thrC: f32, thrP: f32, p0: f32, p1: f32, p2: f32 };
struct Hits { count: atomic<u32>, passQ: atomic<u32>, p1: u32, p2: u32, items: array<vec4f, ${HINT_HITS * 2}> };  // je Treffer zwei Eintraege
struct Cands { count: atomic<u32>, passA: atomic<u32>, p1: u32, p2: u32, items: array<vec4f, ${HINT_CANDS}> };
@group(0) @binding(0) var color: texture_2d<f32>;
@group(0) @binding(1) var lum: texture_2d<f32>;
@group(0) @binding(2) var fine: texture_2d_array<f32>;
@group(0) @binding(3) var<storage, read> T: array<Tpl, ${HINT_MAX}>;
@group(0) @binding(4) var<uniform> u: U;
@group(0) @binding(5) var<storage, read_write> hits: Hits;
@group(0) @binding(6) var smp: sampler;
@group(0) @binding(7) var<storage, read_write> cands: Cands;

// Bei der allgemeinen Suche zaehlt auch die umgekehrte Helligkeit: helle Schrift auf dunkel wie dunkle auf hell.
fn pol(v: f32) -> f32 { return select(v, abs(v), u.p0 > 0.5); }
// ... und die Farbe ist egal: alle Kanaele gleich gewichtet, sonst passt ein kraeftig rotes B schlecht zur grauen Vorlage.
fn gray(c: vec3f) -> vec3f { return select(c, vec3f((c.r + c.g + c.b) / 3.0), u.p0 > 0.5); }

// Allgemeine Suche: Rund um die Schrift muss ruhige Tastenflaeche liegen. Das sortiert Muster aus, die nur
// zufaellig wie ein Buchstabe aussehen (Fensterreihen, Gitter). Einzelne Buchstaben stehen in einem Kreis,
// dort wird auf einem Ring geprueft, sonst entlang des Randes der Vorlage.
fn calm(t: u32, base: vec2i, off: vec2f) -> bool {
  let size = T[t].size.xy; let ctr = vec2f(base) + off + size * 0.5; let inv = 1.0 / vec2f(textureDimensions(color));
  var lo = 1.0; var hi = 0.0;
  for (var i = 0; i < 16; i++) {
    let a = f32(i) * 0.3927; let dir = vec2f(cos(a), sin(a));
    let ring = dir * (size.y - 8.0) * 0.8;
    let edge = dir / max(abs(dir.x), abs(dir.y)) * (size * 0.5 - 1.0);
    let v = gray(textureSampleLevel(color, smp, (ctr + select(edge, ring, T[t].stat.y > 0.5)) * inv, 0).rgb).r;
    lo = min(lo, v); hi = max(hi, v);
  }
  if (hi - lo >= 0.12) { return false; }
  if (T[t].stat.y < 0.5) { return true; }
  // Einzelner Buchstabe: ringsum muss in aehnlichem Abstand der Rand der Taste liegen. Das passt auf runde
  // Tasten wie auf Kaestchen (dort liegt der Rand in den Ecken weiter aussen), nicht aber auf Zufallsmuster:
  // Deren Kanten liegen ungleichmaessig und nicht gegenueber im gleichen Abstand.
  let cap = size.y - 8.0;
  var rad: array<f32, 16>;
  var found = 0; var rmin = 99.0; var rmax = 0.0;
  for (var i = 0; i < 16; i++) {
    let a = f32(i) * 0.3927; let dir = vec2f(cos(a), sin(a));
    for (var k = 0; k < 12; k++) {
      let r = cap * (0.86 + 0.085 * f32(k));
      let v0 = gray(textureSampleLevel(color, smp, (ctr + dir * (r - 1.5)) * inv, 0).rgb).r;
      let v1 = gray(textureSampleLevel(color, smp, (ctr + dir * (r + 1.5)) * inv, 0).rgb).r;
      if (abs(v1 - v0) >= 0.04) { rad[i] = r; found++; rmin = min(rmin, r); rmax = max(rmax, r); break; }
    }
  }
  if (found < 14 || rmax > rmin * 1.65) { return false; }
  var paired = 0;
  for (var i = 0; i < 8; i++) { if (rad[i] > 0.0 && rad[i + 8] > 0.0 && abs(rad[i] - rad[i + 8]) <= cap * 0.2) { paired++; } }
  return paired >= 6;
}
// Gewichtete Uebereinstimmung (-1 bis 1) des Symbols t mit dem Bild an der Stelle base + off, in Farbe.
fn dense(t: u32, base: vec2i, off: vec2f, step: i32) -> f32 {
  let st = i32(T[t].stat.x); let fw = i32(T[t].size.z); let fh = i32(T[t].size.w);
  let inv = 1.0 / vec2f(textureDimensions(color));
  var sw = 0.0; var st1 = 0.0; var stt = 0.0; var si = 0.0; var sii = 0.0; var sti = 0.0;
  for (var fy = 0; fy < fh; fy += step) { for (var fx = 0; fx < fw; fx += step) {
    let tp = textureLoad(fine, vec2i(fx, fy), t, 0);
    let c = gray(textureSampleLevel(color, smp, (vec2f(base + vec2i(fx, fy) * st) + 0.5 + off) * inv, 0).rgb);
    sw += 3.0 * tp.a; st1 += tp.a * (tp.r + tp.g + tp.b); stt += tp.a * dot(tp.rgb, tp.rgb);
    si += tp.a * (c.r + c.g + c.b); sii += tp.a * dot(c, c); sti += tp.a * dot(tp.rgb, c);
  } }
  let vi = sii - si * si / sw; let vt = stt - st1 * st1 / sw;
  if (vi < 0.002 * sw || vt <= 0.0) { return -1.0; }
  return pol((sti - st1 * si / sw) / sqrt(vt * vi));
}

// Formvergleich: vergleicht die Kanten (Farbaenderung nach rechts und nach unten) statt der Flaechen.
// Ein Symbol mit gleicher Scheibe und gleicher Farbe, aber anderem Zeichen, faellt hier durch.
fn parts(t: u32, base: vec2i, off: vec2f) -> f32 {
  let st = i32(T[t].stat.x); let fw = i32(T[t].size.z); let fh = i32(T[t].size.w);
  let inv = 1.0 / vec2f(textureDimensions(color)); let top = vec2i(fw - 1, fh - 1);
  var stt = 0.0; var sii = 0.0; var sti = 0.0;
  for (var fy = 0; fy < fh; fy++) { for (var fx = 0; fx < fw; fx++) {
    let p = vec2i(fx, fy);
    let tl = textureLoad(fine, clamp(p - vec2i(1, 0), vec2i(0), top), t, 0); let tr = textureLoad(fine, clamp(p + vec2i(1, 0), vec2i(0), top), t, 0);
    let tu = textureLoad(fine, clamp(p - vec2i(0, 1), vec2i(0), top), t, 0); let td = textureLoad(fine, clamp(p + vec2i(0, 1), vec2i(0), top), t, 0);
    let w = min(min(tl.a, tr.a), min(tu.a, td.a));
    if (w <= 0.0) { continue; }
    let q = (vec2f(base + p * st) + 0.5 + off) * inv; let d = f32(st) * inv;
    let ix = textureSampleLevel(color, smp, q + vec2f(d.x, 0.0), 0).rgb - textureSampleLevel(color, smp, q - vec2f(d.x, 0.0), 0).rgb;
    let iy = textureSampleLevel(color, smp, q + vec2f(0.0, d.y), 0).rgb - textureSampleLevel(color, smp, q - vec2f(0.0, d.y), 0).rgb;
    let tx = tr.rgb - tl.rgb; let ty = td.rgb - tu.rgb;
    stt += w * (dot(tx, tx) + dot(ty, ty)); sii += w * (dot(ix, ix) + dot(iy, iy)); sti += w * (dot(tx, ix) + dot(ty, iy));
  } }
  if (stt <= 0.0 || sii <= 0.0) { return 0.0; }
  return pol(sti / sqrt(stt * sii));
}

// Schnelle Uebereinstimmung an 24 ausgewaehlten Punkten in Farbe, linke obere Ecke des Symbols bei q.
fn sparse(t: u32, q: vec2i) -> f32 {
  let fs = vec2i(textureDimensions(color));
  var bi = 0.0; var bii = 0.0; var bti = 0.0;
  for (var k = 0; k < 24; k++) {
    let tap = T[t].b[k]; let xy = i32(tap.w);
    let c = gray(textureLoad(color, clamp(q + vec2i(xy & 255, xy >> 8), vec2i(0), fs - 1), 0).rgb);
    bi += c.r + c.g + c.b; bii += dot(c, c); bti += dot(tap.rgb, c);
  }
  let vb = bii - bi * bi / 72.0;
  if (vb <= 0.03) { return -1.0; }
  return pol(bti / sqrt(vb));
}

// Durchgang 1, je Stelle im halben Bild: zwei schnelle Vorstufen, Verdachtsstellen kommen auf eine Liste.
@compute @workgroup_size(8,8) fn scan(@builtin(global_invocation_id) id: vec3u) {
  let hs = vec2i(textureDimensions(lum));
  let p = vec2i(id.xy);
  if (p.x >= hs.x || p.y >= hs.y) { return; }
  for (var t = 0u; t < u.count; t++) {
    // Stufe A: 8 Punkte im halben Bild sortieren fast alles aus
    var si = 0.0; var sii = 0.0; var sti = 0.0;
    for (var k = 0; k < 8; k++) {
      let tap = T[t].a[k];
      let v = textureLoad(lum, clamp(p + vec2i(tap.xy), vec2i(0), hs - 1), 0).r;
      si += v; sii += v * v; sti += tap.z * v;
    }
    let va = sii - si * si / 8.0;
    if (va < 0.004 || pol(sti) < u.thrA * sqrt(va)) { continue; }
    atomicAdd(&cands.passA, 1u);

    // Stufe B: 24 Punkte im vollen Bild in Farbe, fuer alle vier moeglichen Lagen innerhalb des halben Pixels
    var bestB = -1.0; var base = vec2i(0);
    for (var ph = 0; ph < 4; ph++) {
      let q = p * 2 + vec2i(ph & 1, ph >> 1);
      let s = sparse(t, q);
      if (s > bestB) { bestB = s; base = q; }
    }
    if (bestB < u.thrB) { continue; }
    // Aehnliche Bildstellen passen ueber viele Nachbarpunkte hinweg. Nur die beste Stelle ihrer
    // Umgebung kommt weiter (bei Gleichstand die erste), sonst liefe die Liste ueber.
    var peak = true;
    for (var o = 0; o < 9; o++) {
      if (o == 4) { continue; }
      let s = sparse(t, base + vec2i(o % 3 - 1, o / 3 - 1));
      if (s > bestB || (o < 4 && s == bestB)) { peak = false; break; }
    }
    if (!peak) { continue; }
    let i = atomicAdd(&cands.count, 1u);
    if (i < ${HINT_CANDS}u) { cands.items[i] = vec4f(vec2f(base), f32(t), bestB); }
  }
}

// Durchgang 2, je Verdachtsstelle: jeder Bildpunkt des Symbols in Farbe, vom Groben zum Feinen.
// Getrennt von Durchgang 1, damit die Grafikkarte die teure Pruefung gebuendelt abarbeitet.
@compute @workgroup_size(64) fn refine(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= min(atomicLoad(&cands.count), ${HINT_CANDS}u)) { return; }
  let cand = cands.items[id.x]; let base = vec2i(cand.xy); let t = u32(cand.z);
  if (dense(t, base, vec2f(0.0), 2) < u.thrC - 0.3) { return; }     // jeder vierte Punkt
  atomicAdd(&hits.passQ, 1u);
  var score = dense(t, base, vec2f(0.0), 1); var shift = vec2f(0.0);  // alle Punkte
  if (score < u.thrC - 0.22) { return; }
  // Symbole, die sich mit der Spielwelt bewegen, liegen oft zwischen zwei Bildpunkten:
  // was knapp passt, zusaetzlich um halbe Bildpunkte versetzt pruefen, erst waagerecht, dann senkrecht.
  for (var o = 0; o < 4; o++) {
    let step = vec2f(f32(o / 2 == 0), f32(o / 2 == 1)) * (f32(o % 2) - 0.5);
    let off = vec2f(shift.x * f32(o / 2 == 1), 0.0) + step;
    let s = dense(t, base, off, 1);
    if (s > score) { score = s; shift = off; }
  }
  if (score < u.thrC) { return; }
  if (u.p0 > 0.5 && !calm(t, base, shift)) { return; }
  let part = parts(t, base, shift);
  if (part < u.thrP) { return; }
  let i = atomicAdd(&hits.count, 1u);
  if (i < ${HINT_HITS}u) { hits.items[i * 2u] = vec4f(vec2f(base) + shift, f32(t), score); hits.items[i * 2u + 1u] = vec4f(part, 0.0, 0.0, 0.0); }
}`;

function b64ToBytes(s) { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
function bytesToB64(a) { let s = ''; for (let i = 0; i < a.length; i += 8190) s += String.fromCharCode.apply(null, a.subarray(i, i + 8190)); return btoa(s); }

// Skaliert einen Ausschnitt mit n Werten je Bildpunkt (3 = Farbe, 1 = Maske) auf eine andere Groesse.
function resample(src, w, h, w2, h2, n) {
  const out = new Uint8Array(w2 * h2 * n);
  for (let y = 0; y < h2; y++) {
    const fy = Math.min(h - 1, Math.max(0, (y + .5) * h / h2 - .5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w2; x++) {
      const fx = Math.min(w - 1, Math.max(0, (x + .5) * w / w2 - .5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      for (let c = 0; c < n; c++) {
        const a = src[(y0 * w + x0) * n + c] * (1 - tx) + src[(y0 * w + x1) * n + c] * tx, b = src[(y1 * w + x0) * n + c] * (1 - tx) + src[(y1 * w + x1) * n + c] * tx;
        out[(y * w2 + x) * n + c] = Math.round(a * (1 - ty) + b * ty);
      }
    }
  }
  return out;
}

// Trennt Symbol und Hintergrund: Das Symbol steht still, das Spiel dahinter bewegt sich. Verglichen wird
// der Ausschnitt sel des Standbilds base mit spaeteren Bildern. Liefert Gewichte (0 bis 255) je Bildpunkt
// oder null, wenn der Vergleich nichts aussagt (Spiel pausiert, Symbol inzwischen verschwunden).
function stableMask(base, later, sel) {
  const { x, y, w, h } = sel, diff = new Uint8Array(w * h);
  let used = 0;
  for (const f of later) {
    if (!f || f.w !== base.w || f.h !== base.h) continue;
    used++;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const o = ((y + j) * base.w + x + i) * 4;
      diff[j * w + i] = Math.max(diff[j * w + i], Math.abs(f.data[o] - base.data[o]), Math.abs(f.data[o + 1] - base.data[o + 1]), Math.abs(f.data[o + 2] - base.data[o + 2]));
    }
  }
  if (!used) return null;
  let all = 0, mid = 0, midN = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const s = diff[j * w + i] < 26;
    if (s) all++;
    if (Math.abs((i + .5) / w - .5) < .2 && Math.abs((j + .5) / h - .5) < .2) { midN++; if (s) mid++; }
  }
  // Mitte veraendert: das Symbol ist nicht mehr da. Fast alles oder fast nichts stabil: keine Aussage.
  if (mid / midN < .85 || all / (w * h) > .93 || all / (w * h) < .2) return null;
  const m = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let n = 0, c = 0; // weicher Rand: Anteil stabiler Nachbarn
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= w || b >= h) continue; c++; if (diff[b * w + a] < 26) n++; }
    m[j * w + i] = diff[j * w + i] < 26 ? Math.round(255 * n / c) : 0;
  }
  return m;
}

// Waehlt n Messpunkte: moeglichst aussagekraeftig und ueber das Symbol verteilt.
function pickTaps(cands, n, spread, pack) {
  const sorted = [...cands].sort((a, b) => b.s - a.s), picks = [];
  for (let d = spread; picks.length < n && d >= 1; d--)
    for (const c of sorted) {
      if (picks.length >= n) break;
      if (!picks.includes(c) && picks.every(q => Math.max(Math.abs(q.x - c.x), Math.abs(q.y - c.y)) >= d)) picks.push(c);
    }
  if (picks.length < n) return null;
  // Sollwerte gemeinsam normieren (Mittel 0, Laenge 1); so reicht im Shader eine Summe fuer den Vergleich
  const all = picks.flatMap(c => c.v), mean = all.reduce((s, v) => s + v, 0) / all.length, norm = Math.sqrt(all.reduce((s, v) => s + (v - mean) ** 2, 0));
  return norm < 0.05 ? null : picks.map(c => pack(c, c.v.map(v => (v - mean) / norm)));
}

// Baut aus einem gelernten Ausschnitt die Vergleichsdaten fuer die aktuelle Bildhoehe.
function buildTemplate(g, frameH) {
  let w = g.w, h = g.h, px;
  try { px = b64ToBytes(g.d); } catch (e) { return null; }
  if (px.length !== w * h * 3) return null;
  const k = frameH / g.fh;
  let M = null; // beim Lernen ermittelte Maske: was zum Symbol gehoert
  if (g.m) { try { M = b64ToBytes(g.m); } catch (e) { M = null; } if (M && M.length !== w * h) M = null; }
  if (Math.abs(k - 1) > 0.03) {
    const w2 = Math.round(w * k), h2 = Math.round(h * k);
    if (w2 < 1 || h2 < 1) return null;
    px = resample(px, w, h, w2, h2, 3); if (M) M = resample(M, w, h, w2, h2, 1);
    w = w2; h = h2;
  }
  if (w < 12 || h < 12 || w > 160 || h > 160) return null;

  // Gewicht: der Hintergrund am Rand soll nicht mitzaehlen. Ohne gelernte Maske gilt eine Form:
  // fast quadratische Ausschnitte sind meist runde Tasten (Kreis), breite sind Schultertasten.
  const L = new Float32Array(w * h), W = new Float32Array(w * h), round = w / h > .87 && w / h < 1.15;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, u = Math.abs((x + .5) / w * 2 - 1), v = Math.abs((y + .5) / h * 2 - 1), d = round ? Math.hypot(u, v) : (u ** 4 + v ** 4) ** .25;
    L[i] = (.299 * px[i * 3] + .587 * px[i * 3 + 1] + .114 * px[i * 3 + 2]) / 255;
    W[i] = M ? M[i] / 255 : d < .8 ? 1 : d > .96 ? 0 : (.96 - d) / .16;
  }

  const st = Math.ceil(Math.max(w, h) / HINT_CELL), fw = Math.floor(w / st), fh = Math.floor(h / st);
  const cell = new Uint8Array(HINT_CELL * HINT_CELL * 4);
  let sw = 0, swt = 0;
  for (let fy = 0; fy < fh; fy++) for (let fx = 0; fx < fw; fx++) {
    const i = fy * st * w + fx * st, o = (fy * HINT_CELL + fx) * 4, a = Math.round(W[i] * 255);
    cell[o] = px[i * 3]; cell[o + 1] = px[i * 3 + 1]; cell[o + 2] = px[i * 3 + 2]; cell[o + 3] = a;
    sw += 3 * a / 255; swt += a / 255 * (px[i * 3] + px[i * 3 + 1] + px[i * 3 + 2]) / 255;
  }
  const mu = swt / sw;
  let stt = 0;
  for (let o = 0; o < cell.length; o += 4) for (let c = 0; c < 3; c++) stt += cell[o + 3] / 255 * (cell[o + c] / 255 - mu) ** 2;
  if (stt / sw < 0.004) return null; // zu wenig Kontrast, um es sicher wiederzufinden

  // Stufe B: Punkte im vollen Bild in Farbe, bevorzugt in ruhigen Flaechen (unempfindlich gegen Kompression).
  // Die Farbe trennt ein gruenes A sicher von hellen Flecken gleicher Form.
  let mean = 0, n = 0; const mc = [0, 0, 0];
  for (let i = 0; i < L.length; i++) if (W[i] >= .9) { mean += L[i]; n++; for (let c = 0; c < 3; c++) mc[c] += px[i * 3 + c] / 255; }
  mean /= n; for (let c = 0; c < 3; c++) mc[c] /= n;
  const cb = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (W[i] < .9) continue;
    let m = 0, q = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = L[i + dy * w + dx]; m += v; q += v * v; }
    const v = [px[i * 3] / 255, px[i * 3 + 1] / 255, px[i * 3 + 2] / 255];
    cb.push({ x, y, v, s: Math.hypot(v[0] - mc[0], v[1] - mc[1], v[2] - mc[2]) - 2 * Math.sqrt(Math.max(0, q / 9 - (m / 9) ** 2)) });
  }
  const b = pickTaps(cb, 24, Math.ceil(Math.max(w, h) / 6), (c, v) => [v[0], v[1], v[2], c.x + c.y * 256]);

  // Stufe A: Punkte im halben Bild, die in allen vier Lagen des Symbols fast gleich aussehen
  const ca = [];
  for (let ay = 1; ay <= (h - 2) / 2 - 1; ay++) for (let ax = 1; ax <= (w - 2) / 2 - 1; ax++) {
    let m = 0, q = 0, ok = true;
    for (let ph = 0; ph < 4; ph++) {
      const x0 = 2 * ax - (ph & 1), y0 = 2 * ay - (ph >> 1), i = y0 * w + x0;
      if (W[i] < .9 || W[i + w + 1] < .9) ok = false;
      const v = (L[i] + L[i + 1] + L[i + w] + L[i + w + 1]) / 4;
      m += v; q += v * v;
    }
    if (ok) ca.push({ x: ax, y: ay, v: [m / 4], s: Math.abs(m / 4 - mean) - 1.5 * Math.sqrt(Math.max(0, q / 4 - (m / 4) ** 2)) });
  }
  const a = pickTaps(ca, 8, Math.ceil(Math.max(w, h) / 8), (c, v) => [c.x, c.y, v[0], 0]);
  if (!a || !b) return null;
  return { btn: g.b, w, h, st, fw, fh, cell, a, b, ring: g.ring ? 1 : 0 };
}

class GlyphDetector {
  // generic: sucht nach gezeichneten Beschriftungen statt nach gelernten Ausschnitten (automatische Erkennung)
  constructor(engine, generic) {
    this.generic = !!generic;
    this.e = engine; this.tpl = []; this.busy = false; this.frameH = 0; this.sig = '';
    // a, b: Vorstufen. c: Uebereinstimmung der Flaechen, p: der Form. Gemessen im komprimierten Stream:
    // echte Symbole mindestens 0,86 / 0,86, aehnliche Fremdsymbole hoechstens 0,81 / 0,61.
    this.thr = { a: 0.5, b: 0.62, c: 0.66, p: 0.72 };
    this.last = { raw: 0, ms: 0 };
  }

  async init() {
    const d = this.e.dev, B = GPUBufferUsage;
    const module = d.createShaderModule({ code: WGSL_GLYPH });
    [this.pScan, this.pRefine] = await Promise.all(['scan', 'refine'].map(entryPoint => d.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } })));
    this.candBuf = d.createBuffer({ size: 16 + HINT_CANDS * 16, usage: B.STORAGE | B.COPY_SRC | B.COPY_DST });
    this.fine = d.createTexture({ size: [HINT_CELL, HINT_CELL, HINT_MAX], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.tplBuf = d.createBuffer({ size: HINT_MAX * 544, usage: B.STORAGE | B.COPY_DST });
    this.uBuf = d.createBuffer({ size: 32, usage: B.UNIFORM | B.COPY_DST });
    this.hitBuf = d.createBuffer({ size: 16 + HINT_HITS * 32, usage: B.STORAGE | B.COPY_SRC | B.COPY_DST });
    this.readBuf = d.createBuffer({ size: 32 + HINT_HITS * 32, usage: B.MAP_READ | B.COPY_DST });
  }

  // Haengt beide Durchgaenge an eine Befehlsliste an.
  encode(enc, color, lum) {
    const d = this.e.dev;
    const pass = (pipe, entries, groups) => {
      const p = enc.beginComputePass();
      p.setPipeline(pipe);
      p.setBindGroup(0, d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: entries.map(([binding, r]) => ({ binding, resource: r instanceof GPUTexture ? r.createView() : r instanceof GPUBuffer ? { buffer: r } : r })) }));
      p.dispatchWorkgroups(...groups);
      p.end();
    };
    enc.clearBuffer(this.hitBuf, 0, 16); enc.clearBuffer(this.candBuf, 0, 16);
    pass(this.pScan, [[0, color], [1, lum], [3, this.tplBuf], [4, this.uBuf], [7, this.candBuf]], [Math.ceil(lum.width / 8), Math.ceil(lum.height / 8)]);
    pass(this.pRefine, [[0, color], [2, this.fine], [3, this.tplBuf], [4, this.uBuf], [5, this.hitBuf], [6, this.e.smp], [7, this.candBuf]], [HINT_CANDS / 64]);
  }

  // Liefert, wie viele der gelernten Symbole verwendbar sind.
  setGlyphs(list, frameH) {
    const d = this.e.dev;
    this.frameH = frameH; this.sig = JSON.stringify([frameH, (list || []).map(g => g.d.length + g.b + g.d.slice(0, 24))]);
    this.tpl = (list || []).slice(0, HINT_MAX).map(g => buildTemplate(g, frameH)).filter(Boolean);
    const data = new Float32Array(HINT_MAX * 136);
    this.tpl.forEach((t, i) => {
      const o = i * 136;
      data.set([t.w, t.h, t.fw, t.fh, t.st, t.ring, 0, 0], o);
      t.a.forEach((v, k) => data.set(v, o + 8 + k * 4));
      t.b.forEach((v, k) => data.set(v, o + 40 + k * 4));
      d.queue.writeTexture({ texture: this.fine, origin: { x: 0, y: 0, z: i } }, t.cell, { bytesPerRow: HINT_CELL * 4, rowsPerImage: HINT_CELL }, [HINT_CELL, HINT_CELL, 1]);
    });
    d.queue.writeBuffer(this.tplBuf, 0, data);
    return this.tpl.length;
  }

  // Sucht alle gelernten Symbole in einem Bild. Liefert null, wenn gerade eine Suche laeuft.
  async run(color, lum) {
    if (this.busy || !this.tpl.length || this.e.dead) return null;
    this.busy = true;
    try {
      const d = this.e.dev, t0 = performance.now();
      const u = new ArrayBuffer(32); new Uint32Array(u)[0] = this.tpl.length; new Float32Array(u).set([this.thr.a, this.thr.b, this.thr.c, this.thr.p, this.generic ? 1 : 0], 1);
      d.queue.writeBuffer(this.uBuf, 0, u);
      const enc = d.createCommandEncoder();
      this.encode(enc, color, lum);
      enc.copyBufferToBuffer(this.hitBuf, 0, this.readBuf, 0, 16 + HINT_HITS * 32);
      enc.copyBufferToBuffer(this.candBuf, 0, this.readBuf, 16 + HINT_HITS * 32, 16);
      d.queue.submit([enc.finish()]);
      await this.readBuf.mapAsync(GPUMapMode.READ);
      const raw = this.readBuf.getMappedRange(), n = Math.min(HINT_HITS, new Uint32Array(raw, 0, 1)[0]), f = new Float32Array(raw.slice(16, 16 + n * 32));
      const cnt = new Uint32Array(raw, 0, 2), cc = new Uint32Array(raw, 16 + HINT_HITS * 32, 2);
      // Wie viele Stellen jede Stufe uebrig laesst (fuer Messungen)
      this.last = { raw: cnt[0], a: cc[1], b: cc[0], q: cnt[1], ms: performance.now() - t0 };
      this.readBuf.unmap();
      const all = [];
      for (let i = 0; i < n; i++) { const t = this.tpl[f[i * 8 + 2]]; if (t) all.push({ btn: t.btn, x: f[i * 8], y: f[i * 8 + 1], w: t.w, h: t.h, score: f[i * 8 + 3], part: f[i * 8 + 4] }); }
      // Ueberlappende Treffer: nur den besten behalten
      all.sort((p, q) => q.score - p.score);
      const kept = [];
      for (const h of all) if (!kept.some(k => Math.abs(k.x + k.w / 2 - h.x - h.w / 2) < Math.min(k.w, h.w) * .6 && Math.abs(k.y + k.h / 2 - h.y - h.h / 2) < Math.min(k.h, h.h) * .6)) kept.push(h);
      return kept;
    } catch (e) { return null; } finally { this.busy = false; }
  }

  // Sucht in einem Standbild (Einrichtung). Wartet, bis eine laufende Suche fertig ist.
  async runImage(img) {
    const d = this.e.dev, T = GPUTextureUsage;
    if (!this.still || this.still.width !== img.w || this.still.height !== img.h) {
      if (this.still) { this.still.destroy(); this.stillLum.destroy(); }
      this.still = d.createTexture({ size: [img.w, img.h], format: 'rgba8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST });
      this.stillLum = d.createTexture({ size: [Math.ceil(img.w / 2), Math.ceil(img.h / 2)], format: 'rgba16float', usage: T.TEXTURE_BINDING | T.STORAGE_BINDING });
    }
    d.queue.writeTexture({ texture: this.still }, img.data, { bytesPerRow: img.w * 4 }, [img.w, img.h]);
    const enc = d.createCommandEncoder();
    this.e.pass(enc, this.e.pDown, [this.e.smp, this.still, this.stillLum], [this.stillLum.width, this.stillLum.height]);
    d.queue.submit([enc.finish()]);
    for (let i = 0; i < 60 && this.busy; i++) await new Promise(r => setTimeout(r, 10));
    return (await this.run(this.still, this.stillLum)) || [];
  }
}

// ---- Beschriftung: welche Taste gehoert zu welcher Controller-Taste ----

const KEY_SHORT = { Space: 'Leer', ShiftLeft: '⇧', ShiftRight: '⇧', ControlLeft: 'Strg', ControlRight: 'Strg', AltLeft: 'Alt', AltRight: 'AltGr', Tab: 'Tab', Enter: '↵', Backspace: '⌫', CapsLock: '⇪', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Mouse3: 'M4', Mouse4: 'M5', WheelUp: 'Rad↑', WheelDown: 'Rad↓' };
let layoutMap = null;
if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then(m => { layoutMap = m; if (typeof hints !== 'undefined' && hints) hints.rebuild(); }).catch(() => {});
function keyShort(code) {
  if (KEY_SHORT[code]) return KEY_SHORT[code];
  const l = layoutMap && layoutMap.get(code);
  if (l) return l.toUpperCase();
  if (/^de/.test(navigator.language) && (code === 'KeyZ' || code === 'KeyY')) return code === 'KeyZ' ? 'Y' : 'Z';
  return code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'N');
}

// Liefert { text } oder { mouse: 'l' | 'r' | 'm' | 'move' } oder null, wenn nichts belegt ist.
function hintFor(btn, map) {
  const first = act => Object.keys(map).find(k => map[k] === act);
  if (btn === 'RS') return { mouse: 'move' };
  if (btn === 'LS' || btn === 'DPAD') {
    // Bei mehreren Belegungen fuer eine Richtung die Pfeiltaste zeigen: "↑←↓→" liest sich klarer als "↑←C→"
    const keys = (btn === 'LS' ? ['LS_UP', 'LS_LEFT', 'LS_DOWN', 'LS_RIGHT'] : ['UP', 'LEFT', 'DOWN', 'RIGHT']).map(act => Object.keys(map).find(k => map[k] === act && k.startsWith('Arrow')) || first(act));
    return keys.every(Boolean) ? { text: keys.map(keyShort).join('') } : null;
  }
  const code = first(btn);
  if (!code) return null;
  const m = { Mouse0: 'l', Mouse2: 'r', Mouse1: 'm' }[code];
  return m ? { mouse: m } : { text: keyShort(code) };
}

function svgEl(tag, attrs, ...kids) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

function mouseIcon(part) {
  const hi = '#ffb454', line = { fill: 'none', stroke: '#fff', 'stroke-width': 2, 'stroke-linecap': 'round' };
  const kids = [];
  if (part === 'l') kids.push(svgEl('path', { d: 'M12 2.2H11A8 8 0 0 0 3 10.2V13H12Z', fill: hi }));
  if (part === 'r') kids.push(svgEl('path', { d: 'M12 2.2H13A8 8 0 0 1 21 10.2V13H12Z', fill: hi }));
  kids.push(svgEl('rect', Object.assign({ x: 3, y: 2, width: 18, height: 28, rx: 9 }, line)), svgEl('path', Object.assign({ d: 'M3 13H21M12 2V13' }, line)));
  if (part === 'm') kids.push(svgEl('rect', { x: 9.5, y: 4.5, width: 5, height: 8, rx: 2.5, fill: hi, stroke: '#14171d', 'stroke-width': 1 }));
  if (part === 'move') kids.push(svgEl('path', Object.assign({ d: 'M7.5 21.5H16.5M12 17V26M9.5 19.5 7.5 21.5 9.5 23.5M14.5 19.5 16.5 21.5 14.5 23.5M10 19 12 17 14 19M10 24 12 26 14 24' }, line, { 'stroke-width': 1.5, stroke: hi, 'stroke-linejoin': 'round' })));
  return svgEl('svg', { viewBox: '0 0 24 32' }, ...kids);
}

// Erzeugt die Taste fuer eine Controller-Taste; null, wenn dafuer nichts belegt ist.
function makeCap(btn) {
  const h = hintFor(btn, S.bind[pad.profile]);
  if (!h) return null;
  const c = document.createElement('div');
  c.className = h.mouse ? 'cap mouse' : 'cap';
  if (h.mouse) c.append(mouseIcon(h.mouse)); else c.textContent = h.text;
  c.dataset.len = h.mouse ? 0 : [...h.text].length;
  return c;
}

// Legt eine Taste deckend ueber ein Symbol (x, y, w, h in Bildpunkten des Streams).
// scale: Bildschirmpunkte je Bildpunkt, als Zahl oder bei gestrecktem Bild getrennt als { x, y }.
function placeCap(c, x, y, w, h, scale) {
  const sx = scale.x || scale, sy = scale.y || scale;
  const len = +c.dataset.len, H = Math.max(18, h * sy * 1.12), font = H * (len <= 1 ? .6 : len === 2 ? .46 : len === 3 ? .38 : .31);
  const W = Math.max(w * sx * 1.12, c.classList.contains('mouse') ? H * .82 : len * font * .62 + H * .34);
  c.style.width = W + 'px'; c.style.height = H + 'px'; c.style.fontSize = font + 'px'; c.style.borderRadius = H * .24 + 'px';
  c.style.transform = `translate(${(x + w / 2) * sx - W / 2}px,${(y + h / 2) * sy - H / 2}px)`;
}

const CSS_HINTS = `
.hints { position: fixed; pointer-events: none; overflow: hidden; }
.cap { position: absolute; left: 0; top: 0; display: grid; place-items: center; box-sizing: border-box; white-space: nowrap; line-height: 1; font-family: 'Segoe UI Variable Text', 'Segoe UI', sans-serif; font-weight: 700; color: #fff; background: linear-gradient(180deg, #363c49, #171a21); box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.72), inset 0 -3px 0 rgba(0,0,0,.45), 0 1px 4px rgba(0,0,0,.7); will-change: transform; }
.cap svg { height: 76%; width: auto; display: block; }
button.wide { display: block; width: 100%; margin-top: 12px; padding: 11px; border-radius: 11px; font-weight: 600; background: rgba(255,255,255,.09); color: #f3f5f8; }
button.wide:hover { background: rgba(255,255,255,.16); }
`;

// ---- Einblendung: verfolgt Treffer ueber die Zeit und bewegt die Tasten passend zum angezeigten Bild ----

class HintLayer {
  constructor(box) { this.box = box; this.tracks = []; }

  clear() { for (const t of this.tracks) if (t.el) t.el.remove(); this.tracks = []; }

  // Belegung oder Profil hat sich geaendert: Tasten neu beschriften
  rebuild() { for (const t of this.tracks) { if (t.el) t.el.remove(); t.el = makeCap(t.btn); if (t.el) { t.el.style.display = 'none'; this.box.append(t.el); } } }

  // Treffer aus dem Bild mit der Inhaltszeit time
  feed(dets, time) {
    const free = new Set(this.tracks);
    for (const d of dets) {
      let best = null, dist = Math.max(d.w, d.h) * 1.5;
      for (const t of free) { if (t.btn !== d.btn) continue; const l = Math.hypot(t.x - d.x, t.y - d.y); if (l < dist) { dist = l; best = t; } }
      if (!best) {
        best = { btn: d.btn, samples: [], hits: 0, sure: false, el: makeCap(d.btn) };
        if (best.el) { best.el.style.display = 'none'; this.box.append(best.el); }
        this.tracks.push(best);
      } else free.delete(best);
      best.samples.push({ t: time, x: d.x, y: d.y });
      if (best.samples.length > 8) best.samples.shift();
      Object.assign(best, { x: d.x, y: d.y, w: d.w, h: d.h, misses: 0, end: undefined });
      best.hits++;
      // Sehr sichere Treffer sofort zeigen, knappe erst nach der Bestaetigung im naechsten Bild
      if ((d.score >= 0.86 && d.part >= 0.85) || best.hits >= 2) best.sure = true;
    }
    // Ein einzelner Aussetzer blendet nichts aus; erst der zweite in Folge
    for (const t of free) if (++t.misses >= 2 && t.end === undefined) t.end = time;
  }

  // c: Inhaltszeit des gerade sichtbaren Bildes, scale: Bildschirmpunkte pro Bildpunkt
  render(c, scale) {
    for (let i = this.tracks.length - 1; i >= 0; i--) {
      const t = this.tracks[i], s = t.samples;
      if ((t.end !== undefined && c >= t.end) || c - s[s.length - 1].t > 1500) { if (t.el) t.el.remove(); this.tracks.splice(i, 1); continue; }
      if (!t.el) continue;
      const show = t.sure && c >= s[0].t;
      t.el.style.display = show ? '' : 'none';
      if (!show) continue;
      let x = s[s.length - 1].x, y = s[s.length - 1].y;
      for (let k = 1; k < s.length; k++) if (c < s[k].t) { const f = (c - s[k - 1].t) / (s[k].t - s[k - 1].t); x = s[k - 1].x + (s[k].x - s[k - 1].x) * f; y = s[k - 1].y + (s[k].y - s[k - 1].y) * f; break; }
      placeCap(t.el, x, y, t.w, t.h, scale);
    }
  }
}
