// Kuenstliche Spielszene: schneller Kameraschwenk, Figuren mit eigener Bewegung, duenne Masten, stehendes HUD.
// Sie laesst sich zu jedem Zeitpunkt exakt zeichnen; so gibt es echte Vergleichsbilder fuer die Zwischenbilder.
const W = 1920, H = 1080;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const city = new OffscreenCanvas(6000, 1500);
(() => {
  const c = city.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, 1500); g.addColorStop(0, '#e98b5a'); g.addColorStop(.55, '#7d5f8f'); g.addColorStop(1, '#2a3040');
  c.fillStyle = g; c.fillRect(0, 0, 6000, 1500);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * 6000, w = 60 + rnd() * 200, h = 200 + rnd() * 700;
    c.fillStyle = `hsl(${200 + rnd() * 80} ${10 + rnd() * 25}% ${15 + rnd() * 35}%)`; c.fillRect(x, 1100 - h, w, h);
    for (let yy = 1110 - h; yy < 1080; yy += 26) for (let xx = x + 8; xx < x + w - 14; xx += 22) if (rnd() > .45) { c.fillStyle = `hsl(45 80% ${40 + rnd() * 40}%)`; c.fillRect(xx, yy, 11, 14); }
  }
  for (let i = 0; i < 26000; i++) { c.fillStyle = `rgba(${rnd() * 255 | 0},${rnd() * 200 | 0},${rnd() * 160 | 0},.35)`; c.fillRect(rnd() * 6000, 1100 + rnd() * 400, 2 + rnd() * 14, 1 + rnd() * 5); }
})();

function drawScene(c, ms, speed = 1) {
  const s = ms / 1000 * speed;
  const pan = 1700 + 1500 * Math.sin(s * 0.55), tilt = 180 + 60 * Math.sin(s * 0.9);
  c.setTransform(1, 0, 0, 1, 0, 0); c.imageSmoothingQuality = 'high';
  c.drawImage(city, pan, tilt, W, H, 0, 0, W, H);
  for (let i = 0; i < 9; i++) { // Masten im Vordergrund, schneller als der Hintergrund
    const x = i * 620 - (pan - 1700) * 1.5; c.fillStyle = '#15181f'; c.fillRect(x, 0, 14, H);
  }
  for (let i = 0; i < 5; i++) { // Fahrzeuge
    const x = W / 2 + 900 * Math.sin(s * (.5 + i * .13) + i * 2), y = 700 + i * 60;
    c.setTransform(1, 0, 0, 1, x, y); c.fillStyle = `hsl(${i * 70} 65% 50%)`; c.fillRect(-120, -45, 240, 60);
    c.fillStyle = '#d9e6f2'; c.fillRect(-60, -75, 120, 32); c.fillStyle = '#111'; c.beginPath(); c.arc(-75, 18, 24, 0, 7); c.arc(75, 18, 24, 0, 7); c.fill();
    c.fillStyle = '#fff'; c.font = '600 26px sans-serif'; c.fillText('TAXI ' + i, -45, -8);
  }
  c.setTransform(1, 0, 0, 1, 0, 0); // HUD
  // Minikarte. Fuer die Fahr-Erkennung umschaltbar (window.__mode): zu Fuss rund, beim Fahren ein abgerundetes
  // Rechteck, dazu wahlweise eine Entfernungsangabe. Der Karteninhalt bewegt sich in beiden Faellen.
  const M = window.__mode, drv = M === 'drive', hud = window.__hud || {};
  if (!hud.nomap) {
    c.fillStyle = `rgba(10,14,20,${hud.alpha || .85})`; c.beginPath();
    if (drv && !hud.sameShape) c.roundRect(50, H - 290, 240, 240, 34); else c.arc(170, H - 170, 120, 0, 7);
    c.fill(); c.strokeStyle = hud.faint ? 'rgba(200,210,220,.35)' : '#8fd36a'; c.lineWidth = hud.faint ? 2 : 5; c.stroke();
    if (M) {
      c.save(); c.clip(); c.lineWidth = 9; c.strokeStyle = '#3b4352';
      for (let i = -2; i < 6; i++) { const o = (s * 90 + i * 70) % 420 - 90; c.beginPath(); c.moveTo(40, H - 300 + o); c.lineTo(300, H - 260 + o); c.stroke(); c.beginPath(); c.moveTo(40 + o, H - 300); c.lineTo(80 + o, H - 40); c.stroke(); }
      c.strokeStyle = '#ff5fa8'; c.lineWidth = 7; c.beginPath(); c.moveTo(170, H - 170); c.lineTo(170 + 90 * Math.sin(s * 1.3), H - 290); c.stroke();
      c.restore();
    }
  }
  if (drv && hud.readout) { c.fillStyle = '#fff'; c.font = '700 30px sans-serif'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(`${900 - Math.round(s * 37) % 900} m`, 60, H - 310); c.fillStyle = '#ff5fa8'; c.fillRect(60, H - 302, 150, 6); }
  if (!drv && M && hud.weapon) { c.fillStyle = 'rgba(10,14,20,.7)'; c.fillRect(W - 300, 110, 240, 70); c.fillStyle = '#fff'; c.fillRect(W - 280, 135, 120, 14); c.fillRect(W - 280, 135, 22, 34); c.font = '700 30px sans-serif'; c.fillText(String(30 - Math.round(s) % 30), W - 130, 158); }
  if (drv) { c.fillStyle = hud.car || '#b5202a'; c.beginPath(); c.roundRect(W / 2 - 230 + 14 * Math.sin(s * 2.1), H - 330, 460, 300, 60); c.fill(); c.fillStyle = '#10131a'; c.fillRect(W / 2 - 170 + 14 * Math.sin(s * 2.1), H - 300, 340, 90); }
  c.fillStyle = '#fff'; c.font = '700 44px sans-serif'; c.fillText('$ 1.254.300', W - 330, 80); c.font = '28px sans-serif'; c.fillText('Fahre zum Hafen', W / 2 - 110, H - 60);
  for (const p of prompts(ms, speed)) {
    if (p.panel) { c.fillStyle = 'rgba(10,14,20,.78)'; c.fillRect(...p.panel); }
    glyph(c, p.btn, p.x, p.y, p.s);
    c.fillStyle = '#fff'; c.font = '26px sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
    if (p.before) c.fillText(p.before, p.x - c.measureText(p.before).width - 10, p.y + p.s / 2);
    if (p.text) c.fillText(p.text, p.x + p.w + 10, p.y + p.s / 2);
  }
  for (const q of window.__paste || []) {
    c.fillStyle = q.fill; c.beginPath(); c.roundRect(q.x - q.pad, q.y - q.pad, q.w + 2 * q.pad, q.h + 2 * q.pad, 6); c.fill();
    c.putImageData(q.img, q.x, q.y);
  }
  // Stolperfallen fuer die Erkennung: gleiche Buchstaben als Text, gleiche Scheiben ohne oder mit anderem Buchstaben
  c.fillStyle = '#fff'; c.font = '700 30px sans-serif'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText('A B X Y  LB RB', 700, 90);
  for (let i = 0; i < 4; i++) { c.fillStyle = '#16181c'; c.beginPath(); c.arc(920 + i * 50, 150, 17, 0, 7); c.fill(); c.fillStyle = Object.values(GLYPH_COL)[i]; c.beginPath(); c.arc(920 + i * 50, 150, 7, 0, 7); c.fill(); }
  glyph(c, 'A', 1130, 132, 36, 'H'); glyph(c, 'B', 1180, 132, 36, '8');
  // Weitere Fallen fuer die automatische Erkennung: aehnliche Zeichen in denselben Kreisen
  glyph(c, 'A', 1230, 132, 36, '4'); glyph(c, 'X', 1280, 132, 36, 'K'); glyph(c, 'Y', 1330, 132, 36, 'V'); glyph(c, 'B', 1380, 132, 36, 'R'); glyph(c, 'RB', 1430, 132, 36, 'RS'); glyph(c, 'LT', 1490, 132, 36, 'L2');
  if (window.__arrow) { for (const [ax, fill, ink] of [[1560, '#5a6068', '#fff'], [1620, '#e9ecef', '#15171a']]) { c.fillStyle = fill; c.beginPath(); c.arc(ax, 150, 18, 0, 7); c.fill(); c.fillStyle = ink; c.beginPath(); c.moveTo(ax, 137); c.lineTo(ax + 10, 161); c.lineTo(ax, 155); c.lineTo(ax - 10, 161); c.closePath(); c.fill(); } }
  // Pause- oder Kartenbild, das alles verdeckt (Fahr-Erkennung darf dann nichts umstellen)
  if ((window.__hud || {}).cover) { c.fillStyle = 'rgba(8,10,14,.96)'; c.fillRect(0, 0, W, H); c.fillStyle = '#fff'; c.font = '700 60px sans-serif'; c.textAlign = 'left'; c.fillText('PAUSE', 200, 200); for (let i = 0; i < 7; i++) c.fillRect(200, 300 + i * 80, 500, 4); }
}

// Controller-Symbole im Stil vieler Xbox-Spiele: dunkle Scheibe mit farbigem Buchstaben, Schultertasten als Kaestchen
const GLYPH_COL = { A: '#6cc04a', B: '#e2473c', X: '#3f8fe0', Y: '#f2c230' };
// Darstellung der Symbole im Testbild. Fuer die automatische Erkennung bewusst variierbar:
// andere Schriften, andere Farbschemata und Groessen als die Vorlagen der App.
let GS = { font: "'Segoe UI'", weight: 700, kind: 'dark', size: 36 };
function glyph(c, name, x, y, s, letter) {
  const face = !!GLYPH_COL[name], col = GLYPH_COL[name] || '#f0f0f0';
  const fill = GS.kind === 'dark' ? '#16181c' : GS.kind === 'fill' ? (face ? col : '#5b6270') : GS.kind === 'light' ? '#e9ecef' : null;
  const ink = GS.kind === 'dark' ? col : GS.kind === 'light' ? '#15171a' : '#fff';
  c.save(); c.translate(x, y); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = GS.kind === 'ring' ? 2.5 : 1.5; c.strokeStyle = GS.kind === 'ring' ? '#fff' : 'rgba(255,255,255,.35)';
  c.beginPath();
  if (face && GS.shape === 'box') c.roundRect(1, 1, s - 2, s - 2, s * .2); else if (face) c.arc(s / 2, s / 2, s / 2 - 1, 0, 7); else c.roundRect(1, s * .14, s * 1.45 - 2, s * .72, name[1] === 'T' ? [s * .32, s * .32, s * .1, s * .1] : s * .2);
  if (fill) { c.fillStyle = fill; c.fill(); }
  c.stroke();
  c.fillStyle = ink; c.font = `${GS.weight} ${s * (face ? .62 : .42)}px ${GS.font}, sans-serif`; c.fillText(letter || name, face ? s / 2 : s * .725, s / 2 + (face ? s * .04 : 1));
  c.restore();
}

// Welche Symbole zum Zeitpunkt ms wo zu sehen sind (zugleich die Wahrheit fuer die Messung)
function prompts(ms, speed = 1) {
  const s = ms / 1000 * speed, box = (btn, x, y, extra) => Object.assign({ btn, x, y, s: GS.size, w: GLYPH_COL[btn] ? GS.size : GS.size * 1.45, h: GS.size }, extra);
  const list = [box('LT', 300, 985, { text: 'Zielen' }), box('A', 1330, 985, { text: 'Sprinten' }), box('B', 1520, 985, { text: 'Abbrechen' }), box('RB', 1725, 985, { text: 'Waffe' })];
  if (Math.floor(s / 2.5) % 2 === 0) list.push(box('Y', 180, 150, { before: 'Drücke', text: 'zum Einsteigen', panel: [60, 130, 400, 76] }));
  list.push(box('X', W / 2 + 900 * Math.sin(s * (.5 + 2 * .13) + 4) - GS.size / 2, 700 + 2 * 60 - 130));   // schwebt ueber Taxi 2
  return list;
}

const mk = () => { const c = new OffscreenCanvas(W, H); return [c, c.getContext('2d', { willReadFrequently: false })]; };

// Qualitaet: Bild 0 und 2 hineingeben, Bild 1 berechnen, mit dem echten Bild 1 vergleichen.
async function quality(count = 12, gap = 1000 / 30, speed = 1) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const e = new __xpc.SmoothEngine(cv); await e.init(); e.target = 120; e.refresh = 1000 / 240;
  const [ca, a] = mk(), [cb, b] = mk(), [cm, m] = mk();
  const read = async tex => {
    const bpr = Math.ceil(W * 4 / 256) * 256, buf = e.dev.createBuffer({ size: bpr * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = e.dev.createCommandEncoder(); enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: bpr }, [W, H]); e.dev.queue.submit([enc.finish()]);
    await buf.mapAsync(GPUMapMode.READ); const src = new Uint8Array(buf.getMappedRange()), out = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) out.set(src.subarray(y * bpr, y * bpr + W * 4), y * W * 4);
    buf.destroy(); return out;
  };
  const psnr = (x, y, box) => { let s = 0, n = 0; const [x0, y0, x1, y1] = box || [0, 0, W, H]; for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const k = (j * W + i) * 4; for (let q = 0; q < 3; q++) { const d = x[k + q] - y[k + q]; s += d * d; n++; } } return s ? 10 * Math.log10(65025 / (s / n)) : 99; };
  const r = { gen: [], blend: [], repeat: [], hud: [], motion: [], ms: [] };
  for (let i = 0; i < count; i++) {
    const t = 300 + i * 700 / speed;
    drawScene(a, t, speed); drawScene(b, t + gap, speed); drawScene(m, t + gap / 2, speed);
    e.detach(); e.gaps = [];
    await e.push(ca, W, H, 1000 * i, 0); await e.push(cb, W, H, 1000 * i + gap, 0);
    const [fa, fb] = e.frames.slice(-2), pair = e.pairs.get(fb.seq);
    if (!pair) throw new Error('kein Bewegungspaar: ' + JSON.stringify(e.lastDiff));
    await e.dev.queue.onSubmittedWorkDone(); const t0 = performance.now();
    const enc = e.dev.createCommandEncoder(); e.encodeFlow(enc, fa.slot, fb.slot, pair.fa); e.encodeFlow(enc, fb.slot, fa.slot, pair.fb); e.encodeInterp(enc, fa, fb, pair, .5);
    e.dev.queue.submit([enc.finish()]); await e.dev.queue.onSubmittedWorkDone(); r.ms.push(performance.now() - t0);
    const [A, B, G] = [await read(fa.slot.color), await read(fb.slot.color), await read(e.mid)];
    const M = m.getImageData(0, 0, W, H).data, bl = A.map((v, k) => (v + B[k]) >> 1);
    r.gen.push(psnr(G, M)); r.blend.push(psnr(bl, M)); r.repeat.push(psnr(A, M)); r.hud.push(psnr(G, M, [W - 335, 40, W - 60, 95]));
    r.motion.push(Math.abs(1500 * Math.sin((t + gap) / 1000 * speed * .55) - 1500 * Math.sin(t / 1000 * speed * .55)));
    if (i === 3) window.__sample = { G, M, A };
  }
  const avg = l => +(l.reduce((x, y) => x + y, 0) / l.length).toFixed(2);
  return { zwischenbild: avg(r.gen), ueberblenden: avg(r.blend), wiederholen: avg(r.repeat), schlechtestes: +Math.min(...r.gen).toFixed(2), hud: avg(r.hud), pixelProBild: avg(r.motion), gpuMs: avg(r.ms), gpuMsMax: +Math.max(...r.ms).toFixed(2), fehler: e.lastError || null, gpu: e.stats.gpu };
}

function samplePng(which) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(__sample[which]), W, H), 0, 0);
  return c.toDataURL('image/jpeg', .85);
}

// Live-Stream wie von der Konsole: 60 Bilder pro Sekunde uebertragen, Inhalt nur mit 30, ueber WebRTC komprimiert.
async function live() {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { alpha: false });
  const t0 = performance.now(); let n = -1;
  const draw = () => { const k = Math.floor((performance.now() - t0) / (1000 / 30)); if (k !== n) { n = k; drawScene(g, k * 1000 / 30); } else { g.fillStyle = '#000'; g.fillRect(0, 0, 1, 1); } };
  draw(); setInterval(draw, 1000 / 60);
  const stream = c.captureStream(60), p1 = new RTCPeerConnection(), p2 = new RTCPeerConnection();
  p1.onicecandidate = e => e.candidate && p2.addIceCandidate(e.candidate); p2.onicecandidate = e => e.candidate && p1.addIceCandidate(e.candidate);
  p2.ontrack = e => { if (e.receiver.playoutDelayHint !== undefined) e.receiver.playoutDelayHint = 0; document.getElementById('v').srcObject = new MediaStream([e.track]); };
  const s = p1.addTrack(stream.getVideoTracks()[0], stream); stream.getVideoTracks()[0].contentHint = 'motion';
  await p1.setLocalDescription(await p1.createOffer()); await p2.setRemoteDescription(p1.localDescription);
  await p2.setLocalDescription(await p2.createAnswer()); await p1.setRemoteDescription(p2.localDescription);
  const q = s.getParameters(); q.encodings[0].maxBitrate = (+location.hash.replace(/\D/g, '') || 25) * 1e6; q.encodings[0].maxFramerate = 60; q.degradationPreference = 'maintain-resolution'; await s.setParameters(q);
}
if (!location.hash.includes('still')) live();

// ---- Messung der Symbol-Erkennung ----

// Lernt die Symbole aus einem Szenenbild, mit pad Bildpunkten Luft um jedes Symbol (wie ein von Hand gezogener Rahmen).
function glyphsFromScene(ms, pad, mask) {
  const [cv, g] = mk(); drawScene(g, ms);
  const base = { w: W, h: H, data: g.getImageData(0, 0, W, H).data }, later = [];
  if (mask) for (const dt of [260, 520]) { drawScene(g, ms + dt); later.push({ w: W, h: H, data: g.getImageData(0, 0, W, H).data }); drawScene(g, ms); }
  return prompts(ms).map(p => {
    const x = Math.round(p.x) - pad, y = Math.round(p.y) - pad, w = Math.round(p.w) + 2 * pad, h = p.h + 2 * pad, d = g.getImageData(x, y, w, h).data, rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) { rgb[i * 3] = d[i * 4]; rgb[i * 3 + 1] = d[i * 4 + 1]; rgb[i * 3 + 2] = d[i * 4 + 2]; }
    const m = mask && __xpc.stableMask(base, later, { x, y, w, h });
    return Object.assign({ b: p.btn, w, h, fh: H, d: __xpc.bytesToB64(rgb), pad }, m ? { m: __xpc.bytesToB64(m) } : {});
  });
}

// Standbilder ohne Kompression: jedes Symbol muss an der richtigen Stelle gefunden werden, sonst nichts.
async function hintStills(count = 40, pad = 1, thr, mask) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const e = new __xpc.SmoothEngine(cv); await e.init();
  const det = new __xpc.GlyphDetector(e); await det.init();
  if (thr) Object.assign(det.thr, thr);
  const learned = glyphsFromScene(300, pad, mask), usable = det.setGlyphs(learned, H) + ' (mit Maske: ' + learned.filter(g => g.m).length + ')';
  const [c2, g] = mk(), r = { usable, erwartet: 0, gefunden: 0, falsch: 0, maxAbw: 0, minScore: 1, falschDetails: [], verfehlt: {}, gpuMs: [] };
  for (let i = 0; i < count; i++) {
    const ms = 1000 + i * 437;
    drawScene(g, ms);
    const img = { w: W, h: H, data: g.getImageData(0, 0, W, H).data };
    await e.dev.queue.onSubmittedWorkDone(); const t0 = performance.now();
    const dets = await det.runImage(img); await e.dev.queue.onSubmittedWorkDone(); r.gpuMs.push(performance.now() - t0);
    const truth = prompts(ms), used = new Set();
    for (const p of truth) {
      r.erwartet++;
      const hit = dets.find(d => d.btn === p.btn && !used.has(d) && Math.abs(d.x + pad - p.x) < 2.5 && Math.abs(d.y + pad - p.y) < 2.5);
      if (hit) { used.add(hit); r.gefunden++; r.maxAbw = Math.max(r.maxAbw, Math.abs(hit.x + pad - p.x), Math.abs(hit.y + pad - p.y)); r.minScore = Math.min(r.minScore, hit.score); }
      else r.verfehlt[p.btn] = (r.verfehlt[p.btn] || 0) + 1;
    }
    for (const d of dets) if (!used.has(d)) { r.falsch++; if (r.falschDetails.length < 6) r.falschDetails.push(`${d.btn}@${d.x},${d.y}:${d.score.toFixed(2)}`); }
  }
  r.gpuMs = +(r.gpuMs.sort((a, b) => a - b)[r.gpuMs.length >> 1]).toFixed(2); r.maxAbw = +r.maxAbw.toFixed(2); r.minScore = +r.minScore.toFixed(3); r.roh = det.last.raw;
  return r;
}

// Laufender, komprimierter Stream: feste Symbole muessen in jedem Durchlauf an ihrer Stelle stehen.
async function hintLive(seconds = 5, pad = 1) {
  const d = __xpc.detector, e = __xpc.engine;
  __xpc.setSetting('glyphs', { Allgemein: glyphsFromScene(300, pad, true) });
  await new Promise(r => setTimeout(r, 400));
  const fixed = prompts(0).filter(p => p.btn !== 'X' && p.btn !== 'Y'), r = { gelernt: d.tpl.length, laeufe: 0, fest: 0, festSoll: 0, falsch: 0, falschDetails: [], x: 0, y: 0, ms: [], minScore: 1 };
  const orig = d.run.bind(d);
  d.run = async (...a) => {
    const dets = await orig(...a);
    if (!dets) return dets;
    r.laeufe++; r.ms.push(d.last.ms);
    for (const p of fixed) { r.festSoll++; const h = dets.find(q => q.btn === p.btn && Math.abs(q.x + pad - p.x) < 3 && Math.abs(q.y + pad - p.y) < 3); if (h) { r.fest++; r.minScore = Math.min(r.minScore, h.score); } }
    const rest = dets.filter(q => !fixed.some(p => q.btn === p.btn && Math.abs(q.x + pad - p.x) < 3 && Math.abs(q.y + pad - p.y) < 3));
    const xs = rest.filter(q => q.btn === 'X' && Math.abs(q.y + pad - 690) < 4), ys = rest.filter(q => q.btn === 'Y' && Math.abs(q.x + pad - 180) < 3 && Math.abs(q.y + pad - 150) < 3);
    if (xs.length) r.x++; if (ys.length) r.y++;
    for (const q of rest) if (!xs.includes(q) && !ys.includes(q)) { r.falsch++; if (r.falschDetails.length < 6) r.falschDetails.push(`${q.btn}@${q.x},${q.y}:${q.score.toFixed(2)}`); }
    return dets;
  };
  const f0 = e.stats.shown, t0 = performance.now();
  await new Promise(res => setTimeout(res, seconds * 1000));
  delete d.run;
  r.anzeigeFps = Math.round((e.stats.shown - f0) / (performance.now() - t0) * 1000);
  r.ms = +(r.ms.sort((a, b) => a - b)[r.ms.length >> 1] || 0).toFixed(1); r.minScore = +r.minScore.toFixed(3);
  r.sichtbar = __xpc.hints.tracks.filter(t => t.sure).map(t => t.btn).sort().join(' ');
  return r;
}

// Wie gut trennt die Teilpruefung echte Symbole von aehnlichen? Ohne Schwelle messen.
async function hintParts(count = 30, pad = 2, mask = true) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const e = new __xpc.SmoothEngine(cv); await e.init();
  const det = new __xpc.GlyphDetector(e); await det.init();
  Object.assign(det.thr, { c: 0.6, p: -2 });
  det.setGlyphs(glyphsFromScene(300, pad, mask), H);
  const [c2, g] = mk(), echt = {}, falsch = {};
  for (let i = 0; i < count; i++) {
    const ms = 1000 + i * 437; drawScene(g, ms);
    const dets = await det.runImage({ w: W, h: H, data: g.getImageData(0, 0, W, H).data }), truth = prompts(ms);
    for (const d of dets) {
      const ok = truth.some(p => p.btn === d.btn && Math.abs(d.x + pad - p.x) < 2.5 && Math.abs(d.y + pad - p.y) < 2.5);
      const key = ok ? d.btn : d.btn + '@' + Math.round(d.x / 10) * 10 + ',' + Math.round(d.y / 10) * 10, o = (ok ? echt : falsch)[key] = (ok ? echt : falsch)[key] || { n: 0, score: ok ? 1 : -1, teil: ok ? 1 : -1 };
      o.n++; o.score = +(ok ? Math.min(o.score, d.score) : Math.max(o.score, d.score)).toFixed(2); o.teil = +(ok ? Math.min(o.teil, d.part) : Math.max(o.teil, d.part)).toFixed(2);
    }
  }
  return { echtSchlechtester: echt, falschBester: falsch };
}

// Automatische Erkennung an Standbildern: nichts ist gelernt. Nach drei Durchgaengen muss jedes feste
// Symbol mit der richtigen Taste gelernt sein, die Fallen duerfen nicht gelernt werden.
async function autoStills(style, thr) {
  Object.assign(GS, { font: "'Segoe UI'", weight: 700, kind: 'dark', size: 36, shape: 'disc' }, style);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const e = new __xpc.SmoothEngine(cv); await e.init();
  const auto = new __xpc.AutoFinder(e); await auto.init();
  if (thr) Object.assign(auto.det.thr, thr);
  auto.pause = 0;
  const tex = e.dev.createTexture({ size: [W, H], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
  const [c2, g] = mk(), learned = [], logs = [];
  let ms = 0;
  for (const t of [1200, 1900, 2400]) {
    drawScene(g, t); e.dev.queue.writeTexture({ texture: tex }, g.getImageData(0, 0, W, H).data, { bytesPerRow: W * 4 }, [W, H]);
    const got = await auto.sweep(tex, W, H, (x, y) => learned.some(l => x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h));
    learned.push(...got); ms = Math.max(ms, auto.last.ms);
    logs.push({ funde: auto.last.found, roh: auto.last.raw, ok: auto.last.ok, abgelehnt: auto.last.rejected, fehler: auto.last.error, top: auto.last.top, liste: auto.last.cands });
  }
  const truth = prompts(1200).filter(p => p.btn !== 'X'), near = (l, p) => Math.abs(l.x + l.w / 2 - p.x - p.w / 2) < p.w * .4 && Math.abs(l.y + l.h / 2 - p.y - p.h / 2) < p.h * .4;
  const res = { richtig: [], falsch: [], fehlt: [] };
  for (const p of truth) { const l = learned.find(l => near(l, p)); if (!l) res.fehlt.push(p.btn); else if (l.b === p.btn) res.richtig.push(`${p.btn} ${l.w}x${l.h}`); else res.falsch.push(`${p.btn} als ${l.b}`); }
  res.falle = learned.filter(l => !truth.some(p => near(l, p))).map(l => `${l.b}@${l.x},${l.y}`);
  window.__learned = learned;
  return Object.assign(res, { ms, logs });
}

// Echte, von Hand gelernte Ausschnitte aus dem Spiel pruefen: findet und benennt die Automatik sie von selbst?
async function autoReal(list) {
  window.__paste = list.map((g, n) => {
    const b = atob(g.d), img = new ImageData(g.w, g.h); let r = 0, gg = 0, bl = 0, cnt = 0;
    for (let i = 0; i < g.w * g.h; i++) { img.data[i * 4] = b.charCodeAt(i * 3); img.data[i * 4 + 1] = b.charCodeAt(i * 3 + 1); img.data[i * 4 + 2] = b.charCodeAt(i * 3 + 2); img.data[i * 4 + 3] = 255; }
    for (let x = 2; x < g.w - 2; x++) { const i = (1 * g.w + x) * 4; r += img.data[i]; gg += img.data[i + 1]; bl += img.data[i + 2]; cnt++; }   // Farbe der Tastenflaeche: oberste Zeilen
    return { x: 500 + n * 160, y: 600, w: g.w, h: g.h, pad: 3, img, fill: `rgb(${Math.round(r / cnt)},${Math.round(gg / cnt)},${Math.round(bl / cnt)})`, b: g.b };
  });
  const r = await autoStills({});
  const got = window.__paste.map(q => { const l = (window.__learned || []).find(l => Math.abs(l.x + l.w / 2 - q.x - q.w / 2) < 8 && Math.abs(l.y + l.h / 2 - q.y - q.h / 2) < 8); return `${q.b}: ${l ? 'gelernt als ' + l.b + ' ' + l.w + 'x' + l.h : 'nicht gelernt'}`; });
  const why = r.logs.flatMap(l => l.abgelehnt).filter(a => /@(5[0-9][0-9]|6[0-9][0-9]|7[0-9][0-9]),6[0-2][0-9] /.test(a));
  window.__paste = null;
  return { got, why: [...new Set(why)].slice(0, 8), ok: r.logs.flatMap(l => l.ok).filter(a => /,6[0-2][0-9] /.test(a)).slice(0, 4) };
}
