import test from 'node:test';
import assert from 'node:assert/strict';
import { homography, applyH, straighten, normalise, compareValues, trickyPair } from './compare.js';

const close = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('homography sends the 4 corners where they should go', () => {
  const from = [[0, 0], [100, 0], [100, 80], [0, 80]], to = [[12, 7], [95, 15], [88, 90], [5, 70]];
  const H = homography(from, to);
  from.forEach((p, k) => { const q = applyH(H, ...p); assert.ok(close(q[0], to[k][0]) && close(q[1], to[k][1])); });
});

test('straighten undoes a skewed photo of a two-tone page', () => {
  // A 40×30 page, left half black, right half white, photographed skewed inside a 100×100 photo of grey.
  const pw = 40, ph = 30, corners = [[20, 10], [85, 20], [80, 90], [10, 75]], sw = 100, sh = 100;
  const toPhoto = homography([[0, 0], [pw, 0], [pw, ph], [0, ph]], corners), back = homography(corners, [[0, 0], [pw, 0], [pw, ph], [0, ph]]);
  const src = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const [u, v] = applyH(back, x + 0.5, y + 0.5), inside = u >= 0 && u < pw && v >= 0 && v < ph;
    src.fill(inside ? (u < pw / 2 ? 0 : 255) : 128, (y * sw + x) * 4, (y * sw + x) * 4 + 3);
  }
  assert.ok(toPhoto);
  const out = straighten(src, sw, sh, corners, pw, ph);
  assert.ok(out[(15 * pw + 5) * 4] < 40);         // left side came back black
  assert.ok(out[(15 * pw + 35) * 4] > 215);       // right side came back white
});

test('normalise stretches a dull photo to full range', () => {
  const g = Float32Array.from({ length: 1000 }, (_, i) => 80 + (i % 100));
  const n = normalise(g);
  assert.ok(Math.min(...n) === 0 && Math.max(...n) === 255);
});

test('compare: identical studies match fully; a too-dark patch is found and circled', () => {
  const w = 60, h = 40, ref = Float32Array.from({ length: w * h }, (_, i) => (i % w < 30 ? 50 : 200));
  const same = compareValues(ref, ref, w, h, 2, 1);
  assert.equal(same.match, 1);
  assert.equal(same.spots.length, 0);
  const study = ref.slice();
  for (let y = 10; y < 30; y++) for (let x = 40; x < 55; x++) study[y * w + x] = 50;   // painted part of the light side too dark
  const r = compareValues(ref, study, w, h, 2, 1);
  assert.ok(r.match < 1 && r.match > 0.8);
  assert.equal(r.spots.length, 1);
  assert.equal(r.spots[0].lighter, false);
  assert.ok(r.spots[0].x >= 38 && r.spots[0].x <= 57 && r.spots[0].y >= 8 && r.spots[0].y <= 32);
});

test('compare ignores exposure: a paler photo of the same study still matches', () => {
  const w = 60, h = 40, ref = Float32Array.from({ length: w * h }, (_, i) => (i % w < 30 ? 50 : 200));
  const pale = ref.map(v => 120 + v * 0.4);              // grey paper, weak contrast
  assert.equal(compareValues(ref, pale, w, h, 2, 1).match, 1);
});

test('tricky pair: close values, different colours', () => {
  const w = 50, h = 50, N = w * h, c = { r: new Float32Array(N), g: new Float32Array(N), b: new Float32Array(N) }, gray = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const left = i % w < 25;                              // left: saturated orange; right: grey, a bit darker
    c.r[i] = left ? 220 : 110; c.g[i] = left ? 110 : 110; c.b[i] = left ? 30 : 110;
    gray[i] = left ? 0.299 * 220 + 0.587 * 110 + 0.114 * 30 : 110;   // 134 vs 110
  }
  let s = 3; const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const p = trickyPair(c, gray, w, h, rand);
  assert.ok(p);
  assert.notEqual(p[0][0] < 25, p[1][0] < 25);            // one on each side
});
