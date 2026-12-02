// Records the ~1-minute demo video (media/squint-demo.webm) by driving the built-in samples.
// Needs Playwright with Chromium, and the site running on BASE (default http://localhost:8787, `npx wrangler dev`).
// The depth model is loaded once before recording so the video doesn't show a download.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const BASE = process.env.BASE || 'http://localhost:8787';
const OUT = path.join(__dirname, '..', 'media');

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'squint-demo-'));
  const warm = await chromium.launchPersistentContext(profile, { viewport: { width: 1280, height: 720 } });
  const w = await warm.newPage(); await w.goto(BASE + '/light-lab.html'); await w.click('#sample');
  await w.waitForSelector('#out:not([hidden])', { timeout: 300000 }); await warm.close();

  const ctx = await chromium.launchPersistentContext(profile, { viewport: { width: 1280, height: 720 }, recordVideo: { dir: OUT, size: { width: 1280, height: 720 } } });
  const p = await ctx.newPage(), pause = ms => p.waitForTimeout(ms);
  const glide = async (sel, from, to, steps = 30) => {                     // slow drag, so viewers can follow
    const b = await p.$(sel).then(e => e.boundingBox());
    await p.mouse.move(b.x + b.width * from[0], b.y + b.height * from[1]); await p.mouse.down();
    await p.mouse.move(b.x + b.width * to[0], b.y + b.height * to[1], { steps }); await p.mouse.up();
  };
  await p.goto(BASE + '/'); await p.waitForSelector('#strip canvas'); await pause(4000);
  await p.mouse.wheel(0, 500); await pause(2500);

  await p.goto(BASE + '/basics.html'); await p.click('#sample'); await pause(1500);
  for (const k of ['2', '3', '5']) { await p.click(`#ks [data-k="${k}"]`); await pause(1600); }
  for (const v of ['planes', 'colour', 'warmcool']) { await p.click(`[data-v=${v}]`); await pause(2000); }

  await p.goto(BASE + '/light-lab.html'); await p.click('#sample');
  await p.waitForSelector('#out:not([hidden])', { timeout: 120000 }); await pause(2500);
  await glide('#twin', [0.25, 0.3], [0.75, 0.3]); await pause(1500);
  await p.click('[data-v=relight]'); await pause(1000);
  await glide('#twin', [0.2, 0.35], [0.8, 0.45], 50); await pause(1000);
  await glide('#twin', [0.8, 0.45], [0.35, 0.2], 50); await pause(1500);
  const v = await p.$('#view').then(e => e.boundingBox());
  await p.click('[data-v=labels]'); await p.mouse.click(v.x + v.width * 0.6, v.y + v.height * 0.6); await pause(3000);

  await p.goto(BASE + '/practice.html'); await p.click('#sample'); await p.waitForSelector('#corner-box:not([hidden])'); await pause(1500);
  const b = await p.$('#view').then(e => e.boundingBox());
  for (const [x, y] of [[130, 80], [610, 120], [650, 500], [80, 455]]) { await p.mouse.click(b.x + x / 720 * b.width, b.y + y / 560 * b.height); await pause(700); }
  await p.waitForSelector('#result:not([hidden])'); await pause(3500);
  await p.click('[data-m=ghost]'); await pause(2500);
  await p.click('[data-m=diff]'); await pause(2000);

  const file = await p.video().path(); await ctx.close();
  fs.renameSync(file, path.join(OUT, 'squint-demo.webm'));
  for (const f of fs.readdirSync(OUT)) if (f.startsWith('page@')) fs.rmSync(path.join(OUT, f));   // the browser's blank start tab
  fs.rmSync(profile, { recursive: true, force: true });
  console.log('Saved media/squint-demo.webm');
})();
