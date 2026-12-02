// Squint Phase 0: wires the page to the maths in squint.js.
import { toChannels, blurChannels, luma, lumaOf, valueLevels, snap, palette, nearestColour, warmth, superpixels, regions, hex } from './squint.js';

const MAX = 720;   // work on a smaller copy: fast enough on a phone, plenty for a value study
const $ = id => document.getElementById(id);
const cv = $('view'), ctx = cv.getContext('2d', { willReadFrequently: true });
const state = { view: 'values', k: 3, blur: 4, block: 20 };
let img = null;   // {w, h, data, ch}
let cache = {};   // results that depend on the blur / block size; cleared when those change

const EXPLAIN = {
  values: 'Light and dark only. 2 values: light side vs shadow side. 3: add the half-tone. Start every study here.',
  planes: 'The picture as flat blocks, each one value. Paint these first, then refine, like step 1 of the eye study.',
  colour: 'The blurred colour picture, with its main colours on the right, sorted warm and cool.',
  warmcool: 'Orange = leans warmer than the picture overall. Blue = leans cooler. Grey = neither.',
  blocks: 'Big flat patches in palette colours. Numbers match the swatches. Download it and paint over it.',
  saturation: 'Bright = strong colour, dark = nearly grey. Shadows are often greyer than beginners paint them.',
};

function get(key, make) { return cache[key] ??= make(); }
const blurred = () => get('blur', () => blurChannels(img.ch, img.w, img.h, state.blur * img.w / MAX));
const gray = () => get('gray', () => luma(blurred()));
const levels = k => get('lv' + k, () => valueLevels(gray(), k));
const pal = () => get('pal', () => palette(blurred(), 8));
const patches = () => get('sp', () => superpixels(blurred(), img.w, img.h, Math.round(state.block * img.w / MAX)));

function render(original = false) {
  if (!img) return;
  const { w, h } = img, out = ctx.createImageData(w, h), d = out.data;
  const put = (i, r, g, b) => { d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255; };
  const v = original ? 'original' : state.view, n = w * h;
  if (v === 'original') d.set(img.data);
  else if (v === 'values') {
    const g = gray(), lv = state.k && levels(state.k);
    for (let i = 0; i < n; i++) { const x = lv ? snap(g[i], lv) : g[i]; put(i, x, x, x); }
  } else if (v === 'planes') {
    const { labels, means } = patches(), lv = state.k && levels(state.k);
    const val = means.map(m => { const x = lumaOf(...m); return lv ? snap(x, lv) : x; });
    for (let i = 0; i < n; i++) { const x = val[labels[i]]; put(i, x, x, x); }
  } else if (v === 'colour') {
    const c = blurred();
    for (let i = 0; i < n; i++) put(i, c.r[i], c.g[i], c.b[i]);
  } else if (v === 'warmcool') {
    const wm = get('warm', () => warmth(blurred())), g = gray();
    for (let i = 0; i < n; i++) {
      const t = Math.min(1, Math.abs(wm[i]) / 60), tint = wm[i] > 0 ? [255, 122, 47] : [58, 107, 255], base = g[i] * 0.55 + 60;
      put(i, base + (tint[0] - base) * t, base + (tint[1] - base) * t, base + (tint[2] - base) * t);
    }
  } else if (v === 'saturation') {
    const c = blurred();
    for (let i = 0; i < n; i++) { const x = Math.max(c.r[i], c.g[i], c.b[i]) - Math.min(c.r[i], c.g[i], c.b[i]); put(i, x, x, x); }
  } else if (v === 'blocks') {
    const { colours } = pal(), { labels, means } = patches(), cols = colours.map(c => c.rgb);
    const ofPatch = means.map(m => nearestColour(cols, m)), map = new Uint8Array(n);
    for (let i = 0; i < n; i++) { map[i] = ofPatch[labels[i]]; put(i, ...cols[map[i]]); }
    ctx.putImageData(out, 0, 0);
    const size = Math.max(12, Math.round(w / 48));
    ctx.font = `800 ${size}px Archivo, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const r of get('regions', () => regions(map, w, h))) {
      if (r.size < n * 0.004) continue;   // skip tiny bits so the numbers stay readable
      const rgb = cols[r.value];
      ctx.fillStyle = lumaOf(...rgb) > 140 ? '#15131a' : '#fff';
      ctx.fillText(r.value + 1, r.x, r.y);
    }
    return;
  }
  ctx.putImageData(out, 0, 0);
}

function showPalette() {
  const box = $('pal-box');
  box.hidden = !img || !['colour', 'blocks', 'warmcool'].includes(state.view);
  if (box.hidden) return;
  const cols = pal().colours, groups = { warm: 'Warm', cool: 'Cool', neutral: 'Neutral (greys)' };
  $('pal').innerHTML = Object.entries(groups).map(([t, name]) => {
    const list = cols.map((c, n) => ({ ...c, n })).filter(c => c.temp === t);
    return list.length ? `<div class="group"><h3>${name}</h3><div class="sw">${list.map(c =>
      `<div><i style="background:${hex(c.rgb)};color:${lumaOf(...c.rgb) > 140 ? '#15131a' : '#fff'}">${c.n + 1}</i><span>${hex(c.rgb)}<em>${Math.round(c.share * 100)}% of picture</em></span></div>`).join('')}</div></div>` : '';
  }).join('');
}

function update() {
  $('blur-o').textContent = state.blur;
  $('block-o').textContent = state.block;
  $('k-box').hidden = !['values', 'planes'].includes(state.view);
  $('block-box').hidden = !['planes', 'blocks'].includes(state.view);
  $('explain').textContent = EXPLAIN[state.view];
  for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.v === state.view);
  for (const b of $('ks').children) b.setAttribute('aria-pressed', +b.dataset.k === state.k);
  render();
  showPalette();
}

let queued = false;
const soon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } };
const say = t => { $('status').textContent = t; };

function useBitmap(bmp) {
  const s = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  cv.width = w; cv.height = h;
  ctx.drawImage(bmp, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  img = { w, h, data, ch: toChannels(data) };
  cache = {};
  cv.hidden = false; $('empty').hidden = true;
  say('');
  update();
}

async function load(file) {
  if (!file || !file.type.startsWith('image/')) return say('That file is not an image.');
  try { useBitmap(await createImageBitmap(file)); }
  catch { say('Could not open that image. Try a JPG or PNG.'); }
}

// A ball lit by a warm lamp from the upper left, with cool bounce light from below, so the app can be tried without a reference.
function sample() {
  const W = 720, H = 540, R = 150, cx = 330, cy = 250, ground = 380, data = new Uint8ClampedArray(W * H * 4);
  const L = [-0.55, -0.6, 0.58], Hl = [-0.3, -0.33, 0.9];          // light direction and its highlight direction
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (x - cx) / R, dy = (y - cy) / R, r2 = dx * dx + dy * dy, i = (y * W + x) * 4;
    let c;
    if (r2 < 1) {
      const nz = Math.sqrt(1 - r2), lit = Math.max(0, dx * L[0] + dy * L[1] + nz * L[2]);
      const bounce = Math.max(0, dy) * 0.35, spec = Math.max(0, dx * Hl[0] + dy * Hl[1] + nz * Hl[2]) ** 40;
      c = [40 + 215 * lit + 30 * bounce + 200 * spec, 30 + 150 * lit + 40 * bounce + 200 * spec, 45 + 80 * lit + 90 * bounce + 200 * spec];
    } else if (y > ground) {
      const ex = (x - (cx + 120)) / 190, ey = (y - (ground + 25)) / 30;   // cast shadow falls down-right, away from the light
      c = ex * ex + ey * ey < 1 ? [45, 40, 70] : [200, 150, 115];
    } else c = [80, 90, 125 - y / 12];
    data.set([...c, 255], i);
  }
  const c = new OffscreenCanvas(W, H);
  c.getContext('2d').putImageData(new ImageData(data, W, H), 0, 0);
  useBitmap(c.transferToImageBitmap());
}

function download(canvas, name) {
  canvas.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); });
}

function swatchSheet() {
  const cols = pal().colours, W = 150, c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = cols.length * W + 20; c.height = 220;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  cols.forEach((col, n) => {
    const x = 10 + n * W;
    g.fillStyle = hex(col.rgb); g.fillRect(x, 10, W - 10, 130);
    g.fillStyle = '#15131a'; g.font = '800 18px Archivo, sans-serif'; g.fillText(`${n + 1}  ${hex(col.rgb)}`, x, 168);
    g.font = '14px Archivo, sans-serif'; g.fillText(`${col.temp}, ${Math.round(col.share * 100)}%`, x, 192);
  });
  download(c, 'squint-palette.png');
}

$('file').addEventListener('change', e => load(e.target.files[0]));
$('sample').addEventListener('click', sample);
$('views').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { state.view = b.dataset.v; soon(); } });
$('ks').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { state.k = +b.dataset.k; soon(); } });
$('blur').addEventListener('input', e => { state.blur = +e.target.value; cache = {}; soon(); });
$('block').addEventListener('input', e => { state.block = +e.target.value; for (const k of ['sp', 'regions']) delete cache[k]; soon(); });
const hold = $('hold');
for (const [ev, orig] of [['pointerdown', true], ['pointerup', false], ['pointerleave', false], ['keydown', true], ['keyup', false]])
  hold.addEventListener(ev, e => { if (e.type.startsWith('key') && e.key !== ' ' && e.key !== 'Enter') return; if (e.type === 'keydown') e.preventDefault(); render(orig); });
$('save').addEventListener('click', () => img && download(cv, `squint-${state.view}.png`));
$('copy').addEventListener('click', async () => {
  const text = pal().colours.map((c, n) => `${n + 1} ${hex(c.rgb)}`).join('\n');
  try { await navigator.clipboard.writeText(text); say('Hex codes copied.'); }
  catch { say('Copy was blocked. Select the codes on the swatches instead.'); }
});
$('sheet').addEventListener('click', () => img && swatchSheet());

const stage = $('stage');
stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
stage.addEventListener('dragleave', () => stage.classList.remove('over'));
stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('over'); load(e.dataTransfer.files[0]); });
window.addEventListener('paste', e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) load(f); });

update();
