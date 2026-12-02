// Squint Phase 1: guess where the light comes from, using the picture's 3D shape.
import { valueLevels, boxBlur } from './squint.js';
// Coordinates: x to the right, y DOWN (like the picture), z out of the screen toward you.

// Surface directions ("normals") from a height map where bigger = closer to you.
// Each normal is a little arrow sticking straight out of the surface.
// Returns 3 numbers per pixel; [0,0,0] marks pixels we can't trust (depth jumps at object edges).
export function normals(height, w, h, scale = 1) {
  const n = new Float32Array(w * h * 3);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = (height[i + 1] - height[i - 1]) / 2 * scale, gy = (height[i + w] - height[i - w]) / 2 * scale;
    const len = Math.hypot(gx, gy, 1);
    if (len > 5) continue;   // steeper than ~80°: usually an edge between objects, not a real surface
    n[i * 3] = -gx / len; n[i * 3 + 1] = -gy / len; n[i * 3 + 2] = 1 / len;
  }
  return n;
}

// Solve a small square system A·x = b (Gaussian elimination). A is a list of rows.
export function solve(A, b) {
  const k = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) return null;
    for (let r = 0; r < k; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let j = c; j <= k; j++) M[r][j] -= f * M[c][j]; }
  }
  return M.map((r, i) => r[k] / r[i]);
}

// Find the light: assume brightness ≈ (how much the surface faces the light) + a constant (fill light).
// That's a straight-line fit, so least squares finds the light arrow v and the fill b in one go.
// Pixels facing away from the light are in shadow and don't follow the rule, so we refit without them.
export function fitLight(gray, nrm, w, h) {
  let use = new Uint8Array(w * h);
  // Only surfaces that tilt (more than ~15°) say anything about direction; flat walls and tables just add noise.
  for (let i = 0; i < w * h; i++) use[i] = nrm[i * 3 + 2] > 0 && nrm[i * 3 + 2] < 0.97 && gray[i] > 8 && gray[i] < 250 ? 1 : 0;
  let v = null, b = 0, r2 = 0, count = 0;
  for (let round = 0; round < 4; round++) {
    const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], y = [0, 0, 0, 0];
    let sum = 0, sum2 = 0; count = 0;
    for (let i = 0; i < w * h; i++) {
      if (!use[i]) continue;
      const f = [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2], 1], g = gray[i];
      for (let r = 0; r < 4; r++) { y[r] += f[r] * g; for (let c = 0; c < 4; c++) A[r][c] += f[r] * f[c]; }
      sum += g; sum2 += g * g; count++;
    }
    if (count < 50) return null;
    for (let r = 0; r < 4; r++) A[r][r] += 1e-3 * count;   // tiny nudge so flat backgrounds can't break the maths
    const s = solve(A, y);
    if (!s) return null;
    v = s.slice(0, 3); b = s[3];
    let err = 0;
    for (let i = 0; i < w * h; i++) if (use[i]) err += (nrm[i * 3] * v[0] + nrm[i * 3 + 1] * v[1] + nrm[i * 3 + 2] * v[2] + b - gray[i]) ** 2;
    r2 = 1 - err / Math.max(1e-9, sum2 - sum * sum / count);
    if (round < 3) for (let i = 0; i < w * h; i++)
      if (use[i] && nrm[i * 3] * v[0] + nrm[i * 3 + 1] * v[1] + nrm[i * 3 + 2] * v[2] <= 0) use[i] = 0;
  }
  const len = Math.hypot(...v) || 1, dir = v.map(c => c / len);
  return {
    dir,                                                          // unit arrow pointing toward the light
    angle: (Math.atan2(-dir[1], dir[0]) * 180 / Math.PI + 360) % 360,  // in the picture: 0 = right, 90 = top, 180 = left
    side: Math.hypot(dir[0], dir[1]),                             // 0 = light straight from the front, 1 = fully from the side
    fit: r2,                                                      // 0–1: how well the simple light rule explains the picture
    pixels: count,
  };
}

// Where the lamp really was, as you'd say it. Angles as in fitLight.
export const DIRECTIONS = [
  ['upper left', 135], ['top', 90], ['upper right', 45],
  ['left', 180], null, ['right', 0],
  ['lower left', 225], ['bottom', 270], ['lower right', 315],
];

export const angleGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
export const CORRECT_WITHIN = 45;   // degrees: the guess must point to the same or a neighbouring half-way direction

// Go / no-go for Phase 1: at least 16 of 20 (80%) correct.
export function verdict(results) {
  const right = results.filter(r => r.correct).length, n = results.length;
  if (n < 20) return { right, n, text: `${right} of ${n} correct so far. Need 16 of 20.` };
  return right >= 0.8 * n
    ? { right, n, go: true, text: `${right} of ${n} correct: GO. Build Light Lab on the automatic light guess.` }
    : { right, n, go: false, text: `${right} of ${n} correct: NO-GO. Use the drag-the-light fallback.` };
}

// ---- Phase 2: Light Lab ----

// A light direction from a point on the sphere twin: (x, y) from -1 to 1, measured from the ball's centre.
// Dragging the sun onto the ball's left side means the light comes from the left. Off the ball = light from the side.
export function lightFromPoint(x, y) {
  const r = Math.hypot(x, y);
  if (r > 1) { x /= r; y /= r; }
  return [x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))];
}

// A light direction from a picture angle (0 = right, 90 = top), 45° up from the picture plane toward you.
export const lightFromAngle = a => { const t = a * Math.PI / 180, k = Math.SQRT1_2; return [Math.cos(t) * k, -Math.sin(t) * k, k]; };

export const PARTS = ['highlight', 'light', 'core shadow', 'reflected light', 'cast shadow'];   // label codes 1–5; 0 = no label

// Name the five parts of the light on every pixel, from its value and which way it faces the light.
//  - light family (lighter than the 2-value split): highlight if it's among the brightest and faces the light, else light
//  - dark, facing the light, and at least as dark as the form's own shadow: something blocks it → cast shadow
//    (lighter than that = just a dark-coloured thing in the light, so it stays "light")
//  - dark, turned well away, but lighter than most shadow: light bouncing back → reflected light
//  - the rest of the dark side: core shadow
export function lightParts(gray, nrm, L) {
  const N = gray.length, out = new Uint8Array(N), d = new Float32Array(N), vals = [];
  for (let i = 0; i < N; i++) {
    if (nrm[i * 3 + 2] <= 0) continue;
    d[i] = nrm[i * 3] * L[0] + nrm[i * 3 + 1] * L[1] + nrm[i * 3 + 2] * L[2];
    vals.push(gray[i]);
  }
  if (vals.length < 10) return out;
  const sorted = Float32Array.from(vals).sort(), [lo, hi] = valueLevels(sorted, 2), split = (lo + hi) / 2;
  const hiT = sorted[Math.floor(sorted.length * 0.98)];
  const away = [], form = [];
  for (let i = 0; i < N; i++) if (nrm[i * 3 + 2] > 0 && gray[i] < split) {
    if (d[i] < -0.25) away.push(gray[i]);
    if (d[i] < 0.1) form.push(gray[i]);                 // the form shadow: dark side turned away from the light
  }
  const mid = a => (a.length ? Float32Array.from(a).sort()[a.length >> 1] : split);
  const awayMid = mid(away), formMid = mid(form);
  for (let i = 0; i < N; i++) {
    if (nrm[i * 3 + 2] <= 0) continue;
    const g = gray[i];
    out[i] = g >= split ? (g >= hiT && d[i] > 0.5 ? 1 : 2)
      : d[i] > 0.35 ? (g <= formMid ? 5 : 2)
      : d[i] < -0.25 && g > awayMid ? 4
      : 3;
  }
  return out;
}

// Relight: keep each pixel's own colour, but swap the old shading for the new one.
// new = old × (fill + how much it faces the new light) / (fill + how much it faced the old light).
// shortcut: cast shadows stay where they were and shiny spots don't move; real cast shadows need ray tracing (after beta).
export function relight(c, nrm, from, to, w, h, fill = 0.35) {
  const N = c.r.length, k = new Float32Array(N), known = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
    if (nz <= 0) continue;                                   // edge band: no shape to relight
    const s0 = fill + Math.max(0, nx * from[0] + ny * from[1] + nz * from[2]);
    const s1 = fill + Math.max(0, nx * to[0] + ny * to[1] + nz * to[2]);
    k[i] = Math.min(3, Math.max(0.25, s1 / s0)); known[i] = 1;
  }
  // Edge bands borrow the change of their readable neighbours (a blur that ignores the unknown pixels),
  // so they don't show up as an unchanged outline.
  const r = Math.max(2, Math.round(w / 60)), kb = boxBlur(k.map((v, i) => v * known[i]), w, h, r), wb = boxBlur(known, w, h, r);
  const out = { r: new Float32Array(N), g: new Float32Array(N), b: new Float32Array(N) };
  for (let i = 0; i < N; i++) {
    const m = known[i] ? k[i] : wb[i] > 1e-3 ? kb[i] / wb[i] : 1;
    out.r[i] = c.r[i] * m; out.g[i] = c.g[i] * m; out.b[i] = c.b[i] * m;
  }
  return out;
}
