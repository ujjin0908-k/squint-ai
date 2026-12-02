# Squint AI

*Learn to see light.* Upload a reference; Squint breaks down its values and colour so you can paint a study from it.

This is **Phase 0**: plain image maths in the browser. No AI, no server, nothing uploaded.

## Run it

It's a static site, but browsers only load its JavaScript modules from a web address, not by double-clicking the file:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. The landing page links to every tool (`basics.html`, `light-lab.html`, `practice.html`, `structure.html`; `light-check.html` is the Phase 1 tester page). The AI teacher and feedback need the Squint server; for those, run it with Cloudflare's local server instead (below).

## Test it

```bash
npm install
node --test
```

## What's in it

| View | What it shows | How |
|---|---|---|
| Squint slider | Blurs the picture so small details disappear | Box blur 3 times ≈ soft blur (`boxBlur`) |
| Values 2 / 3 / 5 / Full | Light and dark only, in a few steps | Value of each pixel, then k-means finds the best k values for *this* picture (`valueLevels`) |
| Blocky planes | Flat blocks, each one value | Superpixels: patches of similar colour (`superpixels`), each filled with one value |
| Colour + palette | Main colours with their share, warm vs cool | k-means on colours (`palette`), hue rule for warm/cool (`temperature`) |
| Warm / cool | Where the picture leans warmer or cooler than overall | Red minus blue, compared with the picture's median (`warmth`) |
| Flat colour blocks | Numbered patches to paint over | Superpixels snapped to the palette, numbers placed per area (`regions`) |
| Saturation | Strong colour vs nearly grey | Brightest channel minus darkest channel |
| Export | Hex codes and a PNG swatch sheet; download any view | Canvas → PNG |

Files: `squint.js` = all the maths (no page code, so it can be tested), `app.js` = buttons and drawing, `basics.html` = layout, `style.css` = shared look.

## Phase 1: light check (`light-check.html`)

Can Squint find where the light comes from in one photo? Go = right on 16 of 20 test photos with known lamp positions.

1. **Depth Anything V2 (small)** guesses how near each pixel is. It runs in your browser with [transformers.js](https://huggingface.co/docs/transformers.js); the model (tens of MB) downloads once from Hugging Face, so this page needs the internet the first time.
2. **Surface directions** (`normals`): the slope of the depth tells which way each bit of surface faces.
3. **Light direction** (`fitLight`): brightness ≈ how much a surface faces the light + fill light. A least-squares fit finds the light arrow; shadowed pixels are dropped and the fit redone.
4. **Scorecard**: click where the lamp really was; it counts right answers (within 45°) and gives GO / NO-GO at 20 photos. Kept in your browser; copy it into the vault.

Files: `light.js` = the maths (tested on synthetic balls in `light.test.js`), `light-check.js` + `light-check.html` = the page.

## Phase 2: Light Lab (`light-lab.html`)

Starts from the light check's guess; drag on the ball (or press a direction) to correct it. Works the same whether Phase 1 ends GO or NO-GO.

| Part | What it does | How |
|---|---|---|
| Sphere twin | A ball on a table lit by the same light, numbered 1–5 | Drawn per pixel, labelled with the same rules as the photo |
| Light labels | Highlight, light, core shadow, reflected light, cast shadow on the photo | 2-value split + which way each surface faces the light (`lightParts`) |
| Relight | Move the light; the photo's shading follows | Each pixel × (fill + new facing) ÷ (fill + old facing) (`relight`). Cast shadows and shiny spots don't move. |
| Colour explainer | Click a spot: which part it is, darker/lighter and warmer/cooler than the lit side, and a painting tip | Compares the spot with the lit side's average colour |
| Labels check | "Do the labels look right?" Yes/No per photo; passes at 16 of 20 | Kept in your browser |

Edges between objects (big depth jumps) are left unlabelled rather than guessed. `depth.js` = photo → depth → surface directions → light guess, shared by both light pages.

## Phase 3: Practice (`practice.html`)

1. Choose a reference. Step 1 shows it squinted in 2 values; step 2 (3 values) and step 3 (full study) unlock after you've compared a study at the step before (step lock).
2. Photograph your study and tap the 4 corners of the area you drew in. A perspective map (`homography`, `straighten`) turns the tilted photo back into a flat rectangle the size of the reference.
3. Both pictures are stretched to full range (`normalise`, so grey paper doesn't matter), squinted, and sorted into value families. **Values match %** = share in the same family; the biggest areas that drift are circled with "too light / too dark in a shadow / light / half-tone area" (`compareValues`).
4. Ghost mode fades the reference over your study. Save to the progress gallery (grouped by week, average match per week; kept in your browser).
5. Eye drills on the same reference: **Which is lighter?** (two spots with close values but very different colours, `trickyPair`) and **Find the darkest dark**. Both show the answer in grey afterwards.

"Guess the light" and "find the terminator" drills wait for the Phase 1 verdict, since they'd trust the automatic light guess.

## Phase 4: Structure (`structure.html`)

Face points come from Google's **MediaPipe Face Landmarker** (478 points + a head-pose matrix), running in the browser. The model file is kept in `models/face_landmarker.task` (Apache-2.0, from Google's MediaPipe model hosting) so the page needs no model download; the MediaPipe library itself loads from jsDelivr.

| Layer | How |
|---|---|
| 1 · Loomis | Centre line through the face's midline points; hairline / brow / nose / chin lines at equal thirds; cranium ball set back from the brow; the visible side plane on the side the face turns away from (`loomis`) |
| 2 · Asaro planes | MediaPipe's face mesh; neighbouring triangles that face the same way (within the "plane size" angle) are merged into one plane (`planes`), each filled with one value for the chosen light |
| 3 · Rhythm lines | Smooth curves (`smooth`) through landmark paths: brow ridges, upper lids, brow → beside the nose → mouth corner, mouth, jaw. Reilly-style, approximate |
| Head angle | Turn, nod, tilt from the pose matrix (`frameFromMatrix`), with a landmark-only fallback (`headFrame`) |
| Plane value quiz | Outlines one plane; you guess 1 (darkest) – 10 (lightest); the answer is that plane's average value in the photo, on this face's own scale. Within 1 counts |
| Layers check | "Do the layers line up?" Yes/No per face; Phase 4 passes at 8 |

Works best on photos and statues; drawn and anime faces are often not found.

## Phase 5: Beta

- **Landing page** (`index.html`, `landing.js`): what Squint does, drawn live by Squint's own code on a sample ball; the four tools; privacy; beta feedback form; the demo video.
- **AI teacher** (`teacher.js` in Light Lab and Practice → `worker/index.js`): sends the picture(s), downscaled to 1024 px, plus Squint's measurements (light direction and light-part shares, or step, match % and circled drifts) to **Claude Opus 5.5**, which answers in about 150 plain words: what the light is doing, the one thing to fix, one exercise. Refusal fallback is on (`fallbacks: "default"`), so if a safety check declines, another Claude model answers instead. Nothing is sent until the learner presses Ask.
- **Cost guards**: the key is a Worker secret; only the Squint site itself may call the API; each visitor gets 10 answers a day and the whole site 200 (soft limits in KV, change them in `wrangler.toml`). Set a hard monthly spend limit on the Anthropic account too.
- **Feedback** (`/api/feedback`) is stored in Cloudflare KV.
- **Demo video** `media/squint-demo.webm` is recorded by `scripts/record-demo.cjs` (Playwright) from the built-in samples. It doesn't show the AI teacher or Structure yet.

### Put the beta online (Cloudflare, free plan)

You need a Cloudflare account and an Anthropic API key. Run these from the repo folder:

1. `npm install`
2. `npx wrangler login`
3. `npx wrangler kv namespace create SQUINT`, then paste the printed id into `wrangler.toml` (replace `PASTE_KV_NAMESPACE_ID_HERE`).
4. `npx wrangler secret put ANTHROPIC_API_KEY` and paste the key when asked. It is stored by Cloudflare, never in the code.
5. `npx wrangler deploy`. It prints the site's address (`https://squint-ai.<your-subdomain>.workers.dev`).
6. In the Anthropic Console, set a monthly spend limit for the key.

Read feedback: `npx wrangler kv key list --binding SQUINT --prefix fb: --remote`, then `npx wrangler kv key get --binding SQUINT --remote "<key>"`.

Try everything locally first, with the teacher answering for real: put `ANTHROPIC_API_KEY=...` in a `.dev.vars` file (git-ignored), then `npx wrangler dev` and open http://localhost:8787.

The plan lives in the Obsidian vault (`Projects/Paused projects/Squint AI`).
