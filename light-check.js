// Squint Phase 1: the light test page. Depth model → surface directions → light direction, plus a scorecard.
import { readScene, sampleBall } from './depth.js';
import { DIRECTIONS, angleGap, CORRECT_WITHIN, verdict } from './light.js';

const KEY = 'squint-light-test';
const $ = id => document.getElementById(id);
const cv = $('view'), ctx = cv.getContext('2d');
let current = null, show = 'photo';

const say = t => { $('status').textContent = t; };
const nameOf = a => DIRECTIONS.filter(Boolean).reduce((best, d) => (angleGap(d[1], a) < angleGap(best[1], a) ? d : best))[0];
const EXPLAIN = {
  photo: 'The orange dot shows where Squint thinks the light comes from.',
  normals: 'Which way each surface faces: red = right, green = down, blue = toward you. Flat purple-blue = facing you.',
  shade: 'How the picture would look if Squint\'s guess were right. Compare it with the photo.',
};

async function analyse(blob, name) {
  try {
    const { w, h, photo, nrm, fit } = await readScene(blob, say);
    if (!fit) { say('Could not find the light in this picture. Try one with a clear light and shadow side.'); return; }
    cv.width = w; cv.height = h;
    current = { name, w, h, photo, nrm, fit };
    $('out').hidden = false; cv.hidden = false; $('empty').hidden = true;
    $('result').innerHTML = '';
    const b = document.createElement('b'); b.textContent = `Light from the ${nameOf(fit.angle)} (${Math.round(fit.angle)}°)`;
    // Fit = how much of the shading the simple light rule explains (0–1). The scorecard keeps it, so the
    // 20 test photos can show what a trustworthy fit looks like before we turn it into a confidence label.
    $('result').append(b, `${name} · fit ${fit.fit.toFixed(2)} · ${fit.side > 0.5 ? 'side light' : 'mostly front light, so the direction is less certain'}`);
    say('');
    draw();
  } catch (e) {
    console.error(e);
    say('Something went wrong reading this photo: ' + e.message);
  }
}

function draw() {
  if (!current) return;
  const { w, h, photo, nrm, fit } = current;
  if (show === 'photo') ctx.putImageData(photo, 0, 0);
  else {
    const img = ctx.createImageData(w, h), d = img.data, [lx, ly, lz] = fit.dir;
    for (let i = 0; i < w * h; i++) {
      const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
      if (show === 'normals') { d[i * 4] = (nx + 1) * 127.5; d[i * 4 + 1] = (ny + 1) * 127.5; d[i * 4 + 2] = (nz + 1) * 127.5; }
      else { const v = nz ? 30 + 215 * Math.max(0, nx * lx + ny * ly + nz * lz) : 0; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; }
      d[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  // Arrow from the middle toward the light, and the "sun" at the edge.
  const a = fit.angle * Math.PI / 180, cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.42, s = Math.max(3, w / 160);
  const sx = cx + Math.cos(a) * r, sy = cy - Math.sin(a) * r;
  ctx.lineWidth = s; ctx.strokeStyle = '#fff'; ctx.setLineDash([s * 3, s * 2]);
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(sx, sy); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(sx, sy, s * 5, 0, 7); ctx.fillStyle = '#ff8a4c'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.stroke();
  for (const b of $('shows').children) b.setAttribute('aria-pressed', b.dataset.s === show);
  $('explain').textContent = EXPLAIN[show];
}

// Scorecard: kept in this browser only. Copy it into the vault to keep it.
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } }
function save(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode: list lives until reload */ } }
let results = load();

function score(truthName, truthAngle) {
  if (!current) return;
  const gap = angleGap(current.fit.angle, truthAngle);
  results = results.filter(r => r.name !== current.name);   // re-scoring a photo replaces its row
  results.push({ name: current.name, truth: truthName, guess: Math.round(current.fit.angle), gap: Math.round(gap), fit: +current.fit.fit.toFixed(2), correct: gap <= CORRECT_WITHIN });
  save(results); table();
}

function table() {
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  $('rows').innerHTML = results.map((r, i) => `<tr><td>${esc(r.name)}</td><td>${esc(r.truth)}</td><td>${r.guess}° (${nameOf(r.guess)})</td><td>${r.gap}°</td><td>${r.fit}</td><td class="${r.correct ? 'ok' : 'no'}">${r.correct ? 'right' : 'wrong'}</td><td><button data-del="${i}" aria-label="Delete ${esc(r.name)}">×</button></td></tr>`).join('')
    || '<tr><td colspan="7">No photos scored yet.</td></tr>';
  $('tally').textContent = verdict(results).text;
}

$('pad').innerHTML = DIRECTIONS.map(d => (d ? `<button data-a="${d[1]}">${d[0]}</button>` : '<span>subject</span>')).join('');
$('pad').addEventListener('click', e => { const b = e.target.closest('button'); if (b) score(b.textContent, +b.dataset.a); });
$('rows').addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (b) { results.splice(+b.dataset.del, 1); save(results); table(); } });
$('shows').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { show = b.dataset.s; draw(); } });
$('copy').addEventListener('click', async () => {
  const md = ['| Photo | Lamp | Guess | Off by | Fit | Result |', '|---|---|---|---|---|---|',
    ...results.map(r => `| ${r.name} | ${r.truth} | ${r.guess}° | ${r.gap}° | ${r.fit} | ${r.correct ? 'right' : 'wrong'} |`), '', verdict(results).text].join('\n');
  try { await navigator.clipboard.writeText(md); say('Scorecard copied. Paste it into the Squint AI note.'); }
  catch { say('Copy was blocked by the browser.'); }
});
let armed = false;
$('clear').addEventListener('click', e => {
  if (!armed) { armed = true; e.target.textContent = 'Click again to clear all'; setTimeout(() => { armed = false; e.target.textContent = 'Clear scorecard'; }, 3000); return; }
  results = []; save(results); table(); armed = false; e.target.textContent = 'Clear scorecard';
});

const file = f => { if (f && f.type.startsWith('image/')) analyse(f, f.name); else say('That file is not an image.'); };
$('file').addEventListener('change', e => file(e.target.files[0]));
const stage = $('stage');
stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
stage.addEventListener('dragleave', () => stage.classList.remove('over'));
stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('over'); file(e.dataTransfer.files[0]); });
window.addEventListener('paste', e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) file(f); });

$('sample').addEventListener('click', async () => analyse(await sampleBall(), 'sample ball (upper left)'));

table();
