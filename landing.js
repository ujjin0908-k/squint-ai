// Landing page: the hero strip is drawn by Squint's own code on a sample ball, plus the feedback form.
import { valueLevels, snap, lumaOf } from './squint.js';
import { lightParts } from './light.js';

const $ = id => document.getElementById(id);
const W = 360, H = 270, R = 95, CX = 170, CY = 125, FLOOR = 205, L = [-0.55, -0.6, 0.58];
const COLOURS = [[255, 243, 176], [255, 138, 76], [91, 42, 134], [79, 139, 255], [20, 18, 26]];

// The sample: a ball lit from the upper left, bounce light from the table, a cast shadow down-right.
const rgb = new Float32Array(W * H * 3), nrm = new Float32Array(W * H * 3), gray = new Float32Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, dx = (x - CX) / R, dy = (y - CY) / R, r2 = dx * dx + dy * dy;
  let c, n;
  if (r2 < 1) {
    n = [dx, dy, Math.sqrt(1 - r2)];
    const lit = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]), bounce = lit ? 0 : Math.max(0, dy) * 0.5;
    c = [40 + 205 * lit + 70 * bounce, 32 + 150 * lit + 45 * bounce, 50 + 80 * lit + 20 * bounce];
  } else if (y > FLOOR) {
    n = [0, -0.8, 0.6];
    const ex = (x - CX - 70) / 120, ey = (y - FLOOR - 18) / 20;
    c = ex * ex + ey * ey < 1 ? [40, 36, 62] : [205, 160, 120];
  } else { n = [0, 0, 0]; c = [88, 96, 130]; }
  rgb.set(c, i * 3); nrm.set(n, i * 3); gray[i] = lumaOf(...c);
}

function panel(caption, pixel) {
  const fig = document.createElement('figure'), cv = document.createElement('canvas'), cap = document.createElement('figcaption');
  cv.width = W; cv.height = H;
  const img = new ImageData(W, H);
  for (let i = 0; i < W * H; i++) img.data.set([...pixel(i), 255], i * 4);
  cv.getContext('2d').putImageData(img, 0, 0);
  cap.textContent = caption; fig.append(cv, cap);
  $('strip').append(fig);
}
const lv2 = valueLevels(gray, 2), lv3 = valueLevels(gray, 3), parts = lightParts(gray, nrm, L);
panel('The reference', i => [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]);
panel('Squint: 2 values', i => { const v = snap(gray[i], lv2); return [v, v, v]; });
panel('3 values', i => { const v = snap(gray[i], lv3); return [v, v, v]; });
panel('The five parts of the light', i => {
  const k = parts[i], g = gray[i];
  return k ? COLOURS[k - 1].map(c => g * 0.4 + c * 0.6) : [g, g, g];
});

// Show the demo video only if it's there.
const video = $('video'), reveal = () => { $('demo').hidden = false; };
if (video.readyState >= 1) reveal(); else video.addEventListener('loadedmetadata', reveal);   // it may load before this script runs

// Feedback goes to the Squint server; on a local copy there is none.
$('fb').addEventListener('submit', async e => {
  e.preventDefault();
  const status = $('fb-status'), body = { text: $('fb-text').value, page: $('fb-page').value, rating: +$('fb-rating').value };
  status.textContent = 'Sending…';
  try {
    const res = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (res.status === 404 || res.status === 501) { status.textContent = 'Feedback only works on the online version of Squint.'; return; }
    const data = await res.json().catch(() => ({}));
    if (data.ok) { status.textContent = 'Thank you! Your feedback was sent.'; $('fb').reset(); }
    else status.textContent = data.error || 'Could not send. Try again.';
  } catch { status.textContent = 'Could not send. Check your internet connection.'; }
});
