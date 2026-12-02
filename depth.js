// Shared by the light check (Phase 1) and Light Lab (Phase 2): photo → depth → surface directions → light guess.
import { toChannels, luma, boxBlur } from './squint.js';
import { normals, fitLight } from './light.js';

const TF = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const MODEL = 'onnx-community/depth-anything-v2-small';   // small model; downloaded once, then cached by the browser
let pipe = null;

async function getPipe(say) {
  if (pipe) return pipe;
  say('Loading the depth model (first time only, about 25–100 MB)…');
  const { pipeline } = await import(TF);
  const progress_callback = p => { if (p.status === 'progress' && p.total) say(`Downloading the depth model: ${Math.round(p.loaded / 1e6)} of ${Math.round(p.total / 1e6)} MB`); };
  // Some browsers offer WebGPU but have no usable graphics chip, so ask for one before choosing it.
  const gpu = await navigator.gpu?.requestAdapter().catch(() => null);
  pipe = await pipeline('depth-estimation', MODEL, { device: gpu ? 'webgpu' : 'wasm', progress_callback });
  return pipe;
}

// Everything Squint knows about a photo's light. `fit` is null if no light direction could be found.
export async function readScene(blob, say) {
  const depthPipe = await getPipe(say);
  say('Reading the 3D shape…');
  const url = URL.createObjectURL(blob);
  const out = await depthPipe(url);
  URL.revokeObjectURL(url);
  const t = out.predicted_depth, [h, w] = t.dims.slice(-2);
  // The model's depth has a fine ripple that swamps the real shape; blur it like squinting.
  const depth = boxBlur(Float32Array.from(t.data), w, h, Math.max(2, Math.round(w / 80)));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.drawImage(await createImageBitmap(blob), 0, 0, w, h);
  const photo = g.getImageData(0, 0, w, h), ch = toChannels(photo.data);
  const gray = boxBlur(luma(ch), w, h, Math.max(1, Math.round(w / 200)));   // a little squint calms skin and paper texture
  let lo = Infinity, hi = -Infinity;
  for (const d of depth) { if (d < lo) lo = d; if (d > hi) hi = d; }
  // shortcut: the model only knows relative depth, so we assume the scene's relief is about half the picture's width.
  // The left/right/up/down answer barely depends on this guess (see light.test.js); the light's height does.
  const scale = 0.5 * w / Math.max(1e-6, hi - lo), nrm = normals(depth, w, h, scale);
  // Blurring smears a jump between an object and its background into a fake slope. Find the jumps in the
  // unblurred depth and mark a band around them as "can't read" (normal = 0) instead of inventing a surface.
  const raw = normals(t.data, w, h, scale), r = Math.max(2, Math.round(w / 80)), jump = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) jump[i] = raw[i * 3 + 2] > 0 && raw[i * 3 + 2] < 0.3 ? 1 : 0;   // steeper than ~73°
  const near = boxBlur(jump, w, h, r);
  for (let i = 0; i < w * h; i++) if (near[i] > 0.02) nrm[i * 3] = nrm[i * 3 + 1] = nrm[i * 3 + 2] = 0;
  return { w, h, photo, ch, gray, nrm, fit: fitLight(gray, nrm, w, h) };
}

// A ball lit from the upper left, so the pages can be tried without a photo. Right answer: "upper left".
export function sampleBall() {
  const W = 640, H = 480, R = 140, cx = 300, cy = 220, data = new Uint8ClampedArray(W * H * 4), L = [-0.55, -0.6, 0.58];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (x - cx) / R, dy = (y - cy) / R, r2 = dx * dx + dy * dy, i = (y * W + x) * 4;
    const v = r2 < 1 ? 35 + 210 * Math.max(0, dx * L[0] + dy * L[1] + Math.sqrt(1 - r2) * L[2]) : y > 340 ? 150 : 90;
    data.set([v * 1.05, v * 0.85, v * 0.7, 255], i);
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').putImageData(new ImageData(data, W, H), 0, 0);
  return new Promise(res => c.toBlob(res));
}
