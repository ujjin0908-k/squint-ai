// Squint Phase 2: Light Lab. Sphere twin, light labels, browser relight, colour explainer.
import { blurChannels, lumaOf, hex } from './squint.js';
import { DIRECTIONS, PARTS, lightParts, relight, lightFromPoint, lightFromAngle } from './light.js';
import { readScene, sampleBall } from './depth.js';
import { teacherPanel, jpeg } from './teacher.js';

const $ = id => document.getElementById(id);
const cv = $('view'), ctx = cv.getContext('2d');
const tw = $('twin'), tctx = tw.getContext('2d');
const COLOURS = ['#fff3b0', '#ff8a4c', '#5b2a86', '#4f8bff', '#14121a'];   // highlight, light, core shadow, reflected light, cast shadow
const TIPS = [
  'The highlight is the colour of the light itself, not the object. Keep it small and paint it last.',
  'The lit side: the object\'s own colour, tinted by the key light.',
  'The core shadow is the darkest band of the form shadow, right where the surface turns away. Keep its edge soft.',
  'Reflected light bounces back from nearby surfaces. Keep it darker than anything on the lit side, or the form breaks.',
  'A cast shadow is usually darker than the form shadow, and sharpest where the object touches the surface.',
];
const HINT = {
  labels: 'Coloured patches name the five parts of the light, for the light set on the ball. Squint starts from its own guess; drag on the ball to correct it.',
  relight: 'Drag on the ball to move the light and watch the shading change. Cast shadows and shiny spots stay where they were (a known limit).',
  photo: 'Your reference as it is.',
};
let scene = null, view = 'labels', photoL = [0, 0, 1], newL = [0, 0, 1], parts = null, soft = null, litMean = null, name = '';

const say = t => { $('status').textContent = t; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

async function open(blob, label) {
  try {
    const s = await readScene(blob, say);
    scene = s; name = label;
    photoL = s.fit ? s.fit.dir : [0, 0, 1];
    if (!s.fit) say('Squint could not guess the light here. Drag on the ball to set it yourself.'); else say('');
    newL = photoL;
    soft = blurChannels(s.ch, s.w, s.h, 3);
    cv.width = s.w; cv.height = s.h;
    cv.hidden = false; $('empty').hidden = true; $('out').hidden = false;
    $('explain').textContent = 'Click any spot on the picture to have its colour explained.';
    updateParts(); draw();
  } catch (e) { console.error(e); say('Something went wrong reading this image: ' + e.message); }
}

function updateParts() {
  parts = lightParts(scene.gray, scene.nrm, photoL);
  const sum = [0, 0, 0, 0];
  for (let i = 0; i < parts.length; i++) if (parts[i] === 2) { sum[0] += soft.r[i]; sum[1] += soft.g[i]; sum[2] += soft.b[i]; sum[3]++; }
  litMean = sum[3] ? sum.slice(0, 3).map(v => v / sum[3]) : null;
}

function draw() {
  if (!scene) return;
  const { w, h, photo } = scene, n = w * h;
  if (view === 'photo') ctx.putImageData(photo, 0, 0);
  else if (view === 'labels') {
    const out = ctx.createImageData(w, h), d = out.data, cols = COLOURS.map(rgbOf), p = photo.data;
    for (let i = 0; i < n; i++) {
      const g = lumaOf(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]), k = parts[i], a = k ? 0.6 : 0;
      for (let c = 0; c < 3; c++) d[i * 4 + c] = k ? g * (1 - a) + cols[k - 1][c] * a : g;
      d[i * 4 + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
  } else {
    const r = relight(scene.ch, scene.nrm, photoL, newL, w, h), out = ctx.createImageData(w, h), d = out.data;
    for (let i = 0; i < n; i++) { d[i * 4] = r.r[i]; d[i * 4 + 1] = r.g[i]; d[i * 4 + 2] = r.b[i]; d[i * 4 + 3] = 255; }
    ctx.putImageData(out, 0, 0);
  }
  drawTwin(view === 'relight' ? newL : photoL);
  for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.v === view);
  $('hint').textContent = HINT[view];
  $('twin-cap').textContent = view === 'relight' ? 'Drag to move the light' : 'Drag to correct where the light is in the photo';
  $('reset').textContent = view === 'relight' ? 'Back to the photo\'s light' : 'Use Squint\'s guess';
}

// The sphere twin: a ball on a table lit by the same light, labelled by the same rules as the picture.
function drawTwin(L) {
  const W = tw.width, H = tw.height, R = 150, cx = W / 2, cy = 190, table = [0, -0.8, 0.6];
  const nrm = new Float32Array(W * H * 3), gray = new Float32Array(W * H), sx = -L[0] / Math.max(0.15, L[2] + 0.3);
  const shadowOn = dot(table, L) > 0.1, hl = Math.hypot(L[0], L[1], L[2] + 1) || 1;
  const half = [L[0] / hl, L[1] / hl, (L[2] + 1) / hl];   // halfway between light and eye: where the shiny spot sits
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, dx = (x - cx) / R, dy = (y - cy) / R, r2 = dx * dx + dy * dy;
    let n, v;
    if (r2 < 1) {
      n = [dx, dy, Math.sqrt(1 - r2)];
      const lit = Math.max(0, dot(n, L)), spec = Math.max(0, dot(n, half)) ** 50;
      v = 30 + 190 * lit + 40 * Math.max(0, dy) * (lit === 0) + 60 * spec;   // bounce light lifts the shadow side from below
    } else if (y > cy + R * 0.75) {
      n = table;
      const ex = (x - cx - sx * R) / (R * 1.1), ey = (y - cy - R * 0.95) / (R * 0.22);
      v = shadowOn && ex * ex + ey * ey < 1 ? 35 : 60 + 140 * Math.max(0, dot(n, L));
    } else { n = [0, 0, 0]; v = 95; }                                       // back wall: no label
    nrm.set(n, i * 3); gray[i] = v;
  }
  const p = lightParts(gray, nrm, L), img = tctx.createImageData(W, H), cols = COLOURS.map(rgbOf), sums = PARTS.map(() => [0, 0, 0]);
  for (let i = 0; i < W * H; i++) {
    const k = p[i], g = gray[i], a = view === 'labels' && k ? 0.5 : 0;
    for (let c = 0; c < 3; c++) img.data[i * 4 + c] = k ? g * (1 - a) + cols[k - 1][c] * a : g;
    img.data[i * 4 + 3] = 255;
    if (k) { const s = sums[k - 1]; s[0] += i % W; s[1] += Math.floor(i / W); s[2]++; }
  }
  tctx.putImageData(img, 0, 0);
  tctx.font = '800 26px Archivo, sans-serif'; tctx.textAlign = 'center'; tctx.textBaseline = 'middle';
  sums.forEach(([x, y, c], k) => {          // number each part at its middle
    if (c < 200) return;
    tctx.beginPath(); tctx.arc(x / c, y / c, 18, 0, 7); tctx.fillStyle = '#15131a'; tctx.fill();
    tctx.lineWidth = 3; tctx.strokeStyle = '#fff'; tctx.stroke(); tctx.fillStyle = '#fff'; tctx.fillText(k + 1, x / c, y / c + 1);
  });
  const sunR = R * 1.12, sx2 = cx + L[0] * sunR, sy2 = cy + L[1] * sunR;   // the sun, where the light comes from
  tctx.beginPath(); tctx.arc(sx2, sy2, 20, 0, 7); tctx.fillStyle = '#ff8a4c'; tctx.fill(); tctx.strokeStyle = '#fff'; tctx.lineWidth = 4; tctx.stroke();
}

function setLight(L) {
  if (view === 'relight') newL = L;
  else { photoL = L; newL = L; updateParts(); }
  draw();
}

// Drag on the twin
let dragging = false, queued = null;
const fromPointer = e => {
  const r = tw.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * tw.width, y = (e.clientY - r.top) / r.height * tw.height;
  return lightFromPoint((x - tw.width / 2) / 150, (y - 190) / 150);
};
const later = L => { if (!queued) requestAnimationFrame(() => { setLight(queued); queued = null; }); queued = L; };
tw.addEventListener('pointerdown', e => { if (!scene) return; dragging = true; tw.setPointerCapture(e.pointerId); later(fromPointer(e)); });
tw.addEventListener('pointermove', e => { if (dragging) later(fromPointer(e)); });
tw.addEventListener('pointerup', () => { dragging = false; });

$('pad').innerHTML = DIRECTIONS.map(d => (d ? `<button data-a="${d[1]}">${d[0]}</button>` : '<span>front</span>')).join('');
$('pad').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setLight(lightFromAngle(+b.dataset.a)); });
$('reset').addEventListener('click', () => {
  if (!scene) return;
  if (view === 'relight') newL = photoL; else { photoL = scene.fit ? scene.fit.dir : [0, 0, 1]; newL = photoL; updateParts(); }
  draw();
});
$('views').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { view = b.dataset.v; draw(); } });
$('legend').innerHTML = PARTS.map((p, k) => `<li><i style="background:${COLOURS[k]};color:${k < 2 ? '#15131a' : '#fff'}">${k + 1}</i>${p}</li>`).join('');

// Colour explainer: what is this spot, and why does it look this colour?
cv.addEventListener('click', e => {
  if (!scene) return;
  const r = cv.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * scene.w), y = Math.floor((e.clientY - r.top) / r.height * scene.h);
  const i = y * scene.w + x, k = parts[i], c = [soft.r[i], soft.g[i], soft.b[i]], box = $('explain');
  box.innerHTML = '';
  const title = document.createElement('b');
  title.textContent = k ? PARTS[k - 1][0].toUpperCase() + PARTS[k - 1].slice(1) : 'No label here';
  const chips = document.createElement('div'); chips.className = 'chips';
  const chip = (rgb, text) => { const d = document.createElement('div'), sw = document.createElement('i'); sw.style.background = hex(rgb); d.append(sw, text); return d; };
  chips.append(chip(c, `this spot ${hex(c)}`));
  const p = document.createElement('p'); p.style.margin = '0';
  if (!k) p.textContent = 'Squint can\'t read the shape here (usually an edge between objects).';
  else {
    let compare = '';
    if (litMean && k !== 2) {
      chips.append(chip(litMean, `lit side ${hex(litMean)}`));
      const dv = lumaOf(...litMean) - lumaOf(...c), dw = (c[0] - c[2]) - (litMean[0] - litMean[2]);
      compare = `Compared with the lit side it is ${dv > 15 ? 'darker' : dv < -15 ? 'lighter' : 'about as light'} and ${dw > 12 ? 'warmer' : dw < -12 ? 'cooler' : 'about the same temperature'}. `
        + (dw < -12 && k > 2 ? 'Shadows often turn cool when the fill light is bluish (sky, window). ' : '')
        + (dw > 12 && k === 4 ? 'Warm reflected light usually comes from a warm surface nearby (a table, skin, a wall). ' : '');
    }
    p.textContent = compare + TIPS[k - 1];
  }
  box.append(title, chips, p);
});

// "Do the labels look right?" — the Phase 2 check: 16 of 20. Kept in this browser only.
const KEY = 'squint-labels-test';
let votes = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } })();
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(votes)); } catch { /* private mode */ } };
function tally() {
  const ok = votes.filter(v => v.ok).length;
  $('tally').textContent = votes.length
    ? `${ok} of ${votes.length} look right${votes.length >= 20 ? (ok >= 16 ? ': Phase 2 check passed.' : ': below 16 of 20.') : ' so far. Need 16 of 20.'} ` + votes.map(v => `${v.ok ? '✓' : '✗'} ${v.name}`).join(' · ')
    : 'Score each test photo once. Need 16 of 20.';
}
const vote = ok => { if (!scene) return; votes = votes.filter(v => v.name !== name); votes.push({ name, ok }); keep(); tally(); };
$('yes').addEventListener('click', () => vote(true));
$('no').addEventListener('click', () => vote(false));
$('undo').addEventListener('click', () => { votes.pop(); keep(); tally(); });

const file = f => { if (f && f.type.startsWith('image/')) open(f, f.name); else say('That file is not an image.'); };
$('file').addEventListener('change', e => file(e.target.files[0]));
const stage = $('stage');
stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
stage.addEventListener('dragleave', () => stage.classList.remove('over'));
stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('over'); file(e.dataTransfer.files[0]); });
window.addEventListener('paste', e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) file(f); });
$('sample').addEventListener('click', async () => open(await sampleBall(), 'sample ball'));
tally();

// AI teacher: the photo plus what Squint measured (light direction, share of each light part).
teacherPanel($('teacher'), () => {
  if (!scene) return null;
  const angle = (Math.atan2(-photoL[1], photoL[0]) * 180 / Math.PI + 360) % 360, count = [0, 0, 0, 0, 0, 0];
  for (const k of parts) count[k]++;
  const labelled = parts.length - count[0] || 1;
  return {
    images: [jpeg(scene.photo)],
    context: {
      page: 'Light Lab',
      lightComesFrom: { degrees: Math.round(angle), note: '0 = right, 90 = top, 180 = left, in the picture', setBy: scene.fit && photoL === scene.fit.dir ? 'Squint\'s guess' : 'the learner' },
      shareOfEachLightPart: Object.fromEntries(PARTS.map((p, k) => [p, Math.round(100 * count[k + 1] / labelled) + '%'])),
    },
  };
});
