// Squint Phase 4: structure maths for faces. Points are [x, y, z] in picture pixels:
// x right, y DOWN, z toward you (MediaPipe's z points away, so the page flips it).

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const deg = r => r * 180 / Math.PI;

// MediaPipe face-mesh landmarks used here (the same on every face).
export const LM = { forehead: 10, brow: 9, noseBase: 2, chin: 152, cheekL: 234, cheekR: 454 };

// Which way the head faces. R = the face's left-to-right axis as seen in the picture, U = up, F = out of the face.
// turn > 0: faces the picture's right. nod > 0: looks up. tilt > 0: head leans clockwise.
export function headFrame(p) {
  const R = unit(sub(p[LM.cheekR], p[LM.cheekL])), U0 = unit(sub(p[LM.forehead], p[LM.chin]));
  const F = unit(cross(U0, R)), U = cross(R, F);
  return { R, U, F, turn: deg(Math.atan2(F[0], F[2])), nod: deg(Math.atan2(-F[1], F[2])), tilt: deg(Math.atan2(R[1], R[0])) };
}

// The same, from MediaPipe's head-pose matrix (4×4, column by column, y up), which is fitted to a standard
// 3D face and so isn't fooled by the forehead curving back. `hint` = a rough left-to-right axis from the
// landmarks, only used to choose the matrix's left/right sign.
export function frameFromMatrix(m, hint) {
  let R = unit([m[0], -m[1], m[2]]);
  if (R[0] * hint[0] + R[1] * hint[1] + R[2] * hint[2] < 0) R = R.map(v => -v);
  const F = unit([m[8], -m[9], m[10]]), U = cross(R, F);
  return { R, U, F, turn: deg(Math.atan2(F[0], F[2])), nod: deg(Math.atan2(-F[1], F[2])), tilt: deg(Math.atan2(R[1], R[0])) };
}

// Triangles of the face mesh from its list of edges: three points that are all joined to each other.
export function trianglesFromEdges(edges) {
  const nb = new Map(), add = (a, b) => { if (!nb.has(a)) nb.set(a, new Set()); nb.get(a).add(b); };
  for (const [a, b] of edges) { add(a, b); add(b, a); }
  const tris = [];
  for (const [a, set] of nb) for (const b of set) if (b > a) for (const c of set) if (c > b && nb.get(b).has(c)) tris.push([a, b, c]);
  return tris;
}

const triNormal = (p, [a, b, c]) => { let n = cross(sub(p[b], p[a]), sub(p[c], p[a])); if (n[2] < 0) n = n.map(v => -v); return unit(n); };
const triArea = (p, [a, b, c]) => Math.hypot(...cross(sub(p[b], p[a]), sub(p[c], p[a]))) / 2;

// Asaro-style planes: grow regions of neighbouring triangles that face the same way (within `maxAngle` degrees).
// Big flat areas become one plane; places where the form turns get split. Returns a plane number per triangle.
export function planes(p, tris, maxAngle = 20) {
  const cosMax = Math.cos(maxAngle * Math.PI / 180), edgeTris = new Map();
  tris.forEach((t, i) => { for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[0], t[2]]]) { const k = a < b ? a + ',' + b : b + ',' + a; if (!edgeTris.has(k)) edgeTris.set(k, []); edgeTris.get(k).push(i); } });
  const n = tris.map(t => triNormal(p, t)), area = tris.map(t => triArea(p, t)), of = new Int32Array(tris.length).fill(-1), out = [];
  // Start from the biggest triangles so each plane is seeded by a solid area, not a sliver.
  for (const s of tris.map((_, i) => i).sort((a, b) => area[b] - area[a])) {
    if (of[s] >= 0) continue;
    const id = out.length, sum = n[s].map(v => v * area[s]), list = [s], queue = [s];
    let total = area[s]; of[s] = id;
    while (queue.length) {
      const t = tris[queue.pop()], mean = unit(sum);
      for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[0], t[2]]]) for (const j of edgeTris.get(a < b ? a + ',' + b : b + ',' + a)) {
        if (of[j] >= 0) continue;
        // A triangle's normal can come out flipped (it depends on corner order); a flipped plane is still the same plane.
        const d = n[j][0] * mean[0] + n[j][1] * mean[1] + n[j][2] * mean[2], sgn = d < 0 ? -1 : 1;
        if (d * sgn < cosMax) continue;
        of[j] = id; list.push(j); queue.push(j); total += area[j];
        for (let c = 0; c < 3; c++) sum[c] += sgn * n[j][c] * area[j];
      }
    }
    const normal = unit(sum);
    out.push({ tris: list, normal: normal[2] < 0 ? normal.map(v => -v) : normal, area: total });   // face it toward the viewer
  }
  return { of, planes: out };
}

// Loomis guide lines. Thirds: hairline → brow, brow → nose base, nose base → chin are about equal.
// The cranium is a ball centred near the brow line, set back behind the face; one flat side plane shows.
export function loomis(p, f) {
  const pick = k => p[LM[k]], brow = pick('brow'), nose = pick('noseBase'), chin = pick('chin');
  const third = Math.hypot(brow[0] - nose[0], brow[1] - nose[1]);
  const hair = [brow[0] + (brow[0] - nose[0]), brow[1] + (brow[1] - nose[1])];
  const width = Math.hypot(...sub(pick('cheekR'), pick('cheekL')).slice(0, 2));
  const across = q => [[q[0] - f.R[0] * width * 0.55, q[1] - f.R[1] * width * 0.55], [q[0] + f.R[0] * width * 0.55, q[1] + f.R[1] * width * 0.55]];
  const r = third * 1.35, ball = { x: brow[0] - f.F[0] * r * 0.5, y: brow[1] - f.F[1] * r * 0.5, r };
  const away = f.turn >= 0 ? -1 : 1;   // the side plane we can see is on the side the face turns away from
  const s = Math.sin(Math.abs(f.turn) * Math.PI / 180);
  const side = { x: ball.x + f.R[0] * away * r * (0.95 - 0.35 * s), y: ball.y + f.R[1] * away * r * (0.95 - 0.35 * s), rx: r * (0.12 + 0.45 * s), ry: r * 0.62, rot: Math.atan2(f.R[1], f.R[0]) };
  return { third, lines: { hairline: across(hair), brow: across(brow), nose: across(nose), chin: across(chin) }, ball, side };
}

// A smooth curve through points (Catmull-Rom), for rhythm lines. Returns many short steps.
export function smooth(pts, steps = 8) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(c => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  out.push(pts[pts.length - 1].slice(0, 2));
  return out;
}

// Plane value quiz: 1 = darkest, 10 = lightest, measured against the face's own darkest and lightest planes.
export const toScale = (v, lo, hi) => Math.max(1, Math.min(10, 1 + Math.round(9 * (v - lo) / Math.max(1, hi - lo))));
