// Squint Phase 3: the practice loop page.
import { toChannels, luma, blurChannels, valueLevels, snap } from './squint.js';
import { homography, applyH, straighten, compareValues, trickyPair } from './compare.js';
import { sampleBall } from './depth.js';
import { teacherPanel, jpeg } from './teacher.js';

const MAX = 480;                       // working size: enough for value families, fast on a phone
const STEPS = { 1: 2, 2: 3, 3: 5 };    // values compared at each step
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
const WARM = '#ff8a4c', COOL = '#4f8bff';
const $ = id => document.getElementById(id);
const cv = $('view'), ctx = cv.getContext('2d'), dcv = $('drill'), dctx = dcv.getContext('2d');
let ref = null, study = null, step = 1, mode = 'target', corners = [], straight = null, res = null, drill = null, drillScore = [0, 0];

const say = t => { $('status').textContent = t; };
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const squintR = () => Math.max(2, Math.round(ref.w / 60));
const pct = v => Math.round(v * 100);
const toValue = g => Math.round(g / 2.55);   // 0 = black, 100 = white
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};

async function imageData(blob, max) {
  const bmp = await createImageBitmap(blob), s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, w, h);
  return { w, h, data: g.getImageData(0, 0, w, h).data };
}

async function loadRef(blob, name) {
  try {
    const { w, h, data } = await imageData(blob, MAX);
    const ch = toChannels(data);
    ref = { name, w, h, data, gray: luma(ch), targets: {} };
    ref.soft = blurChannels(ch, w, h, squintR()); ref.softGray = luma(ref.soft);
    step = Math.min(3, unlocked()); study = null; res = null; mode = 'target';
    $('work').hidden = false; $('drill-sec').hidden = false; $('result').hidden = true; $('corner-box').hidden = true;
    cv.hidden = false; $('empty').hidden = true; say('');
    newDrill(); render();
  } catch { say('Could not open that image.'); }
}

// Step lock: step 2 opens after you've compared a step-1 study of this reference, and so on.
const lockKey = () => 'squint-steps:' + ref.name;
const unlocked = () => store.get(lockKey(), 1);
const unlock = n => { if (n > unlocked()) store.set(lockKey(), n); };

// What to aim for at this step: the squinted reference in 2 or 3 values, or the full colour reference.
function target() {
  if (ref.targets[step]) return ref.targets[step];
  const img = new ImageData(ref.w, ref.h);
  if (step === 3) img.data.set(ref.data);
  else {
    const lv = valueLevels(ref.softGray, STEPS[step]);
    ref.softGray.forEach((g, i) => { const v = snap(g, lv); img.data.set([v, v, v, 255], i * 4); });
  }
  return (ref.targets[step] = img);
}

async function loadStudy(blob) {
  try {
    study = await imageData(blob, 900);   // bigger, so corner taps land precisely
    corners = []; res = null; mode = 'corners';
    $('corner-box').hidden = false; $('result').hidden = true;
    render();
  } catch { say('Could not open that photo.'); }
}

function finish() {
  straight = straighten(study.data, study.w, study.h, corners, ref.w, ref.h);
  if (!straight) { say('Those corners don\'t make a 4-sided shape. Redo them in order.'); corners = []; render(); return; }
  res = compareValues(ref.gray, luma(toChannels(straight)), ref.w, ref.h, STEPS[step], squintR());
  unlock(Math.min(3, step + 1));
  mode = 'diff'; $('corner-box').hidden = true; $('result').hidden = false; say('');
  showResult(); render();
}

function showResult() {
  const k = STEPS[step];
  $('score').textContent = `Values match ${pct(res.match)}%`;
  $('score-hint').textContent = `Share of the picture where your study is in the same value family as the reference (squinted, ${k} values). Orange = you went lighter, blue = darker.`;
  $('spots').innerHTML = res.spots.length ? res.spots.map((s, n) => {
    const fam = res.ref[s.y * ref.w + s.x], where = fam === 0 ? 'a shadow area' : fam === k - 1 ? 'a light area' : 'a half-tone area';
    const tip = s.lighter && fam === 0 ? ' Keep all shadows in one dark family.' : !s.lighter && fam === k - 1 ? ' Keep the lights clean and light.' : '';
    return `<li><i style="background:${s.lighter ? WARM : COOL}">${n + 1}</i>Too ${s.lighter ? 'light' : 'dark'} in ${where}, about ${Math.max(1, pct(s.size))}% of the picture.${tip}</li>`;
  }).join('') : '<li>No big areas drift. Try the next step.</li>';
}

function render() {
  if (!ref) return;
  for (const b of $('steps').children) { const s = +b.dataset.s; b.disabled = s > unlocked(); b.title = b.disabled ? `Try step ${s - 1} first` : ''; b.setAttribute('aria-pressed', s === step); }
  $('step-hint').textContent = step === 3 ? 'Full study: all the values, then colour.' : `Paint the reference in only ${STEPS[step]} values. Squint at it first.`;
  $('study-label').firstChild.textContent = `Upload my step-${step} study`;
  for (const b of $('modes').children) b.setAttribute('aria-pressed', b.dataset.m === mode);
  $('ghost-box').hidden = mode !== 'ghost';
  $('ghost-o').textContent = $('ghost').value + '%';
  if (mode === 'corners') {
    cv.width = study.w; cv.height = study.h;
    ctx.putImageData(new ImageData(study.data, study.w, study.h), 0, 0);
    const s = Math.max(4, study.w / 120);
    ctx.lineWidth = s / 2; ctx.strokeStyle = WARM; ctx.beginPath();
    corners.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (corners.length === 4) ctx.closePath();
    ctx.stroke();
    ctx.font = `800 ${s * 3}px Archivo, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    corners.forEach(([x, y], k) => { ctx.beginPath(); ctx.arc(x, y, s * 2.4, 0, 7); ctx.fillStyle = WARM; ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(k + 1, x, y + 1); });
    $('prompt').textContent = corners.length < 4 ? `Tap the ${CORNERS[corners.length]} corner of the area you drew in (${corners.length + 1} of 4).` : 'Done.';
    return;
  }
  cv.width = ref.w; cv.height = ref.h;
  if (mode === 'target' || !res) { ctx.putImageData(target(), 0, 0); return; }
  if (mode === 'ghost') {
    ctx.putImageData(new ImageData(straight, ref.w, ref.h), 0, 0);
    const t = document.createElement('canvas'); t.width = ref.w; t.height = ref.h; t.getContext('2d').putImageData(target(), 0, 0);
    ctx.globalAlpha = $('ghost').value / 100; ctx.drawImage(t, 0, 0); ctx.globalAlpha = 1;
    return;
  }
  // Difference: your study in grey, orange where you went lighter, blue where darker, big drifts circled.
  const img = new ImageData(ref.w, ref.h), warm = [255, 138, 76], cool = [79, 139, 255];
  for (let i = 0; i < ref.w * ref.h; i++) {
    const g = 0.299 * straight[i * 4] + 0.587 * straight[i * 4 + 1] + 0.114 * straight[i * 4 + 2], d = res.diff[i];
    const a = d ? Math.min(0.75, 0.4 + 0.2 * Math.abs(d)) : 0, tint = d > 0 ? warm : cool;
    img.data.set([g + (tint[0] - g) * a, g + (tint[1] - g) * a, g + (tint[2] - g) * a, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  const s = Math.max(2, ref.w / 200);
  ctx.font = `800 ${s * 7}px Archivo, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  res.spots.forEach((p, n) => {
    ctx.lineWidth = s * 2; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.stroke();
    ctx.lineWidth = s; ctx.strokeStyle = '#15131a'; ctx.stroke();
    const lx = p.x + p.r * 0.72, ly = p.y - p.r * 0.72;
    ctx.beginPath(); ctx.arc(lx, ly, s * 6, 0, 7); ctx.fillStyle = p.lighter ? WARM : COOL; ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(n + 1, lx, ly + 1);
  });
}

const canvasPoint = (c, e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * c.width, (e.clientY - r.top) / r.height * c.height]; };
cv.addEventListener('click', e => {
  if (mode !== 'corners' || corners.length >= 4) return;
  corners.push(canvasPoint(cv, e)); render();
  if (corners.length === 4) finish();
});
$('straight').addEventListener('click', () => { corners = [[0, 0], [study.w, 0], [study.w, study.h], [0, study.h]]; finish(); });
$('redo').addEventListener('click', () => { corners = []; render(); });
$('steps').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  step = +b.dataset.s; mode = 'target'; res = null; study = null;
  $('result').hidden = true; $('corner-box').hidden = true; render();
});
$('modes').addEventListener('click', e => { const b = e.target.closest('button'); if (b && res) { mode = b.dataset.m; render(); } });
$('ghost').addEventListener('input', render);
$('ref-file').addEventListener('change', e => e.target.files[0] && loadRef(e.target.files[0], e.target.files[0].name));
$('study-file').addEventListener('change', e => { if (e.target.files[0]) loadStudy(e.target.files[0]); e.target.value = ''; });

// ---- Progress gallery (kept in this browser) ----
const GKEY = 'squint-gallery';
function keep() {
  if (!res) return;
  const W = 360, H = Math.round(W / 2 * ref.h / ref.w), c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), t = document.createElement('canvas'); t.width = ref.w; t.height = ref.h;
  t.getContext('2d').putImageData(target(), 0, 0); g.drawImage(t, 0, 0, W / 2, H);
  t.getContext('2d').putImageData(new ImageData(straight, ref.w, ref.h), 0, 0); g.drawImage(t, W / 2, 0, W / 2, H);
  const list = store.get(GKEY, []);
  list.push({ id: Date.now(), date: new Date().toISOString(), ref: ref.name, step, match: pct(res.match), img: c.toDataURL('image/jpeg', 0.7) });
  say(store.set(GKEY, list) ? 'Saved to the gallery below.' : 'The gallery is full in this browser. Delete some old ones.');
  gallery();
}
const weekStart = iso => { const d = new Date(iso); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
function gallery() {
  const list = store.get(GKEY, []).sort((a, b) => b.id - a.id), weeks = new Map();
  for (const e of list) { const k = weekStart(e.date).toDateString(); if (!weeks.has(k)) weeks.set(k, []); weeks.get(k).push(e); }
  const avg = a => Math.round(a.reduce((s, e) => s + e.match, 0) / a.length), ws = [...weeks.values()];
  $('trend').textContent = !list.length ? 'Save a compared study to start your before-and-after gallery.'
    : ws.length > 1 ? `Average match this week ${avg(ws[0])}%, the week before ${avg(ws[1])}%.` : `Average match this week ${avg(ws[0])}%.`;
  $('gallery').innerHTML = [...weeks].map(([k, es]) => `<p class="week">Week of ${new Date(k).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</p>` +
    es.map(e => `<div class="card"><img src="${esc(e.img)}" alt="Reference and study, step ${e.step}"><p>${esc(e.ref)} · step ${e.step} · <b>${e.match}%</b></p><button data-del="${e.id}" aria-label="Delete this study">×</button></div>`).join('')).join('');
}
$('keep').addEventListener('click', keep);
$('gallery').addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (b) { store.set(GKEY, store.get(GKEY, []).filter(x => x.id !== +b.dataset.del)); gallery(); } });

// ---- Eye drills (on the current reference) ----
let kind = 'lighter';
function drawDrill(gray) {
  dcv.width = ref.w; dcv.height = ref.h;
  const img = new ImageData(ref.w, ref.h);
  if (gray) ref.softGray.forEach((g, i) => img.data.set([g, g, g, 255], i * 4)); else img.data.set(ref.data);
  dctx.putImageData(img, 0, 0);
  const s = Math.max(2, ref.w / 200);
  dctx.font = `800 ${s * 8}px Archivo, sans-serif`; dctx.textAlign = 'center'; dctx.textBaseline = 'middle';
  for (const [x, y, label] of drill.marks || []) {
    dctx.lineWidth = s * 1.5; dctx.strokeStyle = '#fff'; dctx.beginPath(); dctx.arc(x, y, s * 9, 0, 7); dctx.stroke();
    dctx.strokeStyle = '#15131a'; dctx.lineWidth = s * 0.7; dctx.stroke();
    dctx.fillStyle = '#15131a'; dctx.beginPath(); dctx.arc(x + s * 12, y - s * 12, s * 6, 0, 7); dctx.fill();
    dctx.fillStyle = '#fff'; dctx.fillText(label, x + s * 12, y - s * 12 + 1);
  }
}
function newDrill() {
  $('drill-a').textContent = '';
  for (const b of $('drill-kind').children) b.setAttribute('aria-pressed', b.dataset.d === kind);
  $('ab').hidden = kind !== 'lighter';
  if (kind === 'lighter') {
    const p = trickyPair(ref.soft, ref.softGray, ref.w, ref.h, Math.random);
    drill = p ? { pair: p, marks: [[...p[0], 'A'], [...p[1], 'B']] } : { marks: [] };
    $('drill-q').textContent = p ? 'Which spot is lighter in value? Ignore the colour.' : 'This picture has no tricky pairs. Try another reference.';
  } else {
    drill = { marks: [] };
    $('drill-q').textContent = 'Squint, then click the darkest dark in the picture.';
  }
  drawDrill(false);
}
function answered(right, text) {
  drillScore[0] += right ? 1 : 0; drillScore[1]++;
  $('drill-a').textContent = (right ? 'Right! ' : 'Not quite. ') + text;
  $('drill-score').textContent = `${drillScore[0]} of ${drillScore[1]} right this session.`;
  drawDrill(true);   // show the answer in grey, where colour can't fool you
}
const pickAB = a => {
  if (!drill.pair || drill.done) return;
  drill.done = true;
  const [ga, gb] = drill.pair.map(([x, y]) => ref.softGray[y * ref.w + x]), lighter = ga > gb ? 'A' : 'B';
  answered(a === lighter, `${lighter} is lighter: ${toValue(Math.max(ga, gb))} vs ${toValue(Math.min(ga, gb))} (0 = black, 100 = white).`);
};
$('pick-a').addEventListener('click', () => pickAB('A'));
$('pick-b').addEventListener('click', () => pickAB('B'));
dcv.addEventListener('click', e => {
  if (kind !== 'darkest' || drill.done) return;
  drill.done = true;
  const [x, y] = canvasPoint(dcv, e).map(Math.floor), g = ref.softGray[y * ref.w + x];
  const sorted = Float32Array.from(ref.softGray).sort(), limit = sorted[Math.floor(sorted.length * 0.05)];
  let best = 0; ref.softGray.forEach((v, i) => { if (v < ref.softGray[best]) best = i; });
  drill.marks = [[x, y, '?'], [best % ref.w, Math.floor(best / ref.w), '✓']];
  answered(g <= limit, `Your spot is ${toValue(g)}; the darkest dark (✓) is ${toValue(ref.softGray[best])} (0 = black).`);
});
$('next').addEventListener('click', () => ref && newDrill());
$('drill-kind').addEventListener('click', e => { const b = e.target.closest('button'); if (b && ref) { kind = b.dataset.d; newDrill(); } });

// ---- Sample: the lit ball, and a photo of a 2-value study of it on paper, taken at an angle, with one mistake ----
$('sample').addEventListener('click', async () => {
  await loadRef(await sampleBall(), 'sample ball');
  const pw = ref.w, ph = ref.h, lv = valueLevels(ref.softGray, 2), page = new Uint8ClampedArray(pw * ph * 4);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const i = y * pw + x;
    let v = snap(ref.softGray[i], lv) === lv[0] ? 70 : 215;
    if (x > pw * 0.5 && x < pw * 0.62 && y > ph * 0.45 && y < ph * 0.62) v = 215;   // the mistake: part of the shadow left too light
    page.set([v + 10, v + 4, v - 6, 255], i * 4);                                     // warm paper, pencil grey
  }
  const W = 720, H = 560, quad = [[130, 80], [610, 120], [650, 500], [80, 455]], back = homography(quad, [[0, 0], [pw, 0], [pw, ph], [0, ph]]);
  const photo = new ImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [u, v] = applyH(back, x + 0.5, y + 0.5), o = (y * W + x) * 4;
    if (u >= 0 && u < pw && v >= 0 && v < ph) photo.data.set(page.subarray((Math.floor(v) * pw + Math.floor(u)) * 4, (Math.floor(v) * pw + Math.floor(u)) * 4 + 4), o);
    else photo.data.set([95 + y / 20, 72 + y / 25, 55, 255], o);                     // wooden desk
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(photo, 0, 0);
  c.toBlob(b => { loadStudy(b); say('Sample study loaded. Tap the 4 corners of the paper, starting top-left.'); });
});

gallery();

// AI teacher: the reference and the straightened study, plus the comparison Squint made.
teacherPanel($('teacher'), () => {
  if (!ref || !res) return null;
  const k = STEPS[step];
  return {
    what: 'the reference, your study',
    images: [jpeg(new ImageData(ref.data, ref.w, ref.h)), jpeg(new ImageData(straight, ref.w, ref.h))],
    context: {
      page: 'Practice', step, valuesCompared: k,
      valuesMatchPercent: Math.round(res.match * 100),
      biggestDrifts: res.spots.map(s => {
        const fam = res.ref[s.y * ref.w + s.x];
        return { study: s.lighter ? 'too light' : 'too dark', where: `${fam === 0 ? 'shadow' : fam === k - 1 ? 'light' : 'half-tone'} area at ${Math.round(100 * s.x / ref.w)}% across, ${Math.round(100 * s.y / ref.h)}% down`, sizePercent: Math.max(1, Math.round(s.size * 100)) };
      }),
    },
  };
});
