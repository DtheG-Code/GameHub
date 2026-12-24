// Bildglaettung: erzeugt per WebGPU Zwischenbilder fuer einen Videostream.
// Ablauf: Bild uebernehmen -> Duplikate verwerfen -> Bewegung schaetzen (A->B und B->A)
//         -> Zwischenbild an beliebiger Position t -> scharf hochskalieren.

const LEVELS = 5; // Pyramide: 1/2, 1/4, ... 1/32 der Bildgroesse

const WGSL_DOWN = `
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(dst);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let uv = (vec2f(id.xy) + 0.5) / vec2f(size);
  let c = textureSampleLevel(src, smp, uv, 0).rgb;
  let l = dot(c, vec3f(0.299, 0.587, 0.114));
  textureStore(dst, id.xy, vec4f(l, l, l, 1.0));
}`;

const WGSL_DIFF = `
struct R { sum: atomic<u32>, changed: atomic<u32>, n: atomic<u32> };
@group(0) @binding(0) var a: texture_2d<f32>;
@group(0) @binding(1) var b: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> r: R;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(a);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let d = abs(textureLoad(a, id.xy, 0).r - textureLoad(b, id.xy, 0).r);
  atomicAdd(&r.sum, u32(d * 2048.0));
  atomicAdd(&r.n, 1u);
  if (d > 0.012) { atomicAdd(&r.changed, 1u); }
}`;

const WGSL_FLOW = `
struct P { full: vec2f, scale: f32, lambda: f32, coarsest: u32, finest: u32 };
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var A: texture_2d<f32>;
@group(0) @binding(2) var B: texture_2d<f32>;
@group(0) @binding(3) var C: texture_2d<f32>;
@group(0) @binding(4) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var<uniform> u: P;

fn sad(p: vec2f, v: vec2f, tx: vec2f) -> f32 {
  let d = v / u.full;
  var s = 0.0;
  for (var y = -3; y <= 3; y++) { for (var x = -3; x <= 3; x++) {
    let o = p + vec2f(f32(x), f32(y)) * tx;
    s += abs(textureSampleLevel(A, smp, o, 0).r - textureSampleLevel(B, smp, o + d, 0).r);
  } }
  let q = p + d;
  let outside = any(q < vec2f(0.0)) || any(q > vec2f(1.0));
  return s / 49.0 + select(0.0, 0.08, outside);
}

@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(dst);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let uv = (vec2f(id.xy) + 0.5) / vec2f(size);
  let tx = 1.0 / vec2f(textureDimensions(A));
  var best = vec2f(0.0);
  var prior = vec2f(0.0);
  var cost = sad(uv, best, tx) - 0.002; // Stillstand leicht bevorzugen
  if (u.coarsest == 1u) {
    for (var y = -7; y <= 7; y++) { for (var x = -7; x <= 7; x++) {
      let v = vec2f(f32(x), f32(y)) * u.scale;
      let c = sad(uv, v, tx) + u.lambda * length(v) * 0.25;
      if (c < cost) { cost = c; best = v; }
    } }
  } else {
    let cs = vec2i(textureDimensions(C));
    let ci = vec2i(uv * vec2f(cs));
    prior = textureSampleLevel(C, smp, uv, 0).xy;
    cost += u.lambda * length(prior);
    for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
      let v = textureLoad(C, clamp(ci + vec2i(x, y), vec2i(0), cs - 1), 0).xy;
      let c = sad(uv, v, tx) + u.lambda * length(v - prior);
      if (c < cost) { cost = c; best = v; }
    } }
  }
  // Umgebung verfeinern, auf der feinsten Stufe bis unter einen Pixel
  var step = u.scale;
  let rounds = select(2, 4, u.finest == 1u);
  for (var i = 0; i < rounds; i++) {
    let mid = best;
    for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
      if (x == 0 && y == 0) { continue; }
      let v = mid + vec2f(f32(x), f32(y)) * step;
      let c = sad(uv, v, tx) + u.lambda * length(v - prior);
      if (c < cost) { cost = c; best = v; }
    } }
    step *= 0.5;
  }
  textureStore(dst, id.xy, vec4f(best, cost, 1.0));
}`;

// Vektormedian: Ausreisser entfernen, Bewegungskanten erhalten
const WGSL_MEDIAN = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2i(textureDimensions(src));
  let p = vec2i(id.xy);
  if (p.x >= size.x || p.y >= size.y) { return; }
  var v: array<vec4f, 9>;
  for (var i = 0; i < 9; i++) {
    v[i] = textureLoad(src, clamp(p + vec2i(i % 3 - 1, i / 3 - 1), vec2i(0), size - 1), 0);
  }
  var best = 4; var bestSum = 1e9;
  for (var i = 0; i < 9; i++) {
    var s = 0.0;
    for (var j = 0; j < 9; j++) { s += length(v[i].xy - v[j].xy); }
    if (i == 4) { s *= 0.9; }
    if (s < bestSum) { bestSum = s; best = i; }
  }
  textureStore(dst, p, v[best]);
}`;

let WGSL_INTERP = `
struct P { full: vec2f, t: f32, pad: f32 };
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var A: texture_2d<f32>;
@group(0) @binding(2) var B: texture_2d<f32>;
@group(0) @binding(3) var FA: texture_2d<f32>;
@group(0) @binding(4) var FB: texture_2d<f32>;
@group(0) @binding(5) var dst: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(6) var<uniform> u: P;

fn sa(p: vec2f) -> vec3f { return textureSampleLevel(A, smp, p, 0).rgb; }
fn sb(p: vec2f) -> vec3f { return textureSampleLevel(B, smp, p, 0).rgb; }
fn fa(p: vec2f) -> vec2f { return textureSampleLevel(FA, smp, p, 0).xy; }
fn fb(p: vec2f) -> vec2f { return textureSampleLevel(FB, smp, p, 0).xy; }

const TAPS = array<vec2f, 13>(vec2f(0,0), vec2f(-2,0), vec2f(2,0), vec2f(0,-2), vec2f(0,2),
                              vec2f(-4,-4), vec2f(4,-4), vec2f(-4,4), vec2f(4,4),
                              vec2f(-12,0), vec2f(12,0), vec2f(0,-12), vec2f(0,12));
fn match_cost(p: vec2f, v: vec2f) -> f32 {
  let oa = p - u.t * v / u.full;
  let ob = p + (1.0 - u.t) * v / u.full;
  var s = 0.0;
  for (var i = 0; i < 13; i++) {
    let o = TAPS[i] / u.full;
    s += dot(abs(sa(oa + o) - sb(ob + o)), vec3f(0.3333));
  }
  return s / 13.0;
}

@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(dst);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let p = (vec2f(id.xy) + 0.5) / u.full;
  let t = u.t;

  // Stehende Anzeigen (HUD, Karte, Text) unveraendert uebernehmen. Voellig glatte Flaechen nicht abkuerzen,
  // sonst verschwaenden duenne Gegenstaende, die gerade davor vorbeiziehen.
  // (Geprueft und verworfen: nur den Bildpunkt selbst zu betrachten. Das haelt bewegte Muster fuer stehend.)
  var still = 0.0; var lo = vec3f(1.0); var hi = vec3f(0.0);
  for (var i = 0; i < 9; i++) {
    let c = sa(p + TAPS[i] / u.full);
    still = max(still, dot(abs(c - sb(p + TAPS[i] / u.full)), vec3f(0.3333)));
    lo = min(lo, c); hi = max(hi, c);
  }
  if (still < 0.012 && dot(hi - lo, vec3f(0.3333)) > 0.01) { textureStore(dst, id.xy, vec4f(mix(sa(p), sb(p), t), 1.0)); return; }

  // Kandidaten: Bewegung beider Richtungen, auf die Zwischenzeit zurueckverfolgt
  var v = fa(p); v = fa(p - t * v / u.full); v = fa(p - t * v / u.full);
  var w = fb(p); w = fb(p - (1.0 - t) * w / u.full); w = fb(p - (1.0 - t) * w / u.full);
  var best = v;
  var cost = match_cost(p, v);
  let cw = match_cost(p, -w);
  if (cw < cost) { cost = cw; best = -w; }
  let gs = 1.0 / vec2f(textureDimensions(FA));
  for (var i = 0; i < 4; i++) {
    let o = vec2f(f32(i32(i == 0) - i32(i == 1)), f32(i32(i == 2) - i32(i == 3))) * gs * 3.0;
    let n1 = fa(p - t * best / u.full + o);
    let c1 = match_cost(p, n1) + 0.002;
    if (c1 < cost) { cost = c1; best = n1; }
    let n2 = -fb(p + (1.0 - t) * best / u.full + o);
    let c2 = match_cost(p, n2) + 0.002;
    if (c2 < cost) { cost = c2; best = n2; }
  }
  let c0 = match_cost(p, vec2f(0.0));
  if (c0 < cost) { cost = c0; best = vec2f(0.0); }
  // Passt noch nichts gut, ist die Bewegung hier vermutlich verfaelscht, typisch neben stehenden Anzeigen
  // oder an Objektkanten. Dann auch die Bewegung weiter entfernter Stellen anbieten: Der Hintergrund bewegt
  // sich meist ueberall gleich (Kameraschwenk), und weiter weg ist die Schaetzung ungestoert.
  if (cost > 0.03) {
    for (var i = 0; i < 8; i++) {
      let o = vec2f(f32(i32(i % 4 == 0) - i32(i % 4 == 1)), f32(i32(i % 4 == 2) - i32(i % 4 == 3))) * gs * select(10.0, 28.0, i >= 4);
      let n1 = fa(p + o);
      let c1 = match_cost(p, n1) + 0.004;
      if (c1 < cost) { cost = c1; best = n1; }
    }
  }

  let pa = p - t * best / u.full;
  let pb = p + (1.0 - t) * best / u.full;
  // Verdeckung: Seite bevorzugen, deren eigene Bewegung zum gewaehlten Vektor passt
  let ea = length(fa(pa) - best);
  let eb = length(fb(pb) + best);
  let ina = select(0.0, 1.0, all(pa >= vec2f(0.0)) && all(pa <= vec2f(1.0)));
  let inb = select(0.0, 1.0, all(pb >= vec2f(0.0)) && all(pb <= vec2f(1.0)));
  let wa = (1.0 - t) * exp(-ea * 0.35) * ina + 1e-4;
  let wb = t * exp(-eb * 0.35) * inb + 1e-4;
  var c = (sa(pa) * wa + sb(pb) * wb) / (wa + wb);
  // Unklare Stellen: lieber das zeitlich naehere Originalbild als ein falsches Gebilde
  // u.pad = 1 (Einstellung "Vorsichtig"): schon bei kleinerer Unsicherheit das Originalbild nehmen
  let near = select(sb(p), sa(p), t < 0.5);
  c = mix(c, near, smoothstep(mix(0.18, 0.07, u.pad), mix(0.40, 0.17, u.pad), cost));
  textureStore(dst, id.xy, vec4f(c, 1.0));
}`;

// Ausgabe: Catmull-Rom-Skalierung plus kontrastabhaengige Schaerfung
const WGSL_PRESENT = `
struct P { src: vec2f, sharp: f32, pad: f32 };
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var<uniform> u: P;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return V(vec4f(p * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), p);
}
fn s(p: vec2f) -> vec3f { return textureSampleLevel(tex, smp, p, 0).rgb; }
fn cubic(uv: vec2f) -> vec3f {
  let pos = uv * u.src; let c = floor(pos - 0.5) + 0.5; let f = pos - c;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let a = (c - 1.0) / u.src; let b = (c + w2 / w12) / u.src; let d = (c + 2.0) / u.src;
  return s(vec2f(a.x,a.y))*w0.x*w0.y + s(vec2f(b.x,a.y))*w12.x*w0.y + s(vec2f(d.x,a.y))*w3.x*w0.y
       + s(vec2f(a.x,b.y))*w0.x*w12.y + s(vec2f(b.x,b.y))*w12.x*w12.y + s(vec2f(d.x,b.y))*w3.x*w12.y
       + s(vec2f(a.x,d.y))*w0.x*w3.y + s(vec2f(b.x,d.y))*w12.x*w3.y + s(vec2f(d.x,d.y))*w3.x*w3.y;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  var c = cubic(v.uv);
  if (u.sharp > 0.0) {
    let px = 1.0 / u.src;
    let n = s(v.uv + vec2f(0.0, -px.y)); let e = s(v.uv + vec2f(px.x, 0.0));
    let so = s(v.uv + vec2f(0.0, px.y)); let w = s(v.uv + vec2f(-px.x, 0.0));
    let lo = min(c, min(min(n, e), min(so, w))); let hi = max(c, max(max(n, e), max(so, w)));
    let amp = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, vec3f(1e-3)), vec3f(0.0), vec3f(1.0)));
    let k = -amp * mix(0.0, 0.2, u.sharp);
    c = clamp((c + (n + e + so + w) * k) / (1.0 + 4.0 * k), lo - 0.02, hi + 0.02);
  }
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0);
}`;

class SmoothEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.target = 120;      // gewuenschte Bilder pro Sekunde, 0 = nur anzeigen
    this.sharp = 0.5;
    this.frames = [];       // bestaetigte, einmalige Bilder in zeitlicher Reihenfolge
    this.pairs = new Map(); // seq des zweiten Bildes -> {fa, fb, cut}
    this.pool = [];
    this.flowPool = [];
    this.seq = 0;
    this.interval = 1000 / 30;
    this.gaps = [];
    this.offset = null;
    this.jitter = 0;
    this.lastShown = '';
    this.refresh = 1000 / 60;
    this.stats = { inFps: 0, outFps: 0, delay: 0, dropped: 0, unique: 0, shown: 0, gen: 0, gpu: '' };
    this.win = { t: 0, unique: 0, shown: 0 };
    this.busy = 0;
  }

  async init() {
    if (!navigator.gpu) throw new Error('WebGPU ist nicht verfügbar');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('keine passende Grafikkarte gefunden');
    const inf = adapter.info || {};
    this.stats.gpu = [inf.vendor, inf.architecture, inf.description].filter(Boolean).join(' ');
    const d = this.dev = await adapter.requestDevice();
    d.lost.then(i => { this.dead = true; if (this.onlost) this.onlost(i.message); });
    d.addEventListener('uncapturederror', e => { this.lastError = e.error.message; console.error('[Bildglättung]', e.error.message); });
    this.ctx = this.canvas.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device: d, format: this.format, alphaMode: 'opaque' });
    this.smp = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const comp = code => d.createComputePipelineAsync({ layout: 'auto', compute: { module: d.createShaderModule({ code }), entryPoint: 'main' } });
    const pm = d.createShaderModule({ code: WGSL_PRESENT });
    [this.pDown, this.pDiff, this.pFlow, this.pMedian, this.pInterp, this.pPresent] = await Promise.all([
      comp(WGSL_DOWN), comp(WGSL_DIFF), comp(WGSL_FLOW), comp(WGSL_MEDIAN), comp(WGSL_INTERP),
      d.createRenderPipelineAsync({ layout: 'auto', vertex: { module: pm, entryPoint: 'vs' }, fragment: { module: pm, entryPoint: 'fs', targets: [{ format: this.format }] }, primitive: { topology: 'triangle-list' } }),
    ]);
    this.interpU = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.presentU = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  tex(w, h, format, usage) { return this.dev.createTexture({ size: [w, h], format, usage }); }

  resize(w, h) {
    const T = GPUTextureUsage, S = T.TEXTURE_BINDING | T.STORAGE_BINDING;
    for (const t of this.all || []) t.destroy();
    this.all = [];
    const mk = (...a) => { const t = this.tex(...a); this.all.push(t); return t; };
    this.gen = (this.gen || 0) + 1; // laufende Arbeiten an alten Texturen verwerfen
    this.w = w; this.h = h;
    this.dims = [];
    for (let k = 0; k < LEVELS; k++) this.dims.push([Math.ceil(w / 2 ** (k + 1)), Math.ceil(h / 2 ** (k + 1))]);
    const grid = k => [Math.ceil(this.dims[k][0] / 2), Math.ceil(this.dims[k][1] / 2)];
    this.pool = Array.from({ length: 7 }, () => ({
      color: mk(w, h, 'rgba8unorm', T.TEXTURE_BINDING | T.COPY_DST | T.COPY_SRC | T.RENDER_ATTACHMENT),
      lum: this.dims.map(([a, b]) => mk(a, b, 'rgba16float', S)),
    }));
    this.flowPool = Array.from({ length: 6 }, () => ({ fa: mk(...grid(0), 'rgba16float', S), fb: mk(...grid(0), 'rgba16float', S) }));
    this.tmp = this.dims.map((_, k) => [mk(...grid(k), 'rgba16float', S), mk(...grid(k), 'rgba16float', S)]);
    this.mid = mk(w, h, 'rgba8unorm', S | T.COPY_SRC);
    this.flowU = this.dims.map((_, k) => {
      const b = this.dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      const a = new ArrayBuffer(32), f = new Float32Array(a), u = new Uint32Array(a);
      f[0] = w; f[1] = h; f[2] = 2 ** (k + 1); f[3] = 0.0005 * 1080 / h;
      u[4] = k === LEVELS - 1 ? 1 : 0; u[5] = k === 0 ? 1 : 0;
      this.dev.queue.writeBuffer(b, 0, a);
      return b;
    });
    this.diffPool = [];
    this.frames = []; this.pairs.clear(); this.lastShown = ''; this.offset = null; this.gaps = [];
  }

  pass(enc, pipe, entries, [w, h]) {
    const p = enc.beginComputePass();
    p.setPipeline(pipe);
    p.setBindGroup(0, this.dev.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: entries.map((r, binding) => ({ binding, resource: r instanceof GPUTexture ? r.createView() : r instanceof GPUBuffer ? { buffer: r } : r })),
    }));
    p.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
    p.end();
  }

  encodeFlow(enc, from, to, out) {
    let coarse = null;
    for (let k = LEVELS - 1; k >= 0; k--) {
      const [raw, clean] = this.tmp[k];
      const dst = k === 0 ? out : clean;
      const g = [raw.width, raw.height];
      // Auf der groebsten Stufe gibt es noch keine Vorgabe; eine unbenutzte Textur fuellt den Platz.
      this.pass(enc, this.pFlow, [this.smp, from.lum[k], to.lum[k], coarse || this.tmp[0][1], raw, this.flowU[k]], g);
      this.pass(enc, this.pMedian, [raw, dst], g);
      coarse = dst;
    }
  }

  // Nimmt ein Bild an. t = Inhaltszeit in ms, arrival = lokale Ankunftszeit.
  async push(source, w, h, t, arrival) {
    if (this.dead) return false;
    if (w !== this.w || h !== this.h) this.resize(w, h);
    const slot = this.pool.pop();
    if (!slot) { this.stats.dropped++; return false; }
    const gen = this.gen, d = this.dev;
    d.queue.copyExternalImageToTexture({ source }, { texture: slot.color }, [w, h]);
    const enc = d.createCommandEncoder();
    let src = slot.color;
    slot.lum.forEach((l, k) => { this.pass(enc, this.pDown, [this.smp, src, l], this.dims[k]); src = l; });
    const prev = this.pending || this.frames[this.frames.length - 1];
    let same = false, cut = false;
    if (prev) {
      const b = this.diffPool.pop() || {
        s: d.createBuffer({ size: 12, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST }),
        r: d.createBuffer({ size: 12, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }),
      };
      enc.clearBuffer(b.s);
      this.pass(enc, this.pDiff, [prev.slot.lum[1], slot.lum[1], b.s], this.dims[1]);
      enc.copyBufferToBuffer(b.s, 0, b.r, 0, 12);
      d.queue.submit([enc.finish()]);
      await b.r.mapAsync(GPUMapMode.READ);
      const [sum, changed, n] = new Uint32Array(b.r.getMappedRange());
      b.r.unmap();
      if (gen !== this.gen) return false;
      this.diffPool.push(b);
      const mean = sum / 2048 / n;
      // Wiederholte Bilder unterscheiden sich nach der Videokompression leicht. Deshalb am ueblichen
      // Unterschied neuer Bilder messen; bei langsamer Bewegung sinkt dieser Massstab mit.
      same = (changed / n < 0.0004 && mean < 0.0025) || (mean < 0.008 && mean < (this.typical || 0) * 0.2);
      this.typical = same ? this.typical * 0.93 : (this.typical || mean) * 0.7 + Math.min(mean, 0.15) * 0.3;
      cut = mean > 0.2;
      this.lastDiff = { mean, changed: changed / n };
    } else d.queue.submit([enc.finish()]);

    const last = this.frames[this.frames.length - 1];
    if (same || (last && t <= last.t)) { this.pool.push(slot); return false; }
    const f = { slot, t, arrival, seq: ++this.seq };
    if (last) {
      const gap = t - last.t;
      if (gap < 120) { this.gaps.push(gap); if (this.gaps.length > 9) this.gaps.shift(); }
      this.interval = [...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 1] || gap;
      const fl = this.flowPool.pop();
      if (fl && !cut && gap < 120 && this.wantsInterp()) {
        const e2 = d.createCommandEncoder();
        this.encodeFlow(e2, last.slot, slot, fl.fa);
        this.encodeFlow(e2, slot, last.slot, fl.fb);
        d.queue.submit([e2.finish()]);
        this.pairs.set(f.seq, fl);
      } else if (fl) this.flowPool.push(fl);
    }
    this.frames.push(f);
    while (this.frames.length > 4) this.release(this.frames.shift());
    this.clock(t, performance.now());
    this.win.unique++;
    if (this.onframe) this.onframe(f);
    return true;
  }

  // Inhaltszeit des Bildes, das gerade auf dem Schirm ist (fuer Einblendungen, die mit dem Bild mitlaufen).
  contentTime(now) { return this.offset === null ? -1 : now - this.offset - (this.steps() > 1 ? this.stats.delay : 0); }

  // Neuestes Bild als Pixel, exakt so, wie die Erkennung es sieht.
  async snapshot() {
    const f = this.frames[this.frames.length - 1];
    if (!f || this.dead) return null;
    const w = this.w, h = this.h, bpr = Math.ceil(w * 4 / 256) * 256;
    const buf = this.dev.createBuffer({ size: bpr * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = this.dev.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: f.slot.color }, { buffer: buf, bytesPerRow: bpr }, [w, h]);
    this.dev.queue.submit([enc.finish()]);
    await buf.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(buf.getMappedRange()), data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) data.set(src.subarray(y * bpr, y * bpr + w * 4), y * w * 4);
    buf.destroy();
    return { w, h, data };
  }

  release(f) {
    this.pool.push(f.slot);
    const p = this.pairs.get(f.seq);
    if (p) { this.pairs.delete(f.seq); this.flowPool.push(p); }
    // Das Paar des Nachfolgers braucht dieses Bild und wird nicht mehr abgespielt.
  }

  wantsInterp() { return this.target > 0 && Math.min(this.target, 1000 / this.refresh * 1.05) * this.interval / 1000 > 1.4; }

  // Verknuepft Inhaltszeit mit lokaler Zeit; folgt schnell nach unten, langsam nach oben.
  clock(t, ready) {
    const o = ready - t;
    if (this.offset === null || Math.abs(o - this.offset) > 250) { this.offset = o; this.jitter = 0; return; }
    const late = o - this.offset;
    this.offset += late < 0 ? late * 0.2 : late * 0.02;
    this.jitter = Math.max(Math.min(late, 12), this.jitter * 0.97);
  }

  steps() {
    if (!this.wantsInterp()) return 1;
    const hz = Math.min(this.target, 1000 / this.refresh * 1.02);
    return Math.max(1, Math.round(hz * this.interval / 1000));
  }

  tick(now) {
    if (this.lastTick) {
      const dt = now - this.lastTick;
      if (dt > 2 && dt < 40) this.refresh += (dt - this.refresh) * 0.05;
    }
    this.lastTick = now;
    if (now - this.win.t > 1000) {
      const s = (now - this.win.t) / 1000;
      if (this.win.t) { this.stats.inFps = this.win.unique / s; this.stats.outFps = this.win.shown / s; }
      this.win = { t: now, unique: 0, shown: 0 };
    }
    if (!this.frames.length || this.dead) return;
    const n = this.steps();
    const last = this.frames[this.frames.length - 1];
    let f = last, phase = 1;
    if (n > 1) {
      const delay = this.interval * (1 - 1 / n) + Math.max(1, this.jitter);
      this.stats.delay = delay;
      const c = now - this.offset - delay;
      for (let i = 1; i < this.frames.length; i++) {
        const a = this.frames[i - 1], b = this.frames[i];
        if (c < b.t) {
          const k = Math.floor((c - a.t) / (b.t - a.t) * n + 1e-3) / n;
          if (k <= 0) { f = a; phase = 1; } else { f = b; phase = k; }
          break;
        }
      }
    } else this.stats.delay = 0;
    if (phase < 1 && !this.pairs.has(f.seq)) { f = this.frames[this.frames.indexOf(f) - 1] || f; phase = 1; }
    const pos = f.seq - 1 + phase;
    if (pos <= this.shownPos && this.shownGen === this.gen) return; // nie rueckwaerts, nichts doppelt
    this.shownPos = pos; this.shownGen = this.gen;
    this.draw(f, phase);
    this.win.shown++; this.stats.shown++;
    if (this.onshow) this.onshow(now, f, phase);
  }

  encodeInterp(enc, a, b, pair, t) {
    this.dev.queue.writeBuffer(this.interpU, 0, new Float32Array([this.w, this.h, t, this.calm ? 1 : 0]));
    this.pass(enc, this.pInterp, [this.smp, a.slot.color, b.slot.color, pair.fa, pair.fb, this.mid, this.interpU], [this.w, this.h]);
  }

  draw(f, phase) {
    const enc = this.dev.createCommandEncoder();
    let src = f.slot.color;
    if (phase < 1) {
      const a = this.frames[this.frames.indexOf(f) - 1];
      this.encodeInterp(enc, a, f, this.pairs.get(f.seq), phase);
      src = this.mid;
      this.stats.gen++;
    }
    this.dev.queue.writeBuffer(this.presentU, 0, new Float32Array([this.w, this.h, this.sharp, 0]));
    const p = enc.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    p.setPipeline(this.pPresent);
    p.setBindGroup(0, this.dev.createBindGroup({ layout: this.pPresent.getBindGroupLayout(0), entries: [
      { binding: 0, resource: this.smp }, { binding: 1, resource: src.createView() }, { binding: 2, resource: { buffer: this.presentU } }] }));
    p.draw(3);
    p.end();
    this.dev.queue.submit([enc.finish()]);
  }

  // ---- Anbindung an ein <video> ----
  attach(video) {
    this.detach();
    this.video = video;
    const token = this.token = {};
    let chain = Promise.resolve();
    const onFrame = (now, m) => {
      if (this.token !== token) return;
      video.requestVideoFrameCallback(onFrame);
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h || this.busy > 2) { this.stats.dropped++; return; }
      const t = m.rtpTimestamp !== undefined ? this.unwrap(m.rtpTimestamp) : m.mediaTime * 1000;
      this.busy++;
      // Reihenfolge erhalten: jedes Bild wird mit seinem direkten Vorgaenger verglichen.
      chain = chain.then(() => this.push(video, w, h, t, now)).catch(e => { this.lastError = String(e); }).finally(() => { this.busy--; });
    };
    video.requestVideoFrameCallback(onFrame);
    const loop = now => { if (this.token !== token) return; requestAnimationFrame(loop); this.tick(now); if (this.onrender) this.onrender(now); };
    requestAnimationFrame(loop);
  }

  unwrap(rtp) { // 32-Bit-Ueberlauf der RTP-Uhr (90 kHz) ausgleichen
    if (this.rtp === undefined) { this.rtp = rtp; this.rtpT = rtp / 90; return this.rtpT; }
    this.rtpT += ((rtp - this.rtp) | 0) / 90; this.rtp = rtp;
    return this.rtpT;
  }

  detach() { this.token = null; this.video = null; this.frames.forEach(f => this.release(f)); this.frames = []; this.lastTick = 0; this.offset = null; }
}
