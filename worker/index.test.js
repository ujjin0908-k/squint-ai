import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import worker, { teach, feedback } from './index.js';

const kv = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const PIC = 'data:image/jpeg;base64,' + Buffer.from('fake jpeg bytes').toString('base64');
const req = (body, headers = {}) => new Request('https://squint.example/api/teach', { method: 'POST', headers: { origin: 'https://squint.example', 'cf-connecting-ip': '1.2.3.4', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const fakeClient = (reply = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Light comes from the left.' }] }) => {
  const calls = [];
  return { calls, beta: { messages: { create: async p => { calls.push(p); if (reply instanceof Error) throw reply; return reply; } } } };
};

test('teach: sends pictures, measurements and question; returns the text', async () => {
  const env = { SQUINT: kv() }, c = fakeClient();
  const res = await teach(req({ images: [PIC, PIC], context: { match: 0.7 }, question: 'Why is my shadow wrong?' }), env, c);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).text, 'Light comes from the left.');
  const p = c.calls[0];
  assert.equal(p.model, 'claude-opus-5-5');
  assert.equal(p.fallbacks, 'default');
  const content = p.messages[0].content;
  assert.equal(content.filter(b => b.type === 'image').length, 2);
  assert.match(content.at(-1).text, /"match":0.7/);
  assert.match(content.at(-1).text, /Why is my shadow wrong\?/);
});

test('teach: rejects bad pictures and oversized context', async () => {
  const env = { SQUINT: kv() }, c = fakeClient();
  assert.equal((await teach(req({ images: ['data:text/html;base64,AAAA'] }), env, c)).status, 400);
  assert.equal((await teach(req({ images: [] }), env, c)).status, 400);
  assert.equal((await teach(req({ images: [PIC], context: { x: 'y'.repeat(5000) } }), env, c)).status, 400);
  assert.equal((await teach(req('not json'), env, c)).status, 400);
  assert.equal(c.calls.length, 0);
});

test('teach: per-visitor daily limit', async () => {
  const env = { SQUINT: kv(), PER_VISITOR_LIMIT: '2' }, c = fakeClient();
  assert.equal((await teach(req({ images: [PIC] }), env, c)).status, 200);
  assert.equal((await teach(req({ images: [PIC] }), env, c)).status, 200);
  assert.equal((await teach(req({ images: [PIC] }), env, c)).status, 429);
  assert.equal((await teach(req({ images: [PIC] }, { 'cf-connecting-ip': '5.6.7.8' }), env, c)).status, 200);   // someone else still can
  assert.equal(c.calls.length, 3);
});

test('teach: refusal and API errors become friendly messages', async () => {
  const env = { SQUINT: kv() };
  assert.equal((await teach(req({ images: [PIC] }), env, fakeClient({ stop_reason: 'refusal', content: [] }))).status, 422);
  const err = new Anthropic.APIError(500, { type: 'error' }, 'boom', new Headers());
  assert.equal((await teach(req({ images: [PIC] }), env, fakeClient(err))).status, 502);
});

test('feedback is stored; empty feedback is refused', async () => {
  const env = { SQUINT: kv() };
  const r = await feedback(new Request('https://x/api/feedback', { method: 'POST', body: JSON.stringify({ text: 'Love the labels', page: 'light-lab', rating: 5 }) }), env);
  assert.equal(r.status, 200);
  const [[k, v]] = [...env.SQUINT.m];
  assert.match(k, /^fb:/);
  assert.equal(JSON.parse(v).text, 'Love the labels');
  assert.equal((await feedback(new Request('https://x/api/feedback', { method: 'POST', body: '{"text":"  "}' }), env)).status, 400);
});

test('router: other sites can\'t call the API; pages go to static assets', async () => {
  const env = { SQUINT: kv(), ASSETS: { fetch: async () => new Response('page') } };
  const r = await worker.fetch(new Request('https://squint.example/api/feedback', { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' }), env);
  assert.equal(r.status, 403);
  assert.equal(await (await worker.fetch(new Request('https://squint.example/practice.html'), env)).text(), 'page');
});
