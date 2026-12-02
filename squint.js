// Squint Phase 0: the image maths. No DOM here, so it runs in the browser and in Node tests.
// "Channels" = {r, g, b} as Float32Arrays (0–255), one number per pixel, row by row.

export function toChannels(data) {
  const n = data.length / 4, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { r[i] = data[i * 4]; g[i] = data[i * 4 + 1]; b[i] = data[i * 4 + 2]; }
  return { r, g, b };
}

// One box-blur pass along lines: each pixel becomes the average of its 2r+1 neighbours (edges repeat).
function pass(src, dst, len, count, step, lineStep, r) {
  const norm = 1 / (2 * r + 1);
  for (let l = 0; l < count; l++) {
    const o = l * lineStep;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[o + Math.min(len - 1, Math.max(0, i)) * step];
    for (let i = 0; i < len; i++) {
      dst[o + i * step] = acc * norm;
      acc += src[o + Math.min(len - 1, i + r + 1) * step] - src[o + Math.max(0, i - r) * step];
    }
  }
}

// "Squint": three box blurs in a row look almost like a soft gaussian blur, and stay fast.
export function boxBlur(ch, w, h, r) {
  r = Math.round(r);
  if (r < 1) return ch.slice();
  const a = ch.slice(), b = new Float32Array(ch.length);
  for (let p = 0; p < 3; p++) { pass(a, b, w, h, 1, w, r); pass(b, a, h, w, w, 1, r); }
  return a;
}

export const blurChannels = (c, w, h, r) => ({ r: boxBlur(c.r, w, h, r), g: boxBlur(c.g, w, h, r), b: boxBlur(c.b, w, h, r) });

// Value (how light or dark), ignoring colour. Standard TV weights: green looks brightest, blue darkest.
export const lumaOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
export function luma(c) {
  const out = new Float32Array(c.r.length);
  for (let i = 0; i < out.length; i++) out[i] = lumaOf(c.r[i], c.g[i], c.b[i]);
  return out;
}

const nearest1 = (centers, v) => {
  let best = 0;
  for (let j = 1; j < centers.length; j++) if (Math.abs(centers[j] - v) < Math.abs(centers[best] - v)) best = j;
  return best;
};

// The k values that best describe this picture (k-means on the value histogram), dark to light.
export function valueLevels(gray, k) {
  const hist = new Float64Array(256);
  for (const v of gray) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
  let c = [], cum = 0;
  for (let i = 0; i < 256 && c.length < k; i++) {      // start from evenly spaced quantiles
    cum += hist[i];
    while (c.length < k && cum >= gray.length * (c.length + 0.5) / k) c.push(i);
  }
  for (let it = 0; it < 30; it++) {
    const s = new Float64Array(k), n = new Float64Array(k);
    for (let i = 0; i < 256; i++) if (hist[i]) { const j = nearest1(c, i); s[j] += hist[i] * i; n[j] += hist[i]; }
    c = c.map((v, j) => (n[j] ? s[j] / n[j] : v));
  }
  return c.sort((a, b) => a - b);
}

export const snap = (v, centers) => centers[nearest1(centers, v)];

// shortcut: fixed hue rule (reds-yellows warm, greens-violets cool); artists judge warm/cool relative to neighbours.
export function temperature([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 20) return 'neutral';
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return h < 80 || h >= 320 ? 'warm' : 'cool';
}

const dist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
export function nearestColour(cols, p) {
  let best = 0, bd = Infinity;
  for (let j = 0; j < cols.length; j++) { const d = dist2(cols[j], p); if (d < bd) { bd = d; best = j; } }
  return best;
}

// Small seeded random numbers, so the same picture always gives the same palette.
function rng(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Main colours (k-means), with each colour's share of the picture.
// Sorted warm, cool, neutral, biggest first. `index` = palette number of every pixel.
export function palette(c, k = 8, seed = 1) {
  const N = c.r.length, step = Math.max(1, Math.floor(N / 20000)), pts = [];
  for (let i = 0; i < N; i += step) pts.push([c.r[i], c.g[i], c.b[i]]);
  const rand = rng(seed), cols = [pts[Math.floor(rand() * pts.length)].slice()], d2 = new Float64Array(pts.length);
  while (cols.length < k) {                             // k-means++: new centres start far from old ones
    let sum = 0;
    for (let i = 0; i < pts.length; i++) { d2[i] = dist2(pts[i], cols[nearestColour(cols, pts[i])]); sum += d2[i]; }
    if (sum === 0) break;                               // fewer distinct colours than k
    let t = rand() * sum, i = 0;
    for (; i < pts.length - 1; i++) { t -= d2[i]; if (t <= 0) break; }
    cols.push(pts[i].slice());
  }
  for (let it = 0; it < 20; it++) {
    const acc = cols.map(() => [0, 0, 0, 0]);
    for (const p of pts) { const a = acc[nearestColour(cols, p)]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++; }
    acc.forEach((a, j) => { if (a[3]) cols[j] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
  }
  const raw = new Uint8Array(N), count = new Float64Array(cols.length), p = [0, 0, 0];
  for (let i = 0; i < N; i++) { p[0] = c.r[i]; p[1] = c.g[i]; p[2] = c.b[i]; raw[i] = nearestColour(cols, p); count[raw[i]]++; }
  const group = { warm: 0, cool: 1, neutral: 2 };
  const order = cols.map((rgb, j) => ({ rgb: rgb.map(Math.round), share: count[j] / N, temp: temperature(rgb), j }))
    .filter(x => x.share > 0)
    .sort((a, b) => group[a.temp] - group[b.temp] || b.share - a.share);
  const remap = new Uint8Array(cols.length);
  order.forEach((x, n) => { remap[x.j] = n; });
  const index = raw.map(j => remap[j]);
  return { colours: order.map(({ rgb, share, temp }) => ({ rgb, share, temp })), index };
}

// How warm each pixel leans compared with the picture as a whole (red minus blue, minus the median).
// Relative, so a photo under orange light still shows which parts are cooler.
export function warmth(c) {
  const N = c.r.length, w = new Float32Array(N), hist = new Uint32Array(511);
  for (let i = 0; i < N; i++) { w[i] = c.r[i] - c.b[i]; hist[Math.round(w[i]) + 255]++; }
  let cum = 0, med = 0;
  for (; med < 511; med++) { cum += hist[med]; if (cum >= N / 2) break; }
  for (let i = 0; i < N; i++) w[i] -= med - 255;
  return w;
}

// Superpixels (simplified SLIC): split the picture into about (w*h)/(S*S) patches of similar colour.
// Each patch is a flat "plane" or "block" to paint. Returns patch id per pixel and each patch's mean colour.
export function superpixels(c, w, h, S, m = 60, iters = 5) {
  let cs = [];
  for (let y = S / 2; y < h; y += S) for (let x = S / 2; x < w; x += S) {
    const i = Math.floor(y) * w + Math.floor(x);
    cs.push([x, y, c.r[i], c.g[i], c.b[i]]);
  }
  const N = w * h, labels = new Int32Array(N), dist = new Float32Array(N), ws = (m / S) ** 2;
  for (let it = 0; it < iters; it++) {
    dist.fill(Infinity);
    cs.forEach(([cx, cy, cr, cg, cb], j) => {
      const x0 = Math.max(0, Math.floor(cx - S)), x1 = Math.min(w - 1, Math.ceil(cx + S));
      const y0 = Math.max(0, Math.floor(cy - S)), y1 = Math.min(h - 1, Math.ceil(cy + S));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        const D = (c.r[i] - cr) ** 2 + (c.g[i] - cg) ** 2 + (c.b[i] - cb) ** 2 + ((x - cx) ** 2 + (y - cy) ** 2) * ws;
        if (D < dist[i]) { dist[i] = D; labels[i] = j; }
      }
    });
    const acc = cs.map(() => [0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < N; i++) {
      if (dist[i] === Infinity) continue;
      const a = acc[labels[i]];
      a[0] += i % w; a[1] += Math.floor(i / w); a[2] += c.r[i]; a[3] += c.g[i]; a[4] += c.b[i]; a[5]++;
    }
    cs = acc.map((a, j) => (a[5] ? a.slice(0, 5).map(v => v / a[5]) : cs[j]));
  }
  // Every pixel sits within S of a starting centre, but centres drift; give any missed pixel its nearest patch.
  for (let i = 0; i < N; i++) if (dist[i] === Infinity) labels[i] = i ? labels[i - 1] : 0;
  return { labels, means: cs.map(q => [q[2], q[3], q[4]]) };
}

// Connected areas of the same value in `map`. For each: value, size, and a point inside it for a label.
export function regions(map, w, h) {
  const N = w * h, id = new Int32Array(N).fill(-1), out = [], stack = [];
  for (let s = 0; s < N; s++) {
    if (id[s] >= 0) continue;
    const k = out.length, v = map[s];
    let size = 0, sx = 0, sy = 0;
    id[s] = k; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i - x) / w;
      size++; sx += x; sy += y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && id[j] < 0 && map[j] === v) { id[j] = k; stack.push(j); }
    }
    out.push({ value: v, size, cx: sx / size, cy: sy / size, x: 0, y: 0, d: Infinity });
  }
  for (let i = 0; i < N; i++) {           // label point: the region's own pixel nearest its centre
    const r = out[id[i]], x = i % w, y = (i - x) / w, d = (x - r.cx) ** 2 + (y - r.cy) ** 2;
    if (d < r.d) { r.d = d; r.x = x; r.y = y; }
  }
  return out.map(({ value, size, x, y }) => ({ value, size, x, y }));
}

export const hex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
