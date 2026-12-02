import test from 'node:test';
import assert from 'node:assert/strict';
import { boxBlur, valueLevels, snap, temperature, palette, warmth, superpixels, regions, hex } from './squint.js';

const fill = (n, f) => Float32Array.from({ length: n }, (_, i) => f(i));

test('blur keeps a flat picture flat and softens an edge', () => {
  const w = 20, h = 10;
  assert.ok(boxBlur(fill(w * h, () => 100), w, h, 3).every(v => Math.abs(v - 100) < 1e-3));
  const edge = boxBlur(fill(w * h, i => (i % w < 10 ? 0 : 255)), w, h, 2);
  const mid = edge[5 * w + 10];
  assert.ok(mid > 0 && mid < 255);
  assert.equal(edge[5 * w], 0);
});

test('value levels find the two tones of a two-tone picture', () => {
  const g = fill(1000, i => (i < 600 ? 40 : 200));
  const c = valueLevels(g, 2);
  assert.deepEqual(c.map(Math.round), [40, 200]);
  assert.equal(snap(70, c), c[0]);
  assert.equal(valueLevels(g, 3).length, 3);
});

test('warm and cool colours', () => {
  assert.equal(temperature([232, 120, 40]), 'warm');   // orange
  assert.equal(temperature([217, 106, 160]), 'warm');  // warm pink (bust reference)
  assert.equal(temperature([49, 80, 230]), 'cool');    // blue
  assert.equal(temperature([107, 75, 196]), 'cool');   // violet
  assert.equal(temperature([128, 130, 126]), 'neutral');
});

test('palette finds both colours, shares add up, index matches', () => {
  const n = 400, half = i => i < 300;
  const c = { r: fill(n, i => (half(i) ? 230 : 40)), g: fill(n, i => (half(i) ? 110 : 70)), b: fill(n, i => (half(i) ? 40 : 220)) };
  const { colours, index } = palette(c, 4);
  assert.equal(colours.length, 2);                        // only 2 distinct colours exist
  assert.equal(colours[0].temp, 'warm');
  assert.ok(Math.abs(colours[0].share - 0.75) < 1e-9);
  assert.equal(index[0], 0);
  assert.equal(index[n - 1], 1);
});

test('warmth is relative to the picture', () => {
  const n = 9, c = { r: fill(n, () => 200), g: fill(n, () => 120), b: fill(n, () => 60) };
  assert.ok(warmth(c).every(v => v === 0));               // all equally warm -> no lean anywhere
});

test('superpixels cover every pixel and split a two-colour picture on the edge', () => {
  const w = 60, h = 40, left = i => i % w < 30;
  const c = { r: fill(w * h, i => (left(i) ? 255 : 0)), g: fill(w * h, () => 0), b: fill(w * h, i => (left(i) ? 0 : 255)) };
  const { labels, means } = superpixels(c, w, h, 10);
  for (let i = 0; i < w * h; i++) assert.equal(means[labels[i]][0] > 127, left(i));
});

test('regions finds connected areas with a label point inside each', () => {
  const w = 4, h = 2, map = Uint8Array.from([0, 0, 1, 1, 0, 0, 1, 0]);
  const r = regions(map, w, h);
  assert.equal(r.length, 3);
  for (const x of r) assert.equal(map[x.y * w + x.x], x.value);
  assert.deepEqual(r.map(x => x.size).sort(), [1, 3, 4]);
});

test('hex', () => assert.equal(hex([255, 0, 16.4]), '#ff0010'));
