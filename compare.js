// Squint Phase 3: the practice-loop maths. Straighten a photo of your study, then compare it with the reference.
import { boxBlur, valueLevels, regions } from './squint.js';
import { solve } from './light.js';

// Perspective map (homography) that sends 4 points `from` onto 4 points `to`. Each point is [x, y].
// A phone photo of paper is a squashed, tilted rectangle; this undoes it.
export function homography(from, to) {
  const A = [], b = [];
  for (let k = 0; k < 4; k++) {
    const [x, y] = from[k], [u, v] = to[k];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const s = solve(A, b);
  return s && [...s, 1];
}

export function applyH(H, x, y) {
  const d = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d];
}

// Straighten: build a w×h picture whose corners come from the 4 tapped corners (top-left, top-right,
// bottom-right, bottom-left) of the source photo. Each new pixel looks up where it lands in the photo.
export function straighten(src, sw, sh, corners, w, h) {
  const H = homography([[0, 0], [w, 0], [w, h], [0, h]], corners), out = new Uint8ClampedArray(w * h * 4);
  if (!H) return null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [u, v] = applyH(H, x + 0.5, y + 0.5), o = (y * w + x) * 4;
    const x0 = Math.floor(u - 0.5), y0 = Math.floor(v - 0.5), fx = u - 0.5 - x0, fy = v - 0.5 - y0;
    for (let c = 0; c < 3; c++) {                                  // blend the 4 nearest photo pixels
      const at = (xx, yy) => src[(Math.min(sh - 1, Math.max(0, yy)) * sw + Math.min(sw - 1, Math.max(0, xx))) * 4 + c];
      out[o + c] = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    }
    out[o + 3] = 255;
  }
  return out;
}

// Stretch values so the darkest 2% is black and the lightest 2% is white.
// A photo of paper is never pure white; this compares relative values, which is what a value study is about.
export function normalise(gray) {
  const s = Float32Array.from(gray).sort(), lo = s[Math.floor(s.length * 0.02)], hi = s[Math.floor(s.length * 0.98)];
  const k = 255 / Math.max(1, hi - lo);
  return gray.map(v => Math.min(255, Math.max(0, (v - lo) * k)));
}

// Squint at both, sort every pixel into k value families (0 = darkest), and compare families.
// diff > 0: your study is lighter there; diff < 0: darker. Spots = the biggest areas that drift, for circling.
export function compareValues(refGray, studyGray, w, h, k, squint) {
  const prep = g => boxBlur(normalise(g), w, h, squint);
  const fam = g => { const lv = valueLevels(g, k); return Uint8Array.from(g, v => { let b = 0; for (let j = 1; j < k; j++) if (Math.abs(lv[j] - v) < Math.abs(lv[b] - v)) b = j; return b; }); };
  const ref = fam(prep(refGray)), study = fam(prep(studyGray)), N = w * h, diff = new Int8Array(N), sign = new Uint8Array(N);
  let same = 0;
  for (let i = 0; i < N; i++) { diff[i] = study[i] - ref[i]; sign[i] = Math.sign(diff[i]) + 1; if (!diff[i]) same++; }
  const spots = regions(sign, w, h)
    .filter(r => r.value !== 1 && r.size > N * 0.005)
    .sort((a, b) => b.size - a.size).slice(0, 5)
    .map(r => ({ x: r.x, y: r.y, r: Math.sqrt(r.size / Math.PI) * 1.4, lighter: r.value === 2, size: r.size / N }));
  return { ref, study, diff, match: same / N, spots };
}

// Drill: two spots whose values are close but whose colours differ a lot, so colour tricks the eye.
// `c` = colour channels (already squinted), `rand` = random numbers 0–1. Returns [[x, y], [x, y]] or null.
export function trickyPair(c, gray, w, h, rand, tries = 400) {
  let best = null, score = -1;
  const sat = i => Math.max(c.r[i], c.g[i], c.b[i]) - Math.min(c.r[i], c.g[i], c.b[i]);
  const hue = i => Math.atan2(Math.sqrt(3) * (c.g[i] - c.b[i]), 2 * c.r[i] - c.g[i] - c.b[i]);
  for (let t = 0; t < tries; t++) {
    const a = [Math.floor(w * (0.1 + 0.8 * rand())), Math.floor(h * (0.1 + 0.8 * rand()))];
    const b = [Math.floor(w * (0.1 + 0.8 * rand())), Math.floor(h * (0.1 + 0.8 * rand()))];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < Math.min(w, h) / 4) continue;
    const i = a[1] * w + a[0], j = b[1] * w + b[0], dv = Math.abs(gray[i] - gray[j]);
    if (dv < 10 || dv > 40) continue;                         // close enough to be hard, different enough to have an answer
    const s = Math.abs(sat(i) - sat(j)) + 40 * Math.abs(Math.sin((hue(i) - hue(j)) / 2));
    if (s > score) { score = s; best = [a, b]; }
  }
  return best;
}
