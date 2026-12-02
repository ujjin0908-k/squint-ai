// "Ask the teacher" panel, shared by Light Lab and Practice. Talks to /api/teach on the Squint server
// (worker/index.js), which asks Claude. Only works on the online version; locally there's no server.

// A picture as a JPEG data URL, at most `max` px on its long side (keeps uploads small and fast).
export function jpeg(source, max = 1024) {
  const w0 = source.width, h0 = source.height, s = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
  const g = c.getContext('2d');
  if (source instanceof ImageData) { const t = document.createElement('canvas'); t.width = w0; t.height = h0; t.getContext('2d').putImageData(source, 0, 0); g.drawImage(t, 0, 0, c.width, c.height); }
  else g.drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

// getPayload() returns { images: [dataURL, ...], context: {...}, what: 'this picture' } or null if nothing is loaded.
export function teacherPanel(box, getPayload) {
  box.innerHTML = `<h2>Ask the teacher</h2>
    <p class="hint">Sends <span data-what>this picture</span> and Squint's measurements to Claude (by Anthropic) for a short lesson. Nothing is sent until you press Ask.</p>
    <label for="${box.id}-q">Question (optional)</label>
    <input type="text" id="${box.id}-q" maxlength="300" placeholder="e.g. Why does the shadow side look blue?">
    <div class="row" style="margin-top:8px"><button data-ask>Ask the teacher</button></div>
    <div class="answer" role="status" aria-live="polite"></div>`;
  const ask = box.querySelector('[data-ask]'), out = box.querySelector('.answer'), q = box.querySelector('input');
  const show = (text, isError) => {
    out.replaceChildren(...text.split(/\n{2,}/).map(p => { const el = document.createElement('p'); el.textContent = p; return el; }));
    out.classList.toggle('error', !!isError);
  };
  ask.addEventListener('click', async () => {
    const payload = await getPayload();
    if (!payload) return show('Load a picture first.', true);
    box.querySelector('[data-what]').textContent = payload.what || 'this picture';
    ask.disabled = true; show('Thinking… (about 10–30 seconds)');
    try {
      const res = await fetch('/api/teach', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ images: payload.images, context: payload.context, question: q.value }) });
      if (res.status === 404 || res.status === 501) return show('The teacher only works on the online version of Squint (it needs the Squint server).', true);
      const data = await res.json().catch(() => ({}));
      show(data.text || data.error || 'Something went wrong.', !data.text);
    } catch { show('Could not reach the teacher. Check your internet connection.', true); }
    finally { ask.disabled = false; }
  });
}
