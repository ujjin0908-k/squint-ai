// Squint server (Cloudflare Worker): serves the site, and two small APIs.
//   POST /api/teach     the AI teacher: picture(s) + Squint's own analysis → a short lesson from Claude
//   POST /api/feedback  beta feedback, stored in KV
// The Claude API key lives in a Worker secret (ANTHROPIC_API_KEY), never in the code.
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';
const MAX_IMAGE_BYTES = 1_500_000;   // per picture, after base64 decoding (the page sends ~1024 px JPEGs, far below this)
const SYSTEM = `You are Squint, a patient drawing and painting teacher for beginners who are learning to see light, shadow, value and colour.

You get a reference picture (and sometimes the learner's own study of it), plus measurements from the Squint app: things like the light direction, the share of each light part (highlight, light, core shadow, reflected light, cast shadow), value-match scores and areas that drift. The measurements come from simple computer vision and can be wrong; trust what you can see in the picture when they disagree, and say so.

Write for a beginner:
- Plain English, short sentences. No jargon without a one-line explanation.
- At most about 150 words.
- Structure: what the light is doing in this picture (2-3 sentences); the one most useful thing to notice or fix; one small exercise to try next.
- If a study is included, start with one specific thing that works, then the biggest value or shape problem, using places in the picture ("the shadow under the chin").
- Only talk about light, value, colour, form and drawing practice. If the learner's question is about anything else, gently steer back.
- Never comment on a person's looks, identity or body beyond form and light.`;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const today = () => new Date().toISOString().slice(0, 10);

// Daily counters in KV. KV is eventually consistent, so these are soft limits; the hard money limit is the
// spend limit set on the Anthropic account (see README).
async function overLimit(env, ip) {
  const day = today(), keys = [`n:${day}`, `n:${day}:${ip}`], limits = [+(env.DAILY_LIMIT || 200), +(env.PER_VISITOR_LIMIT || 10)];
  const counts = await Promise.all(keys.map(async k => +(await env.SQUINT.get(k)) || 0));
  if (counts.some((c, i) => c >= limits[i])) return true;
  await Promise.all(keys.map((k, i) => env.SQUINT.put(k, String(counts[i] + 1), { expirationTtl: 2 * 86400 })));
  return false;
}

function readImage(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m || m[2].length * 0.75 > MAX_IMAGE_BYTES) return null;
  return { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } };
}

export async function teach(request, env, client) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Send JSON.' }, 400); }
  const pictures = Array.isArray(body.images) ? body.images.slice(0, 2).map(readImage) : [];
  if (!pictures.length || pictures.includes(null)) return json({ error: 'Send one or two JPEG/PNG/WebP pictures under 1.5 MB.' }, 400);
  const context = JSON.stringify(body.context ?? {});
  if (context.length > 4000) return json({ error: 'Too much context.' }, 400);
  const question = String(body.question ?? '').slice(0, 300);
  if (await overLimit(env, request.headers.get('cf-connecting-ip') || 'unknown'))
    return json({ error: 'The teacher has answered enough questions for today. Try again tomorrow.' }, 429);

  const labels = pictures.length === 2 ? ['Reference:', 'My study of it:'] : ['Reference:'];
  const content = pictures.flatMap((p, i) => [{ type: 'text', text: labels[i] }, p]);
  content.push({ type: 'text', text: `Squint's measurements (JSON, may be wrong): ${context}\n\n${question ? `My question: ${question}` : 'Teach me what to notice in this picture.'}` });
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',                                   // if a safety check declines, another model answers instead
      output_config: { effort: 'medium' },
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content }],
    });
    if (res.stop_reason === 'refusal') return json({ error: 'The teacher can\'t help with this picture. Try another one.' }, 422);
    const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    return json({ text: text || 'The teacher had nothing to say. Try asking a question.' });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'The teacher is busy. Try again in a minute.' }, 503);
    if (e instanceof Anthropic.APIError) { console.error('Claude API error', e.status, e.message); return json({ error: 'The teacher is unavailable right now.' }, 502); }
    throw e;
  }
}

export async function feedback(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Send JSON.' }, 400); }
  const text = String(body.text ?? '').trim().slice(0, 2000);
  if (!text) return json({ error: 'Write something first.' }, 400);
  const entry = { text, page: String(body.page ?? '').slice(0, 40), rating: Math.max(0, Math.min(5, +body.rating || 0)), at: new Date().toISOString() };
  await env.SQUINT.put(`fb:${entry.at}:${crypto.randomUUID().slice(0, 8)}`, JSON.stringify(entry));
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
    // Only the Squint site itself may call the API, so others can't spend the key.
    if (request.headers.get('origin') !== url.origin) return json({ error: 'Not allowed.' }, 403);
    if (url.pathname === '/api/teach') return teach(request, env, new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined }));
    if (url.pathname === '/api/feedback') return feedback(request, env);
    return json({ error: 'Not found.' }, 404);
  },
};
