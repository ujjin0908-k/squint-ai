import test from 'node:test';
import assert from 'node:assert/strict';
import { LM, headFrame, frameFromMatrix, trianglesFromEdges, planes, loomis, smooth, toScale } from './face.js';

// A stand-in "face": the six landmarks Squint uses, on a front-facing head, then turned by a known angle.
function face(turn = 0, tilt = 0) {
  const base = { forehead: [0, -100, 30], brow: [0, -40, 40], noseBase: [0, 20, 50], chin: [0, 80, 30], cheekL: [-70, 0, 0], cheekR: [70, 0, 0] };
  const a = turn * Math.PI / 180, b = tilt * Math.PI / 180, p = [];
  for (const [k, [x, y, z]] of Object.entries(base)) {
    const x1 = x * Math.cos(a) + z * Math.sin(a), z1 = -x * Math.sin(a) + z * Math.cos(a);     // turn around the up axis
    p[LM[k]] = [200 + x1 * Math.cos(b) - y * Math.sin(b), 200 + x1 * Math.sin(b) + y * Math.cos(b), z1];   // then tilt in the picture
  }
  return p;
}

test('head angles: front, turned to the picture right, tilted clockwise', () => {
  const f0 = headFrame(face());
  assert.ok(Math.abs(f0.turn) < 1e-6 && Math.abs(f0.tilt) < 1e-6 && Math.abs(f0.nod) < 15);
  assert.ok(Math.abs(headFrame(face(30)).turn - 30) < 1);
  assert.ok(Math.abs(headFrame(face(-25)).turn + 25) < 1);
  assert.ok(Math.abs(headFrame(face(0, 10)).tilt - 10) < 1);
});

test('triangles from edges: a square split by one diagonal', () => {
  const tris = trianglesFromEdges([[0, 1], [1, 2], [2, 3], [3, 0], [0, 2]]);
  assert.deepEqual(tris.map(t => t.join()).sort(), ['0,1,2', '0,2,3']);
});

test('planes: a flat front and a side turned 90° become two planes', () => {
  // A strip of 4 squares: two facing you, two folded back like the side of a box.
  const p = [[0, 0, 0], [0, 10, 0], [10, 0, 0], [10, 10, 0], [20, 0, 0], [20, 10, 0], [20, 0, -10], [20, 10, -10], [20, 0, -20], [20, 10, -20]];
  const edges = [];
  for (let k = 0; k < 8; k += 2) edges.push([k, k + 1], [k, k + 2], [k + 1, k + 3], [k + 1, k + 2]);
  edges.push([8, 9]);
  const { of, planes: ps } = planes(p, trianglesFromEdges(edges), 20);
  assert.equal(ps.length, 2);
  assert.equal(new Set(of).size, 2);
});

test('loomis: thirds are equal and the lines sit on brow, nose and chin', () => {
  const p = face(), l = loomis(p, headFrame(p));
  assert.equal(l.third, 60);
  const mid = s => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
  assert.deepEqual(mid(l.lines.brow), [200, 160]);
  assert.deepEqual(mid(l.lines.hairline), [200, 100]);
  assert.ok(l.ball.r > l.third);
});

test('smooth passes through its points', () => {
  const s = smooth([[0, 0], [10, 5], [20, 0]], 4);
  assert.deepEqual(s[0], [0, 0]);
  assert.deepEqual(s[4].map(Math.round), [10, 5]);
  assert.deepEqual(s.at(-1), [20, 0]);
});

test('quiz scale', () => {
  assert.equal(toScale(0, 0, 255), 1);
  assert.equal(toScale(255, 0, 255), 10);
  assert.equal(toScale(128, 0, 255), 6);
});

test('head angles from a pose matrix', () => {
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const f = frameFromMatrix(id, [1, 0, 0]);
  assert.ok(Math.abs(f.turn) < 1e-9 && Math.abs(f.nod) < 1e-9 && Math.abs(f.tilt) < 1e-9);
  const a = 30 * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const turned = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];   // rotated about the up axis (columns)
  assert.ok(Math.abs(frameFromMatrix(turned, [1, 0, 0]).turn - 30) < 1e-6);
  const up = [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1];      // chin raised: the face points up
  assert.ok(Math.abs(frameFromMatrix(up, [1, 0, 0]).nod - 30) < 1e-6);
});
