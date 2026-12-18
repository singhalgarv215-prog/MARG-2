// Tests for POST /image in cloudflare-worker.js and the Gemini adapter. Google is never called: fetch is replaced by a
// fake that answers for the Supabase sign-in check and for Google's generateContent address only.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import worker, { UsageLedger } from './cloudflare-worker.js';
import { createMemoryUsageLedger } from './worker-ledger-memory.mjs';
import { createGeminiImageProvider, GEMINI_IMAGE_BASE, MODEL_PATTERN } from './marg-image-gemini.mjs';

let assertions = 0;
const check = (v, m) => { assertions += 1; assert.ok(v, m); };
const eq = (a, b, m) => { assertions += 1; assert.deepEqual(a, b, m); };

const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const png = () => { const ih = Buffer.alloc(13); ih.writeUInt32BE(32, 0); ih.writeUInt32BE(32, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.alloc((32 * 3 + 1) * 32, 7))), chunk('IEND', Buffer.alloc(0))]); };
const PNG_B64 = png().toString('base64');
const okReply = (parts) => ({ candidates: [{ finishReason: 'STOP', content: { parts } }] });
const goodReply = () => okReply([{ text: 'Here is your picture.' }, { inlineData: { mimeType: 'image/png', data: PNG_B64 } }]);

// ---------- the adapter on its own ----------
const KEY = 'TEST_NOT_REAL_GEMINI_KEY';
const MODEL = 'test-image-model-1';
let seen = [];
const fakeFetch = (reply, status) => async (url, init) => { seen.push({ url, init }); return new Response(typeof reply === 'string' ? reply : JSON.stringify(reply), { status: status || 200, headers: { 'Content-Type': 'application/json' } }); };
const make = (reply, status) => createGeminiImageProvider({ apiKey: KEY, model: MODEL, fetch: fakeFetch(reply, status) });
async function failsWith(provider, pattern, input, message) { let error = null; try { await provider.generate(input || { prompt: 'a simple diagram of a pulley', aspect: '1:1' }); } catch (e) { error = e; } check(error && pattern.test(String(error.message)), message + ' (got ' + (error && error.message) + ')'); return error; }

check(createGeminiImageProvider({ apiKey: '', model: MODEL, fetch: fakeFetch({}) }) === null, 'no key means no adapter');
check(createGeminiImageProvider({ apiKey: KEY, model: '', fetch: fakeFetch({}) }) === null, 'no model means no adapter');
check(createGeminiImageProvider({ apiKey: KEY, model: MODEL }) === null, 'no fetch means no adapter');
['has space', 'a/b', '../x', 'UPPER', 'x', 'm?key=1', 'a'.repeat(80)].forEach((m) => check(createGeminiImageProvider({ apiKey: KEY, model: m, fetch: fakeFetch({}) }) === null && !MODEL_PATTERN.test(m), 'bad model name refused: ' + m));

{
  seen = []; const p = make(goodReply());
  const out = await p.generate({ prompt: 'a labelled diagram of a pulley', aspect: '16:9' });
  eq(seen.length, 1, 'one call to Google');
  eq(seen[0].url, GEMINI_IMAGE_BASE + MODEL + ':generateContent', 'the address is the documented generateContent address for the configured model');
  eq(seen[0].init.method, 'POST', 'POST');
  eq(seen[0].init.headers['x-goog-api-key'], KEY, 'the key goes in the header');
  check(!/key=/i.test(seen[0].url) && seen[0].url.indexOf(KEY) === -1, 'the key is never put in the address');
  const body = JSON.parse(seen[0].init.body);
  eq(body.contents[0].parts[0].text, 'a labelled diagram of a pulley', 'the description is sent as text');
  eq(body.generationConfig.responseModalities, ['TEXT', 'IMAGE'], 'asks for text and image');
  eq(body.generationConfig.imageConfig.aspectRatio, '16:9', 'asks for the chosen shape');
  check(JSON.stringify(body).indexOf(KEY) === -1, 'the key is never in the body');
  eq(out, { safety: { blocked: false, reason: '' }, mime: 'image/png', data: PNG_B64 }, 'a normal reply gives the picture, skipping the text part');
}
{
  const p = make(okReply([{ thought: true, inlineData: { mimeType: 'image/png', data: 'AAAA' } }, { inlineData: { mimeType: 'image/png', data: PNG_B64 } }]));
  eq((await p.generate({ prompt: 'x pulley', aspect: '1:1' })).data, PNG_B64, 'a thought-part picture is skipped');
  const q = make(okReply([{ inline_data: { mime_type: 'image/jpeg', data: 'QUJD' } }]));
  let r = null; try { r = await q.generate({ prompt: 'x pulley', aspect: '1:1' }); } catch (_e) { r = null; } eq([r && r.mime, r && r.data], ['image/jpeg', 'QUJD'], 'the snake_case spelling is also read');
}
for (const reason of ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'IMAGE_SAFETY', 'OTHER']) {
  const out = await make({ promptFeedback: { blockReason: reason } }).generate({ prompt: 'x pulley', aspect: '1:1' });
  eq([out.safety.blocked, out.safety.reason, out.data], [true, reason, undefined], 'a prompt block ' + reason + ' is a refusal and carries no picture');
}
for (const reason of ['SAFETY', 'IMAGE_SAFETY', 'PROHIBITED_CONTENT', 'IMAGE_PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_RECITATION']) {
  const out = await make({ candidates: [{ finishReason: reason, content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG_B64 } }] } }] }).generate({ prompt: 'x pulley', aspect: '1:1' });
  eq([out.safety.blocked, out.data], [true, undefined], 'finish reason ' + reason + ' is a refusal and the picture is dropped even if one came with it');
}
eq((await make({ promptFeedback: { blockReason: 'BLOCK_REASON_UNSPECIFIED' }, ...goodReply() }).generate({ prompt: 'x pulley', aspect: '1:1' })).safety.blocked, false, 'BLOCK_REASON_UNSPECIFIED is not a block');
await failsWith(make({ candidates: [{ finishReason: 'IMAGE_OTHER' }] }), /no_picture/, null, 'IMAGE_OTHER with nothing is a failure, not a refusal');
await failsWith(make({ candidates: [{ finishReason: 'NO_IMAGE', content: { parts: [] } }] }), /no_picture/, null, 'NO_IMAGE is a failure');
await failsWith(make(okReply([{ text: 'I cannot draw that.' }])), /no_picture/, null, 'a text-only reply is a failure');
await failsWith(make({ candidates: [] }), /no_candidate/, null, 'no candidates is a failure');
await failsWith(make({}), /no_candidate/, null, 'an empty object is a failure');
await failsWith(make('not json at all'), /unreadable/, null, 'a non-JSON reply is a failure');
await failsWith(make('[1,2]'), /unreadable/, null, 'a JSON array is a failure');
await failsWith(make(''), /unreadable/, null, 'an empty reply is a failure');
await failsWith(make('x'.repeat(13 * 1024 * 1024)), /unreadable/, null, 'a huge reply is refused unread');
await failsWith(make(Object.assign({ padding: 'x'.repeat(13 * 1024 * 1024) }, goodReply())), /unreadable/, null, 'a huge reply is refused even when it is valid JSON with a picture in it');
await failsWith(make({ error: { message: 'quota' } }, 429), /http_429/, null, 'HTTP 429 is a failure');
await failsWith(make({}, 500), /http_500/, null, 'HTTP 500 is a failure');
await failsWith(make(goodReply()), /bad_input/, { prompt: '   ', aspect: '1:1' }, 'an empty description is refused before any call');
await failsWith(make(goodReply()), /bad_input/, { prompt: 'x pulley', aspect: '3:2' }, 'a shape outside our four is refused before any call');
{
  seen = []; await failsWith(make(goodReply()), /bad_input/, { prompt: 'x pulley', aspect: '2:3' }, 'bad shape'); eq(seen.length, 0, 'no call is made for a bad request');
  const error = await failsWith(make({ error: { message: 'secret detail ' + KEY } }, 500), /http_500/, { prompt: 'MY PRIVATE PROMPT TEXT', aspect: '1:1' }, 'error check');
  check(String(error.message).indexOf(KEY) === -1 && String(error.message).indexOf('PRIVATE') === -1 && String(error.message).indexOf('secret') === -1, 'error text carries neither the key, the prompt nor Google’s reply');
}
const abortFetch = async (_url, init) => { if (!init || !init.signal) return new Response(JSON.stringify(goodReply()), { status: 200 }); await new Promise((_r, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))); };
{ const controller = new AbortController(); const p = createGeminiImageProvider({ apiKey: KEY, model: MODEL, fetch: abortFetch }); const pending = p.generate({ prompt: 'x pulley', aspect: '1:1', signal: controller.signal }); controller.abort(); let rejected = false; try { await pending; } catch (_e) { rejected = true; } check(rejected, 'the abort signal reaches Google’s request'); }

// ---------- the whole route through the real Worker ----------
const originalFetch = globalThis.fetch;
const originalLog = console.log;
const logged = [];
console.log = (...args) => { logged.push(args.map(String).join(' ')); };
let googleCalls = []; let googleReply = () => goodReply(); let googleStatus = 200;
globalThis.fetch = async (url, init) => {
  const target = String(url);
  if (target.includes('/auth/v1/user')) {
    const auth = init && init.headers && init.headers.Authorization;
    const id = { 'Bearer tok-a': 'student-a', 'Bearer tok-b': 'student-b', 'Bearer tok-c': 'student-c', 'Bearer tok-d': 'student-d' }[auth];
    return new Response(JSON.stringify(id ? { id } : { message: 'invalid' }), { status: id ? 200 : 401, headers: { 'Content-Type': 'application/json' } });
  }
  if (target.startsWith(GEMINI_IMAGE_BASE)) { googleCalls.push({ url: target, init }); return new Response(JSON.stringify(googleReply()), { status: googleStatus, headers: { 'Content-Type': 'application/json' } }); }
  throw new Error('unexpected network target ' + target);
};
const ledger = createMemoryUsageLedger(UsageLedger, { strict: true });
const binding = { idFromName: (name) => name, get: () => ledger };
const limiter = { limit: async () => ({ success: true }) };
const baseEnv = {
  MARG_ENVIRONMENT: 'production', MARG_ALLOWED_ORIGINS: 'https://trymarg.com', MARG_SUPABASE_URL: 'https://supabase.test', MARG_SUPABASE_PUBLISHABLE_KEY: 'publishable-test-key-not-real',
  GEMINI_API_KEY: KEY, MARG_IMAGE_PROVIDER: 'gemini', MARG_IMAGE_MODEL: MODEL, MARG_USAGE_LEDGER: binding, MARG_RATE_LIMITER: limiter, MARG_IP_LIMITER: limiter,
  MARG_GUEST_SIGNING_KEY: 'image-route-test-signing-key-not-real', MARG_USER_REQUESTS_PER_MINUTE: '1000', MARG_IP_REQUESTS_PER_MINUTE: '1000'
};
const PROMPT = 'a labelled diagram of a lever with the fulcrum in the middle';
const adultCache = {};
async function adult(token) {
  if (adultCache[token]) return adultCache[token];
  const response = await worker.fetch(new Request('https://worker.test/adult-confirmation', { method: 'POST', headers: { Origin: 'https://trymarg.com', Authorization: 'Bearer ' + token, 'X-Marg-Client-Id': 'client-a', 'CF-Connecting-IP': '203.0.113.10' } }), baseEnv);
  adultCache[token] = (await response.json()).adult_confirmation.token; return adultCache[token];
}
async function call(token, body, extra) {
  const options = Object.assign({ adult: true, method: 'POST', env: baseEnv, path: '/image' }, extra || {});
  const headers = { 'Content-Type': 'application/json', Origin: 'https://trymarg.com', 'X-Marg-Client-Id': 'client-a', 'CF-Connecting-IP': '203.0.113.10' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (token && options.adult) headers['X-Marg-Adult-Confirmed'] = await adult(token);
  const response = await worker.fetch(new Request('https://worker.test' + options.path, { method: options.method, headers, body: options.method === 'GET' ? undefined : JSON.stringify(body) }), options.env);
  let json = null; try { json = await response.json(); } catch (_e) { json = null; }
  return { status: response.status, body: json };
}
const ask = (token, extra) => call(token, Object.assign({ prompt: PROMPT, aspect: '1:1' }, extra || {}));
try {
  // not switched on / not allowed
  let r = await call('tok-a', { prompt: PROMPT, aspect: '1:1' }, { env: Object.assign({}, baseEnv, { MARG_IMAGE_PROVIDER: '' }) });
  eq([r.status, r.body.code, googleCalls.length], [503, 'image_not_configured', 0], 'no provider name: refused, Google not called');
  r = await call('tok-a', { prompt: PROMPT, aspect: '1:1' }, { env: Object.assign({}, baseEnv, { MARG_IMAGE_PROVIDER: 'openai' }) });
  eq([r.status, r.body.code, googleCalls.length], [503, 'image_not_configured', 0], 'an unknown provider name is refused');
  const withoutKey = Object.assign({}, baseEnv); delete withoutKey.GEMINI_API_KEY;
  r = await call('tok-a', { prompt: PROMPT, aspect: '1:1' }, { env: withoutKey });
  eq([r.status, r.body.code, googleCalls.length], [503, 'image_not_configured', 0], 'no key: refused, Google not called');
  const withoutModel = Object.assign({}, baseEnv); delete withoutModel.MARG_IMAGE_MODEL;
  r = await call('tok-a', { prompt: PROMPT, aspect: '1:1' }, { env: withoutModel });
  eq([r.status, r.body.code, googleCalls.length], [503, 'image_not_configured', 0], 'no model name: refused, Google not called (the model is never guessed)');
  r = await call('tok-a', { prompt: PROMPT, aspect: '1:1' }, { env: Object.assign({}, baseEnv, { MARG_GEMINI_PAUSED: '1' }) });
  eq([r.status, r.body.code, googleCalls.length], [503, 'image_paused', 0], 'the chat pause switch also pauses pictures');
  r = await call('tok-a', { prompt: PROMPT, aspect: '1:1' }, { env: Object.assign({}, baseEnv, { MARG_IMAGE_PAUSED: '1' }) });
  eq([r.status, r.body.code, googleCalls.length], [503, 'image_paused', 0], 'the picture pause switch pauses pictures');
  r = await call(null, { prompt: PROMPT, aspect: '1:1' });
  check(r.status === 401 || r.status === 403, 'no sign-in is refused (' + r.status + ')'); eq(googleCalls.length, 0, 'guest: Google not called');
  r = await call('bad-token', { prompt: PROMPT, aspect: '1:1' }, { adult: false });
  eq([r.status, googleCalls.length], [401, 0], 'an invalid session is refused');
  r = await call('tok-a', { prompt: PROMPT, aspect: '1:1' }, { adult: false });
  eq([r.status, r.body.code, googleCalls.length], [403, 'adult_confirmation_required', 0], 'without the adult confirmation, refused like chat is');
  r = await call('tok-a', {}, { method: 'GET' });
  eq([r.status, googleCalls.length], [405, 0], 'GET is refused');
  // bad requests never reach Google and never use a picture
  r = await ask('tok-a', { aspect: '3:2' }); eq([r.status, r.body.code], [400, 'image_bad_request'], 'a shape outside the four is refused');
  r = await ask('tok-a', { userEmail: 'x@example.com' }); eq([r.status, r.body.code], [400, 'image_bad_request'], 'an extra field is refused');
  r = await ask('tok-a', { prompt: 'x'.repeat(601) }); eq(r.status, 400, 'a description over 600 characters is refused');
  r = await ask('tok-a', { prompt: 'a lever diagram in the style of the Nike logo' }); eq([r.status, r.body.code], [422, 'image_logo'], 'a logo request is refused by the same filter the browser uses');
  r = await ask('tok-a', { prompt: 'a poster with text reading "Hello class"' }); eq(r.status, 422, 'quoted text is refused');
  eq(googleCalls.length, 0, 'none of those reached Google');
  const raw = await worker.fetch(new Request('https://worker.test/image', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://trymarg.com', Authorization: 'Bearer tok-a', 'X-Marg-Client-Id': 'client-a', 'CF-Connecting-IP': '203.0.113.10', 'X-Marg-Adult-Confirmed': await adult('tok-a') }, body: '{not json' }), baseEnv);
  eq(raw.status, 400, 'a body that is not JSON is refused');
  const huge = await call('tok-a', { prompt: PROMPT, aspect: '1:1', conversationId: 'c'.repeat(5000) }); eq(huge.status, 413, 'an oversized body is refused before it is read further');

  // a normal picture, and the daily limit of 5
  r = await ask('tok-a');
  eq([r.status, r.body.ok, r.body.mime, r.body.label, r.body.remaining, r.body.limit], [200, true, 'image/png', 'AI-generated', 4, 5], 'a picture is made and labelled');
  eq(r.body.data, PNG_B64, 'the picture bytes are returned');
  check(!('provider' in r.body) && JSON.stringify(r.body).indexOf(KEY) === -1 && JSON.stringify(r.body).indexOf(MODEL) === -1, 'the answer names neither the provider, the model nor the key');
  eq(googleCalls.length, 1, 'exactly one Google call');
  eq(googleCalls[0].url, GEMINI_IMAGE_BASE + MODEL + ':generateContent', 'the configured model is called');
  eq(googleCalls[0].init.headers['x-goog-api-key'], KEY, 'with the existing chat key');
  for (let i = 0; i < 4; i += 1) { r = await ask('tok-a'); eq([r.status, r.body.remaining], [200, 3 - i], 'picture ' + (i + 2) + ' of 5'); }
  const before = googleCalls.length;
  r = await ask('tok-a'); eq([r.status, r.body.code, r.body.remaining], [429, 'image_daily_limit', 0], 'the sixth picture is refused');
  eq(googleCalls.length, before, 'and Google is not called for it');
  check(typeof r.body.resets_at === 'string' && /T00:00:00/.test(r.body.resets_at), 'it says when the limit resets (UTC midnight)');
  r = await ask('tok-b'); eq([r.status, r.body.remaining], [200, 4], 'another student is not affected by the first student’s limit');

  // failures give the picture back
  googleReply = () => okReply([{ text: 'sorry' }]);
  r = await ask('tok-c'); eq([r.status, r.body.code], [502, 'image_provider_error'], 'no picture from Google is an error'); check(/did not count toward your limit/.test(r.body.message) && r.body.remaining === 5, 'failure 1 is given back');
  googleStatus = 500; googleReply = () => ({ error: { message: 'boom ' + KEY } });
  r = await ask('tok-c'); eq([r.status, r.body.code], [502, 'image_provider_error'], 'HTTP 500 from Google is an error');
  check(JSON.stringify(r.body).indexOf(KEY) === -1 && JSON.stringify(r.body).indexOf('boom') === -1, 'Google’s message and the key never reach the student');
  googleStatus = 200; googleReply = () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: { mimeType: 'image/webp', data: PNG_B64 } }] } }] });
  r = await ask('tok-c'); eq([r.status, r.body.code], [502, 'image_bad_output'], 'a picture that is not PNG or JPEG is refused');
  googleReply = () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: { mimeType: 'image/png', data: Buffer.from('not really a png').toString('base64') } }] } }] });
  r = await ask('tok-c'); eq([r.status, r.body.code], [502, 'image_bad_output'], 'bytes that are not a real PNG are refused');
  check(/counted toward your limit, because several pictures have already failed today/.test(r.body.message) && r.body.remaining === 4, 'the fourth failure of the day is NOT given back, and the answer says so (at most 3 come back, so a billed failure cannot repeat for free)');
  const callsAtFourth = googleCalls.length;
  googleReply = () => goodReply();
  for (let i = 0; i < 4; i += 1) { r = await ask('tok-c'); eq([r.status, r.body.remaining], [200, 3 - i], 'after four failures only four pictures are left (' + (i + 1) + ')'); }
  r = await ask('tok-c'); eq(r.status, 429, 'and the fifth is refused');
  eq(googleCalls.length - callsAtFourth, 4, 'so this student caused 8 Google calls in the day at most (4 failures and 4 pictures)');

  // a refusal by Google is not given back
  googleReply = () => ({ promptFeedback: { blockReason: 'SAFETY' } });
  r = await ask('tok-d'); eq([r.status, r.body.code, r.body.safety.blocked, r.body.data], [422, 'image_blocked', true, undefined], 'a safety refusal is explained and carries no picture');
  eq(r.body.remaining, 4, 'a refusal still counts');
  googleReply = () => ({ candidates: [{ finishReason: 'IMAGE_SAFETY' }] });
  r = await ask('tok-d'); eq([r.status, r.body.code, r.body.remaining], [422, 'image_blocked', 3], 'an image-safety refusal is the same');

  // the all-students limit, through the real route: refused with its own message, nothing is taken from the student
  r = await call('tok-b', { prompt: PROMPT, aspect: '1:1' }, { env: Object.assign({}, baseEnv, { MARG_IMAGE_DAILY_GLOBAL: '1' }) });
  eq([r.status, r.body.code], [503, 'image_capacity'], 'everyone-together limit reached: its own answer');
  check(/all the pictures it can for today/.test(r.body.message) && !/5 pictures/.test(r.body.message), 'and it does not blame the student');
  googleReply = () => goodReply();
  const callsBefore = googleCalls.length; r = await ask('tok-b'); eq([r.status, r.body.remaining], [200, 3], 'the refused request cost the student nothing (4 left before, 3 after one real picture)'); eq(googleCalls.length, callsBefore + 1, 'and Google was not called for the refused one');

  // the daily counters themselves, called directly (per student, for everyone, across days, refunds)
  const op = async (action, who, extra) => { const res = await ledger.fetch(new Request('https://ledger.internal/', { method: 'POST', body: JSON.stringify(Object.assign({ action, now: Date.now(), day: '2026-12-17', imageDay: '2030-01-01', subject: who, limit: 2, globalLimit: 3, ledgerSalt: '' }, extra || {})) })); return res.json(); };
  let o = await op('image_take', 'led-1'); eq([o.ok, o.allowed, o.used, o.remaining], [true, true, 1, 1], 'first take');
  o = await op('image_take', 'led-1'); eq([o.allowed, o.remaining], [true, 0], 'second take uses the last one');
  o = await op('image_take', 'led-1'); eq([o.allowed, o.scope, o.remaining], [false, 'user', 0], 'the third is refused for this student');
  o = await op('image_take', 'led-1', { imageDay: '2030-01-02' }); eq([o.allowed, o.remaining], [true, 1], 'a new UTC day starts again from zero');
  o = await op('image_refund', 'led-1', { imageDay: '2030-01-02' }); eq([o.ok, o.refunded, o.remaining], [true, true, 2], 'a refund gives one back');
  o = await op('image_refund', 'led-1', { imageDay: '2030-01-02' }); eq([o.used, o.remaining], [0, 2], 'a refund never goes below zero');
  o = await op('image_refund', 'led-1', { imageDay: '2030-01-03' }); eq(o.used, 0, 'a refund for a different day does not touch today');
  o = await op('image_take', 'led-2', { imageDay: '2030-01-04' }); eq(o.allowed, true, 'student two, day 19, count 1 of everyone');
  o = await op('image_take', 'led-3', { imageDay: '2030-01-04' }); eq(o.allowed, true, 'student three, day 19, count 2 of everyone');
  o = await op('image_take', 'led-4', { imageDay: '2030-01-04' }); eq(o.allowed, true, 'student four, day 19, count 3 of everyone');
  o = await op('image_take', 'led-5', { imageDay: '2030-01-04' }); eq([o.allowed, o.scope, o.remaining], [false, 'global', 2], 'the fourth student is stopped by the all-students limit, with their own allowance untouched');
  o = await op('image_refund', 'led-2', { imageDay: '2030-01-04' }); eq(o.ok, true, 'a refund also gives back the all-students count');
  o = await op('image_take', 'led-5', { imageDay: '2030-01-04' }); eq(o.allowed, true, 'so another student can then make one');
  { const w = { day: '2030-02-01' }; const t = (who, extra) => op('image_take', who, Object.assign({ limit: 9, globalLimit: 100 }, w, extra)); const rf = (who) => op('image_refund', who, Object.assign({ limit: 9, globalLimit: 100 }, w));
    for (let i = 0; i < 6; i += 1) await t('ref-1'); let g = [];
    for (let i = 0; i < 5; i += 1) g.push((await rf('ref-1')).refunded);
    eq(g, [true, true, true, false, false], 'only three pictures come back to a student in a day');
    o = await rf('ref-1'); eq([o.refunded, o.used], [false, 3], 'a refused refund changes nothing');
    o = await rf('ref-nobody'); eq([o.ok, o.refunded], [true, false], 'a student who took nothing gets nothing back');
    const before = await t('ref-2', { globalLimit: 7 }); // everyone so far: ref-1 holds 3, ref-2 now 1
    await rf('ref-nobody'); await rf('ref-nobody');
    o = await t('ref-3', { globalLimit: 5 }); eq(o.allowed, true, 'refunds by a student who took nothing do not lower the all-students count');
    o = await t('ref-4', { globalLimit: 5 }); o = await t('ref-5', { globalLimit: 5 }); eq([o.allowed, o.scope], [false, 'global'], 'so the all-students limit still holds');
    o = await t('ref-1', { imageDay: '2030-02-02' }); eq(o.allowed, true, 'a new day starts again'); const first = await rf('ref-1'); void first;
    check(before && before.allowed === true, 'setup ok'); }
  o = await op('image_take', '', {}); eq([o.ok, o.unavailable], [false, true], 'no student: unavailable');
  o = await op('image_take', 'led-9', { imageDay: 'tomorrow' }); eq([o.ok, o.unavailable], [false, true], 'a day that is not a date: unavailable');
  o = await op('image_take', 'led-9', { imageDay: '2030-01-05', limit: 9999, globalLimit: 99999999 }); eq([o.allowed, o.remaining], [true, 49], 'the per-student limit is clamped to 50');
  check(ledger.storage.keys().every((key) => key.indexOf('student-') === -1 && key.indexOf('led-') === -1), 'no raw student id is used as a ledger key');
  check(ledger.storage.keys().some((key) => /^img:/.test(key)), 'the counters use their own keys');

  // privacy and logging
  const text = logged.join('\n');
  check(text.indexOf(PROMPT) === -1 && text.indexOf('Nike') === -1, 'no description is written to the logs');
  check(text.indexOf(KEY) === -1 && text.indexOf(PNG_B64.slice(0, 40)) === -1, 'neither the key nor any picture is written to the logs');
  check(/marg_image_request/.test(text), 'an outcome record is written');
} finally {
  globalThis.fetch = originalFetch; console.log = originalLog;
}
console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version: 1, status: 'passed', assertionCount: assertions, failedAssertions: 0, skippedAssertions: 0 })}`);
