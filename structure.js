// Squint Phase 4: structure layers page. MediaPipe face points → Loomis, Asaro planes, rhythm lines, head angle, quiz.
import { lumaOf } from './squint.js';
import { DIRECTIONS, lightFromAngle } from './light.js';
import { headFrame, frameFromMatrix, trianglesFromEdges, planes, loomis, smooth, toScale } from './face.js';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3';
const MODEL = 'models/face_landmarker.task';   // Google's face landmarker (Apache-2.0), kept beside the page
const MAX = 900;
const $ = id => document.getElementById(id);
const cv = $('view'), ctx = cv.getContext('2d');
const COOL = '#3b6cff', WARM = '#ff7a2f';
// Rhythm lines as landmark paths (MediaPipe face-mesh numbers). "Left/right" here = as seen in the picture.
const RHYTHM = [
  [70, 63, 105, 66, 107], [336, 296, 334, 293, 300],                                    // brow ridges
  [33, 246, 161, 160, 159, 158, 157, 173, 133], [362, 398, 384, 385, 386, 387, 388, 466, 263],   // upper lids
  [107, 133, 129, 61], [336, 362, 358, 291],                                            // brow → beside the nose → mouth corner
  [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291],                                    // mouth
  [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454],   // jaw to chin
];
const HINTS = {
  loomis: 'Loomis: the head as a ball with flat sides. Brow, nose and chin lines split the face into equal thirds; the centre line shows the turn.',
  asaro: 'Asaro planes: the face simplified into flat planes, each one value. This is how you decide what to shade.',
  reilly: 'Rhythm lines (Reilly-style): long curves that flow across the features. Approximate.',
};
let marker = null, tris = null, face = null, on = new Set(['loomis']), L = lightFromAngle(135), quiz = null, quizScore = [0, 0], name = '';

const say = t => { $('status').textContent = t; };

async function getMarker() {
  if (marker) return marker;
  say('Loading the face model (first time only, about 4 MB)…');
  const { FaceLandmarker, FilesetResolver } = await import(MP);
  const files = await FilesetResolver.forVisionTasks(MP + '/wasm');
  marker = await FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL }, runningMode: 'IMAGE', numFaces: 1, outputFacialTransformationMatrixes: true });
  tris = trianglesFromEdges(FaceLandmarker.FACE_LANDMARKS_TESSELATION.map(e => [e.start, e.end]));
  tris.forEach((t, j) => { for (const [x, y] of [[t[0], t[1]], [t[1], t[2]], [t[0], t[2]]]) { const k = Math.min(x, y) + ',' + Math.max(x, y); edgeMap.set(k, [...(edgeMap.get(k) || []), j]); } });
  return marker;
}

async function open(blob, label) {
  try {
    const m = await getMarker();
    const bmp = await createImageBitmap(blob), s = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s), c = document.createElement('canvas');
    c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    say('Finding the face…');
    const r = m.detect(c);
    if (!r.faceLandmarks.length) { say('No face found. Try a clearer, front-lit photo or a statue; drawn and anime faces often fail.'); return; }
    const p = r.faceLandmarks[0].map(q => [q.x * w, q.y * h, -q.z * w]);
    const rough = headFrame(p), pose = r.facialTransformationMatrixes?.[0]?.data;
    face = { w, h, photo: c, pixels: c.getContext('2d').getImageData(0, 0, w, h).data, p, frame: pose ? frameFromMatrix(pose, rough.R) : rough };
    name = label; quiz = null;
    cv.width = w; cv.height = h; cv.hidden = false; $('empty').hidden = true; $('out').hidden = false;
    $('scale').hidden = true; $('quiz-a').textContent = '';
    $('quiz-q').textContent = 'Press "New plane". Then judge how light the outlined plane is in the photo.';
    remakePlanes(); angles(); say(''); draw();
  } catch (e) { console.error(e); say('Something went wrong: ' + e.message); }
}

// Planes, plus each plane's average value in the photo (for the quiz).
function remakePlanes() {
  const { of, planes: ps } = planes(face.p, tris, +$('size').value);
  const sum = ps.map(() => [0, 0]), { w, h, pixels, p } = face;
  tris.forEach((t, i) => {                                   // visit the pixels inside each triangle
    const [a, b, c] = t.map(k => p[k]), x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (!d) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const o = (y * w + x) * 4, s = sum[of[i]]; s[0] += lumaOf(pixels[o], pixels[o + 1], pixels[o + 2]); s[1]++;
    }
  });
  ps.forEach((pl, k) => { pl.value = sum[k][1] ? sum[k][0] / sum[k][1] : null; });
  face.of = of; face.planes = ps;
}

function angles() {
  const { turn, nod, tilt } = face.frame, r = Math.round;
  const box = (v, word0, wordP, wordN, label) => `<div><b>${r(Math.abs(v))}°</b><span>${label}: ${Math.abs(v) < 3 ? word0 : v > 0 ? wordP : wordN}</span></div>`;
  $('angles').innerHTML = box(turn, 'facing you', 'toward the right', 'toward the left', 'Turn')
    + box(nod, 'level', 'looking up', 'looking down', 'Nod') + box(tilt, 'upright', 'leaning clockwise', 'leaning anticlockwise', 'Tilt');
}

const path = (pts, close) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (close) ctx.closePath(); };

function draw() {
  if (!face) return;
  const { w, h, p, frame } = face, lw = Math.max(1.5, Math.hypot(...p[234].slice(0, 2).map((v, i) => v - p[454][i])) / 160);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = $('fade').value / 100; ctx.drawImage(face.photo, 0, 0); ctx.globalAlpha = 1;
  if (on.has('asaro')) {
    for (let i = 0; i < tris.length; i++) {                  // each plane one flat value, lit from the chosen side
      const n = face.planes[face.of[i]].normal, v = Math.round(45 + 200 * Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]));
      ctx.fillStyle = ctx.strokeStyle = `rgb(${v},${v},${v})`; ctx.lineWidth = 1;
      path(tris[i].map(k => p[k]), true); ctx.fill(); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(20,18,26,.55)'; ctx.lineWidth = lw * 0.6;   // borders between planes
    tris.forEach((t, i) => { for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[0], t[2]]]) if (border(a, b, i)) { path([p[a], p[b]]); ctx.stroke(); } });
  }
  if (on.has('loomis')) {
    const l = loomis(p, frame);
    ctx.strokeStyle = COOL; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.arc(l.ball.x, l.ball.y, l.ball.r, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(l.side.x, l.side.y, l.side.rx, l.side.ry, l.side.rot, 0, 7); ctx.stroke();
    ctx.lineWidth = lw * 1.4;
    path(smooth([10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 164, 0, 11, 12, 13, 14, 15, 16, 17, 18, 200, 199, 175, 152].map(k => p[k]), 3)); ctx.stroke();   // centre line
    ctx.font = `600 ${lw * 8}px Archivo, sans-serif`; ctx.fillStyle = COOL; ctx.textBaseline = 'bottom';
    for (const [k, seg] of Object.entries(l.lines)) { ctx.lineWidth = lw; path(seg); ctx.stroke(); ctx.fillText(k === 'hairline' ? 'hairline' : k, seg[1][0] + lw * 2, seg[1][1]); }
  }
  if (on.has('reilly')) {
    ctx.strokeStyle = WARM; ctx.lineWidth = lw * 1.6; ctx.lineCap = 'round';
    for (const r of RHYTHM) { path(smooth(r.map(k => p[k]))); ctx.stroke(); }
  }
  if (quiz) {                                                // outline the quiz plane
    ctx.strokeStyle = '#ff2d6f'; ctx.lineWidth = lw * 2.2;
    quiz.edges.forEach(([a, b]) => { path([p[a], p[b]]); ctx.stroke(); });
  }
  for (const b of $('layers').children) b.setAttribute('aria-pressed', on.has(b.dataset.l));
  $('layer-hint').textContent = [...on].map(k => HINTS[k]).join(' ') || 'Turn on a layer.';
  $('asaro-box').hidden = !on.has('asaro');
  $('fade-o').textContent = $('fade').value + '%'; $('size-o').textContent = $('size').value + '°';
}

// An edge is a border if the triangles on its two sides belong to different planes (or it's the mesh's edge).
const edgeMap = new Map();   // mesh edge → the triangles on its sides, filled when the model loads
function border(a, b, i) {
  const list = edgeMap.get(Math.min(a, b) + ',' + Math.max(a, b));
  return list.length < 2 ? true : list[0] === i && face.of[list[0]] !== face.of[list[1]];
}

// ---- Plane value quiz: how light is this plane in the photo, 1 (darkest) to 10 (lightest)? ----
function newQuiz() {
  if (!face) return;
  const total = face.planes.reduce((s, pl) => s + pl.area, 0), big = face.planes.map((pl, k) => [pl, k]).filter(([pl]) => pl.area > total * 0.02 && pl.value != null);
  if (!big.length) return;
  const [pl, k] = big[Math.floor(Math.random() * big.length)], vals = face.planes.filter(q => q.value != null && q.area > total * 0.01).map(q => q.value);
  const edges = [];
  for (const i of pl.tris) { const t = tris[i]; for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[0], t[2]]]) { const list = edgeMap.get(Math.min(a, b) + ',' + Math.max(a, b)); if (list.length < 2 || face.of[list[0]] !== face.of[list[1]]) edges.push([a, b]); } }
  quiz = { k, answer: toScale(pl.value, Math.min(...vals), Math.max(...vals)), edges, done: false };
  $('quiz-q').textContent = 'How light is the outlined plane in the photo? 1 = darkest plane on this face, 10 = lightest.';
  $('scale').hidden = false; $('quiz-a').textContent = '';
  draw();
}
$('scale').innerHTML = Array.from({ length: 10 }, (_, i) => `<button data-v="${i + 1}" aria-label="${i + 1}">${i + 1}</button>`).join('');
$('scale').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !quiz || quiz.done) return;
  quiz.done = true;
  const guess = +b.dataset.v, right = Math.abs(guess - quiz.answer) <= 1;
  quizScore[0] += right ? 1 : 0; quizScore[1]++;
  $('quiz-a').textContent = `${right ? 'Right!' : 'Not quite.'} It measures ${quiz.answer}. You said ${guess}. (Within 1 counts.)`;
  $('quiz-score').textContent = `${quizScore[0]} of ${quizScore[1]} right this session.`;
});
$('quiz-new').addEventListener('click', () => { draw(); newQuiz(); });

// ---- "Do the layers line up?" — the Phase 4 check: line up on 8 test faces. Kept in this browser only. ----
const KEY = 'squint-structure-test';
let votes = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } })();
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(votes)); } catch { /* private mode */ } };
function tally() {
  const ok = votes.filter(v => v.ok).length;
  $('tally').textContent = votes.length ? `${ok} of ${votes.length} line up${ok >= 8 ? ': Phase 4 check passed.' : '. Need 8 faces.'} ` + votes.map(v => `${v.ok ? '✓' : '✗'} ${v.name}`).join(' · ') : 'Score each test face once. Need 8 that line up.';
}
const vote = ok => { if (!face) return; votes = votes.filter(v => v.name !== name); votes.push({ name, ok }); keep(); tally(); };
$('yes').addEventListener('click', () => vote(true));
$('no').addEventListener('click', () => vote(false));
$('undo').addEventListener('click', () => { votes.pop(); keep(); tally(); });

$('layers').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; on.has(b.dataset.l) ? on.delete(b.dataset.l) : on.add(b.dataset.l); draw(); });
$('fade').addEventListener('input', draw);
$('size').addEventListener('input', () => { if (face) { remakePlanes(); quiz = null; $('scale').hidden = true; draw(); } });
$('pad').innerHTML = DIRECTIONS.map(d => (d ? `<button data-a="${d[1]}">${d[0]}</button>` : '<span>front</span>')).join('');
$('pad').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { L = lightFromAngle(+b.dataset.a); draw(); } });
const file = f => { if (f && f.type.startsWith('image/')) open(f, f.name); else say('That file is not an image.'); };
$('file').addEventListener('change', e => file(e.target.files[0]));
const stage = $('stage');
stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
stage.addEventListener('dragleave', () => stage.classList.remove('over'));
stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('over'); file(e.dataTransfer.files[0]); });
window.addEventListener('paste', e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) file(f); });
tally();
