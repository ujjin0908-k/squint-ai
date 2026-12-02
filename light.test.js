import test from 'node:test';
import assert from 'node:assert/strict';
import { normals, fitLight, angleGap, verdict, lightParts, relight, lightFromPoint, lightFromAngle } from './light.js';

// A ball on a flat background, lit from a known direction, with a little fill light.
function scene(L, { w = 120, h = 100, R = 40, noise = 0 } = {}) {
  const len = Math.hypot(...L), l = L.map(c => c / len), height = new Float32Array(w * h), gray = new Float32Array(w * h);
  let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - w / 2, dy = y - h / 2, r2 = dx * dx + dy * dy, i = y * w + x;
    let n = [0, 0, 1];
    if (r2 < R * R) { const z = Math.sqrt(R * R - r2); height[i] = z; n = [dx / R, dy / R, z / R]; }
    gray[i] = 25 + 200 * Math.max(0, n[0] * l[0] + n[1] * l[1] + n[2] * l[2]) + noise * rand();
  }
  return { w, h, height, gray };
}

const guess = (s, scale = 1, warp = d => d) => fitLight(s.gray, normals(s.height.map(warp), s.w, s.h, scale), s.w, s.h);

test('finds light from the upper left', () => {
  const r = guess(scene([-1, -1, 1]));                     // y is down, so -y = up
  assert.ok(angleGap(r.angle, 135) < 5, r.angle);
  assert.ok(r.fit > 0.9);
});

test('finds light from the right and from below', () => {
  assert.ok(angleGap(guess(scene([1, 0, 0.5])).angle, 0) < 5);
  assert.ok(angleGap(guess(scene([0, 1, 0.8])).angle, 270) < 5);
});

test('still right when the depth is squashed and shifted (depth models only know relative depth)', () => {
  const r = guess(scene([-1, -0.3, 0.7]), 1, d => d * 0.3 + 5);
  assert.ok(angleGap(r.angle, 163) < 10, r.angle);
});

test('still right with noisy brightness (skin texture, paper grain)', () => {
  assert.ok(angleGap(guess(scene([1, -1, 1], { noise: 40 })).angle, 45) < 10);
});

test('angle gap wraps round the circle', () => {
  assert.equal(angleGap(350, 10), 20);
  assert.equal(angleGap(90, 270), 180);
});

test('verdict needs 16 of 20', () => {
  const runs = k => Array.from({ length: 20 }, (_, i) => ({ correct: i < k }));
  assert.equal(verdict(runs(16)).go, true);
  assert.equal(verdict(runs(15)).go, false);
  assert.equal(verdict(runs(5).slice(0, 5)).go, undefined);
});

// ---- Phase 2 ----

// Ball lit from the left, light bouncing up from below, and a dark cast shadow on the table to the right.
function studio() {
  const w = 120, h = 100, R = 40, L = [-0.8, 0, 0.6], nrm = new Float32Array(w * h * 3), gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x - 60) / R, dy = (y - 50) / R, r2 = dx * dx + dy * dy, i = y * w + x;
    let n = [0, 0, 1], v;
    if (r2 < 1) {
      n = [dx, dy, Math.sqrt(1 - r2)];
      const lit = n[0] * L[0] + n[2] * L[2];
      v = lit > 0 ? 120 + 130 * lit : 25 + 50 * Math.max(0, dy);   // shadow side lifted near the bottom by bounce light
    } else v = x > 105 ? 20 : 150;                                    // the table, with a cast shadow strip at the right
    nrm.set(n, i * 3); gray[i] = v;
  }
  return { w, h, L, nrm, gray, at: (x, y) => y * w + x };
}

test('labels the five parts of the light', () => {
  const s = studio(), parts = lightParts(s.gray, s.nrm, s.L);
  assert.equal(parts[s.at(40, 50)], 2);                       // left side of the ball faces the light
  assert.ok(parts.includes(1));                               // somewhere there's a highlight
  assert.equal(parts[s.at(80, 50)], 3);                       // just past the turn on the right: core shadow
  assert.equal(parts[s.at(85, 78)], 4);                       // lower right, lifted by bounce: reflected light
  assert.equal(parts[s.at(112, 50)], 5);                      // dark table that faces the light: cast shadow
});

test('a dark-coloured surface in the light is not a cast shadow', () => {
  const s = studio();
  for (let y = 0; y < 10; y++) for (let x = 0; x < 20; x++) s.gray[s.at(x, y)] = 70;   // dark wall patch, lighter than the ball's shadow side
  assert.equal(lightParts(s.gray, s.nrm, s.L)[s.at(5, 5)], 2);
});

test('relight: same light changes nothing, moving the light swaps the bright side', () => {
  const s = studio(), c = { r: s.gray, g: s.gray, b: s.gray };
  const same = relight(c, s.nrm, s.L, s.L, s.w, s.h);
  assert.ok(same.r.every((v, i) => Math.abs(v - s.gray[i]) < 1e-3));
  const moved = relight(c, s.nrm, s.L, [0.8, 0, 0.6], s.w, s.h);
  assert.ok(moved.r[s.at(30, 50)] < s.gray[s.at(30, 50)]);    // left edge gets darker
  assert.ok(moved.r[s.at(90, 50)] > s.gray[s.at(90, 50)]);    // right edge gets lighter
});

test('light from a point on the ball, and from an angle', () => {
  assert.deepEqual(lightFromPoint(0, 0), [0, 0, 1]);           // centre = straight from the front
  const side = lightFromPoint(-3, 0);                         // off the ball = from the side
  assert.ok(Math.abs(side[0] + 1) < 1e-9 && side[2] === 0);
  const top = lightFromAngle(90);
  assert.ok(top[1] < 0 && Math.abs(top[0]) < 1e-9);           // y is down, so "top" is negative y
});

test('relight fills edge bands from their neighbours', () => {
  const s = studio(), c = { r: s.gray, g: s.gray, b: s.gray };
  for (let x = 0; x < s.w; x++) s.nrm.fill(0, s.at(x, 20) * 3, s.at(x, 20) * 3 + 3);   // an unreadable row across the picture
  const out = relight(c, s.nrm, s.L, [0.8, 0, 0.6], s.w, s.h);
  assert.ok(out.r[s.at(30, 20)] !== s.gray[s.at(30, 20)]);  // changed like its neighbours, not left as it was
});
