import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { handleImageRequest, IMAGE_LIMITS, utcDayKey, nextUtcMidnight } from './marg-image-worker.mjs';
const require = createRequire(import.meta.url);
const C = require('./marg-canvas.js');
const I = require('./marg-image.js');
let assertions = 0;
const check = (v, m) => { assertions += 1; assert.ok(v, m); };
const eq = (a, b, m) => { assertions += 1; assert.deepEqual(a, b, m); };

// ---------- a fake provider and fake picture bytes (no real provider is ever called) ----------
const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const png = (w = 32, h = 32, padTo = 0) => { const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.alloc((w * 3 + 1) * h, 7)))]; const base = Buffer.concat(parts.concat([chunk('IEND', Buffer.alloc(0))])); if (padTo > base.length) return Buffer.concat(parts.concat([chunk('tEXt', Buffer.alloc(padTo - base.length - 12, 66)), chunk('IEND', Buffer.alloc(0))])); return base; };
const jpeg = (w = 30, h = 60) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xda, 0x00, 0x0c, 0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00, 1, 1, 1, 1, 1, 1, 1, 1, 0xff, 0xd9]);
const okOut = (extra) => ({ mime: 'image/png', data: png().toString('base64'), safety: { blocked: false, reason: '' }, ...(extra || {}) });
const makeProvider = (impl) => { const calls = []; return { calls, generate: async (arg) => { calls.push(arg); return impl ? impl(arg, calls.length) : okOut(); } }; };
const makeQuota = () => { const m = new Map(); return { m, takes: 0, refunds: 0, async take(s, day, limit) { this.takes += 1; const k = s + '|' + day, used = m.get(k) || 0; if (used >= limit) return { allowed: false, remaining: 0 }; m.set(k, used + 1); return { allowed: true, remaining: limit - used - 1 }; }, async refund(s, day) { this.refunds += 1; const k = s + '|' + day; m.set(k, Math.max(0, (m.get(k) || 0) - 1)); } }; };
const NOW = Date.UTC(2026, 11, 17, 10, 30, 0);
const user = (id = 'u1') => ({ kind: 'user', subject: id });
const never = () => 0;
const setup = (impl, extraDeps, env) => { const provider = makeProvider(impl), quota = makeQuota(); return { provider, quota, env: { MARG_IMAGE_PROVIDER: 'fake', ...(env || {}) }, deps: { providers: { fake: provider }, quota, imageInfo: C._imageInfo, promptProblem: C.imagePromptProblem, now: () => NOW, setTimeout: never, clearTimeout: never, ...(extraDeps || {}) } }; };
const safely = async (fn) => { try { return await fn(); } catch (e) { return { status: 'THREW', body: { ok: false, code: 'THREW', message: String(e) } }; } };
const call = (s, payload, caller = user()) => safely(() => handleImageRequest({ payload, caller, env: s.env, deps: s.deps }));
const P = { prompt: 'A tidy desk with a notebook in soft morning light', aspect: '16:9', conversationId: 'thread-1' };

// ================= the Worker route logic =================
eq(IMAGE_LIMITS.perDay, 5, 'the daily limit is five pictures');
eq(utcDayKey(NOW), '2026-12-17', 'the day key is the UTC date');
eq(nextUtcMidnight(NOW), '2026-12-18T00:00:00.000Z', 'the reset time is the next UTC midnight');
eq(nextUtcMidnight(Date.UTC(2026, 11, 31, 23, 59, 59)), '2027-01-01T00:00:00.000Z', 'the reset rolls over the year');

// ----- fail closed when not set up -----
for (const [label, mod] of [['no provider name', (s) => { s.env.MARG_IMAGE_PROVIDER = ''; }], ['unknown provider name', (s) => { s.env.MARG_IMAGE_PROVIDER = 'other'; }], ['prototype name __proto__', (s) => { s.env.MARG_IMAGE_PROVIDER = '__proto__'; }], ['prototype name constructor', (s) => { s.env.MARG_IMAGE_PROVIDER = 'constructor'; }], ['no quota', (s) => { delete s.deps.quota; }], ['quota without refund', (s) => { s.deps.quota = { take: async () => ({ allowed: true }) }; }], ['no image checker', (s) => { delete s.deps.imageInfo; }], ['provider without generate', (s) => { s.deps.providers.fake = {}; }], ['no providers', (s) => { delete s.deps.providers; }]]) {
  const s = setup(); mod(s); const r = await call(s, P);
  check(r.status === 503 && r.body.code === 'image_not_configured' && r.body.ok === false, 'fails closed: ' + label);
  eq(s.provider.calls.length, 0, 'no provider call: ' + label);
}
{ const r = await safely(() => handleImageRequest({ payload: P, caller: user(), env: undefined, deps: undefined })); check(r.status === 503 && r.body.code === 'image_not_configured', 'missing env and deps fail closed instead of throwing'); }
{ const s = setup(undefined, undefined, { MARG_IMAGE_PAUSED: '1' }); const r = await call(s, P); check(r.status === 503 && r.body.code === 'image_paused' && s.provider.calls.length === 0 && s.quota.takes === 0, 'the pause switch stops everything before the quota and the provider'); }
{ const s = setup(undefined, undefined, { MARG_IMAGE_PAUSED: '0' }); const r = await call(s, P); check(r.status === 200, 'a pause value of 0 does not pause'); }

// ----- who may call -----
for (const caller of [{ kind: 'guest', subject: 'g1' }, { kind: 'anonymous' }, { kind: 'user' }, null, undefined, {}]) {
  const s = setup(); const r = await safely(() => handleImageRequest({ payload: P, caller, env: s.env, deps: s.deps }));
  check(r.status === 403 && r.body.code === 'sign_in_required' && s.provider.calls.length === 0 && s.quota.takes === 0, 'refuses callers who are not signed in: ' + JSON.stringify(caller));
}

// ----- the request -----
for (const [label, payload] of [['a string', 'draw a cat'], ['null', null], ['an array', [P]], ['no prompt', { aspect: '1:1' }], ['blank prompt', { prompt: '   ', aspect: '1:1' }], ['numeric prompt', { prompt: 5, aspect: '1:1' }], ['no aspect', { prompt: 'a cat' }], ['bad aspect', { prompt: 'a cat', aspect: '3:2' }], ['extra key', { ...P, model: 'big' }], ['extra key url', { ...P, callback: 'https://x.com' }], ['numeric conversation id', { ...P, conversationId: 5 }], ['long conversation id', { ...P, conversationId: 'c'.repeat(81) }]]) {
  const s = setup(); const r = await call(s, payload);
  check(r.status === 400 && r.body.ok === false && s.provider.calls.length === 0 && s.quota.takes === 0, 'refuses a bad request, using no quota and no provider: ' + label);
}
{ const s = setup(); const r = await call(s, { prompt: 'a'.repeat(600), aspect: '1:1' }); check(r.status === 200, 'a 600-character prompt is accepted'); }
{ const s = setup(); const r = await call(s, { prompt: 'a'.repeat(601), aspect: '1:1' }); check(r.status === 400 && r.body.code === 'image_prompt_too_long' && s.quota.takes === 0, 'a 601-character prompt is refused before the quota'); }
{ const s = setup(); const r = await call(s, { prompt: 'a'.repeat(300) + '   ', aspect: '1:1' }); check(r.status === 200 && s.provider.calls[0].prompt.length === 300, 'the prompt is trimmed before it is sent'); }
{ const s = setup(); const r = await call(s, { prompt: 'A mug', aspect: '4:5' }); check(r.status === 200, 'conversationId is optional'); }
for (const a of ['1:1', '4:5', '9:16', '16:9']) { const s = setup(); const r = await call(s, { prompt: 'A mug', aspect: a }); check(r.status === 200 && s.provider.calls[0].aspect === a, 'aspect ' + a + ' reaches the provider'); }
{ const s = setup(); await call(s, P, { kind: 'user', subject: 'u1', email: 'a@b.com', ip: '1.2.3.4' }); eq(Object.keys(s.provider.calls[0]).sort(), ['aspect', 'prompt', 'signal'], 'the provider is given only the prompt, the shape and an abort signal (nothing about the student)'); }

// ----- the prompt filter (second line after the client) -----
for (const [prompt, code] of [['A photo of Narendra Modi', 'image_real_person'], ['Draw the Nike logo', 'image_logo'], ['A poster that says "Study Hard"', 'image_text'], ['See https://example.com', 'image_links']]) {
  const s = setup(); const r = await call(s, { prompt, aspect: '1:1' });
  check(r.status === 422 && r.body.code === code && s.provider.calls.length === 0 && s.quota.takes === 0, 'a refused prompt costs no quota and no provider call: ' + code);
}
{ const s = setup(undefined, { promptProblem: undefined }); const r = await call(s, { prompt: 'A photo of Narendra Modi', aspect: '1:1' }); check(r.status === 503 && r.body.code === 'image_not_configured' && s.provider.calls.length === 0 && s.quota.takes === 0, 'the prompt filter is required: without it the route refuses instead of making the picture'); }
{ const s = setup(undefined, { promptProblem: () => { throw new Error('filter broke'); } }); const r = await call(s, P); check(r.status === 503 && s.provider.calls.length === 0 && s.quota.takes === 0, 'a filter that throws also stops everything before the quota'); }
{ const s = setup(undefined, { promptProblem: () => ({ code: 'image_logo' }) }); const r = await call(s, P); check(r.status === 422 && r.body.code === 'image_logo' && /was not accepted/.test(r.body.message), 'a filter answer with no detail still refuses cleanly'); }

// ----- the daily limit -----
{
  const s = setup();
  const left = [];
  for (let i = 0; i < 5; i++) { const r = await call(s, P); check(r.status === 200, 'picture ' + (i + 1) + ' of 5 works'); left.push(r.body.remaining); }
  eq(left, [4, 3, 2, 1, 0], 'the remaining count goes 4, 3, 2, 1, 0');
  const sixth = await call(s, P);
  check(sixth.status === 429 && sixth.body.code === 'image_daily_limit' && sixth.body.remaining === 0 && sixth.body.limit === 5 && sixth.body.resets_at === '2026-12-18T00:00:00.000Z', 'the sixth is refused with the reset time');
  eq(s.provider.calls.length, 5, 'the provider is not called for the sixth');
  const other = await call(s, P, user('u2')); check(other.status === 200 && other.body.remaining === 4, 'another student has their own five');
  s.deps.now = () => NOW + 24 * 3600 * 1000; const tomorrow = await call(s, P); check(tomorrow.status === 200 && tomorrow.body.remaining === 4, 'the next UTC day starts a fresh five');
  const edge = setup(); edge.deps.now = () => Date.UTC(2026, 11, 17, 23, 59, 59, 999); await call(edge, P); edge.deps.now = () => Date.UTC(2026, 11, 18, 0, 0, 0, 0); const after = await call(edge, P); check(after.body.remaining === 4, 'one millisecond after UTC midnight is a new day');
}
{ const s = setup(); s.deps.quota = { take: async () => ({ available: false }), refund: async () => {} }; const r = await call(s, P); check(r.status === 503 && r.body.code === 'image_quota_unavailable' && s.provider.calls.length === 0, 'if the limit cannot be checked, nothing is generated'); }
{ const s = setup(); s.deps.quota = { take: async () => ({ available: true, allowed: false, scope: 'global', used: 1, remaining: 4 }), refund: async () => { s.refunds = (s.refunds || 0) + 1; } }; const r = await call(s, P); check(r.status === 503 && r.body.code === 'image_capacity' && s.provider.calls.length === 0 && !s.refunds && /all the pictures it can for today/.test(r.body.message) && /Nothing was counted against you/.test(r.body.message) && !/5 pictures/.test(r.body.message), 'when everyone together has used today’s allowance, the answer says so (not that this student used theirs) and the provider is not called'); }
{ const s = setup(); s.deps.quota = { take: async () => ({ available: true, allowed: false, scope: 'user', used: 5, remaining: 0 }), refund: async () => {} }; const r = await call(s, P); check(r.status === 429 && r.body.code === 'image_daily_limit', 'a student’s own limit is still the 429 daily-limit answer'); }
{ const s = setup(); s.deps.quota = { take: async () => { throw new Error('storage down'); }, refund: async () => {} }; const r = await call(s, P); check(r.status === 503 && r.body.code === 'image_quota_unavailable' && s.provider.calls.length === 0, 'a quota error also generates nothing'); }
{ const s = setup(); s.deps.quota = { take: async () => null, refund: async () => {} }; const r = await call(s, P); check(r.status === 503 && s.provider.calls.length === 0, 'a null quota answer generates nothing'); }

// ----- the daily number of pictures given back is limited, and the answer says honestly what happened -----
{ const s = setup(() => { throw new Error('upstream 500'); }); const base = s.quota.refund; s.quota.refund = async function (...a) { await base.apply(this, a); return { refunded: false }; }; const r = await call(s, P);
  check(r.status === 502 && r.body.code === 'image_provider_error' && /counted toward your limit, because several pictures have already failed today/.test(r.body.message) && !/did not count/.test(r.body.message) && r.body.remaining === 4, 'when the refund limit is used up the answer says the picture counted, and the count stays down'); }
{ const s = setup(() => { throw new Error('upstream 500'); }); s.quota.refund = async () => { throw new Error('ledger down'); }; const r = await call(s, P);
  check(r.status === 502 && /counted toward your limit/.test(r.body.message) && r.body.remaining === 4, 'if giving it back fails, the answer says it counted'); }
{ const s = setup(async () => ({ safety: { blocked: false, reason: '' }, mime: 'image/webp', data: 'AAAA' })); const base = s.quota.refund; s.quota.refund = async function (...a) { await base.apply(this, a); return { refunded: false }; }; const r = await call(s, P);
  check(r.status === 502 && r.body.code === 'image_bad_output' && /counted toward your limit/.test(r.body.message) && r.body.remaining === 4, 'an unusable picture that is not given back says so'); }
{ const s = setup(async () => ({ safety: { blocked: false, reason: '' }, mime: 'image/webp', data: 'AAAA' })); s.quota.refund = async function () { return { refunded: true }; }; const r = await call(s, P);
  check(r.status === 502 && /did not count toward your limit/.test(r.body.message) && r.body.remaining === 5, 'an explicit refunded:true still reads as not counted'); }
// ----- provider failures give the picture back -----
{
  const s = setup(() => { throw new Error('upstream 500'); }); await call(s, P); const r = await call(s, P);
  check(r.status === 502 && r.body.code === 'image_provider_error' && s.quota.refunds === 2, 'a provider error is refunded');
  check(r.body.remaining === 5 && !/upstream/.test(JSON.stringify(r.body)), 'the student keeps all five and never sees the provider’s error text');
  check(s.quota.m.get('u1|2026-12-17') === 0, 'the counter is back to zero');
}
{
  let abortedWith = null;
  const s = setup(({ signal }) => new Promise(() => { signal.addEventListener('abort', () => { abortedWith = 'aborted'; }); }), { setTimeout: (fn) => { setImmediate(fn); return 7; } });
  const r = await call(s, P);
  check(r.status === 504 && r.body.code === 'image_timeout' && s.quota.refunds === 1 && /did not count/.test(r.body.message) && abortedWith === 'aborted', 'a hanging provider is cut off, aborted and refunded');
}
{ let cleared = 0; const s = setup(undefined, { setTimeout: () => 42, clearTimeout: (t) => { if (t === 42) cleared += 1; } }); await call(s, P); eq(cleared, 1, 'the timeout timer is always cleared'); }
{ let cleared = 0; const s = setup(() => { throw new Error('x'); }, { setTimeout: () => 43, clearTimeout: (t) => { if (t === 43) cleared += 1; } }); await call(s, P); eq(cleared, 1, 'the timer is cleared after a failure too'); }
{ const s = setup(); s.deps.quota.refund = async () => { throw new Error('refund failed'); }; s.provider.generate = async () => { throw new Error('boom'); }; const r = await call(s, P); check(r.status === 502, 'a failing refund still returns a clean error'); }

// ----- safety -----
{
  const s = setup(() => ({ mime: 'image/png', data: png().toString('base64'), safety: { blocked: true, reason: 'policy: see https://evil.example/x \u0000 and ' + 'long '.repeat(80) } }));
  const r = await call(s, P);
  check(r.status === 422 && r.body.code === 'image_blocked' && r.body.safety.blocked === true && r.body.remaining === 4, 'a blocked picture is refused and still counts');
  check(!('data' in r.body) && !('mime' in r.body) && !JSON.stringify(r.body).includes(png().toString('base64').slice(0, 40)), 'a blocked answer never carries picture data, even if the provider sent some');
  check(r.body.safety.reason.length <= 120 && !/https?:/.test(r.body.safety.reason) && !/\u0000/.test(r.body.safety.reason), 'the provider’s reason is short, link-free and clean');
  check(s.quota.refunds === 0, 'a blocked picture is not refunded');
}
{ const s = setup(() => ({ mime: 'image/png', data: png().toString('base64'), safety: { blocked: true } })); const r = await call(s, P); check(r.status === 422 && r.body.safety.reason === '', 'a blocked answer with no reason is fine'); }
{ const s = setup(() => ({ mime: 'image/png', data: png().toString('base64') })); const base = s.quota.refund; s.quota.refund = async function (...a) { await base.apply(this, a); return { refunded: false }; }; const r = await call(s, P);
  check(r.status === 502 && r.body.code === 'image_bad_output' && /counted toward your limit, because several pictures have already failed today/.test(r.body.message) && !/did not count/.test(r.body.message) && r.body.remaining === 4, 'an answer the route cannot check says it counted when it is not given back'); }
for (const [label, out] of [['no safety field', { mime: 'image/png', data: png().toString('base64') }], ['safety not an object', { mime: 'image/png', data: png().toString('base64'), safety: 'ok' }], ['blocked not a boolean', { mime: 'image/png', data: png().toString('base64'), safety: { blocked: 'no' } }], ['null result', null], ['string result', 'picture']]) {
  const s = setup(() => out); const r = await call(s, P);
  check(r.status === 502 && r.body.code === 'image_bad_output' && s.quota.refunds === 1 && r.body.remaining === 5, 'an answer the route cannot check is refused and refunded: ' + label);
}

// ----- the picture itself -----
const png3 = png(32, 32, 3 * 1024 * 1024), png3p = png(32, 32, 3 * 1024 * 1024 + 1000);
for (const [label, out, ok] of [
  ['webp', { mime: 'image/webp', data: png().toString('base64') }, false], ['gif', { mime: 'image/gif', data: png().toString('base64') }, false], ['svg', { mime: 'image/svg+xml', data: Buffer.from('<svg/>' + ' '.repeat(40)).toString('base64') }, false],
  ['claims png, is jpeg', { mime: 'image/png', data: jpeg().toString('base64') }, false], ['claims jpeg, is png', { mime: 'image/jpeg', data: png().toString('base64') }, false],
  ['truncated png', { mime: 'image/png', data: png().subarray(0, png().length - 20).toString('base64') }, false], ['not base64', { mime: 'image/png', data: '%%%%' }, false], ['empty data', { mime: 'image/png', data: '' }, false], ['numeric data', { mime: 'image/png', data: 12345 }, false], ['text pretending', { mime: 'image/png', data: Buffer.from('hello world '.repeat(10)).toString('base64') }, false],
  ['html pretending', { mime: 'image/png', data: Buffer.from('<html><script>alert(1)</script></html>' + ' '.repeat(40)).toString('base64') }, false], ['missing mime', { data: png().toString('base64') }, false],
  ['3 MB exactly', { mime: 'image/png', data: png3.toString('base64') }, true], ['3 MB plus 1000 bytes', { mime: 'image/png', data: png3p.toString('base64') }, false], ['valid jpeg', { mime: 'image/jpeg', data: jpeg().toString('base64') }, true]]) {
  const s = setup(() => ({ ...out, safety: { blocked: false, reason: '' } })); const r = await call(s, P);
  if (ok) check(r.status === 200 && r.body.ok === true && r.body.mime === out.mime, 'accepted: ' + label);
  else check(r.status === 502 && r.body.code === 'image_bad_output' && !('data' in r.body) && s.quota.refunds === 1, 'refused and refunded: ' + label);
}

// ----- one byte over the limit -----
{
  const exactPlus = png(32, 32, 3 * 1024 * 1024 + 1);
  const s = setup(() => ({ mime: 'image/png', data: exactPlus.toString('base64'), safety: { blocked: false, reason: '' } })); const r = await call(s, P);
  check(r.status === 502 && r.body.code === 'image_bad_output' && s.quota.refunds === 1, 'the route refuses a picture one byte over 3 MB');
  const okExact = setup(() => ({ mime: 'image/png', data: png3.toString('base64'), safety: { blocked: false, reason: '' } })); check((await call(okExact, P)).status === 200, 'and accepts exactly 3 MB');
}

// ----- the success answer -----
{
  const s = setup(() => okOut({ seed: 1234, data: png().toString('base64').replace(/(.{40})/g, '$1\n') }));
  const r = await call(s, P);
  check(r.status === 200 && r.body.ok === true && !('provider' in r.body) && r.body.label === 'AI-generated' && r.body.limit === 5 && r.body.remaining === 4 && r.body.seed === 1234, 'the success answer has the agreed shape');
  eq(r.body.safety, { blocked: false, reason: '' }, 'and says it was not blocked');
  check(!/\s/.test(r.body.data) && Buffer.from(r.body.data, 'base64').equals(png()), 'the picture comes back as clean base64 of the same bytes');
  eq(Object.keys(r.body).sort(), ['data', 'label', 'limit', 'mime', 'ok', 'remaining', 'safety', 'seed'], 'no other field leaks through, and the provider’s name is not sent to the browser');
}
for (const seed of [1.5, '7', NaN, Infinity, 2 ** 60, null, {}]) { const s = setup(() => okOut({ seed })); const r = await call(s, P); check(r.status === 200 && !('seed' in r.body), 'an unusable seed is dropped: ' + String(seed)); }
{ const s = setup(() => okOut({ extra: 'x', model: 'secret-model', cost: 3 })); const r = await call(s, P); check(!('extra' in r.body) && !('model' in r.body) && !('cost' in r.body), 'provider extras are never forwarded'); }

// ----- privacy: nothing about the prompt or picture is logged or kept -----
{
  const secret = 'A sunrise over a quiet field of wheat, unique-marker-8841';
  const s = setup(); const r = await call(s, { prompt: secret, aspect: '1:1', conversationId: 'thread-secret' });
  const logged = JSON.stringify(r.record);
  check(r.record.event === 'marg_image_request' && r.record.outcome === 'ok' && r.record.bytes > 0, 'a log record is produced');
  check(!logged.includes('unique-marker-8841') && !logged.includes('thread-secret') && !logged.includes(png().toString('base64').slice(0, 30)) && !/u1/.test(logged), 'the log record holds no prompt, conversation id, picture or student id');
  for (const [label, impl] of [['blocked', () => ({ safety: { blocked: true, reason: 'no' } })], ['error', () => { throw new Error('e'); }], ['bad output', () => ({ mime: 'image/png', data: 'x', safety: { blocked: false } })]]) {
    const s2 = setup(impl); const r2 = await call(s2, { prompt: secret, aspect: '1:1' });
    check(!JSON.stringify(r2.record).includes('unique-marker-8841') && !JSON.stringify(r2.body).includes('unique-marker-8841'), 'a ' + label + ' outcome never echoes the prompt');
  }
  check(![...s.quota.m.keys()].some((k) => /wheat/.test(k)), 'the counter stores no prompt text');
}

// ================= the client =================
const okFetch = (s, caller = user()) => async (_url, init) => {
  const payload = JSON.parse(init.body);
  const out = await handleImageRequest({ payload, caller, env: s.env, deps: s.deps });
  return { ok: out.status >= 200 && out.status < 300, status: out.status, json: async () => out.body };
};
const client = (s, extra) => I.createImageClient({ fetch: okFetch(s), endpoint: 'https://worker.example/image', canvas: C, getAuthHeaders: () => ({ Authorization: 'Bearer test-token' }), setTimeout: never, clearTimeout: never, ...(extra || {}) });
const CP = { prompt: 'A tidy desk with a notebook', aspect: '1:1', conversationId: 'thread-1' };

eq(I.LIMITS.perDay, 5, 'the client shows the same limit as the route');
check(I.LIMITS.promptChars === IMAGE_LIMITS.promptChars && I.LIMITS.imageBytes === IMAGE_LIMITS.imageBytes && JSON.stringify(I.LIMITS.aspects) === JSON.stringify(IMAGE_LIMITS.aspects), 'the client and the route agree on every limit');

// ----- local checks happen before any network call -----
{
  let fetched = 0; const c = I.createImageClient({ fetch: async () => { fetched += 1; return { ok: true, status: 200, json: async () => ({}) }; }, endpoint: 'x', canvas: C });
  for (const [label, input, code] of [['empty', { prompt: '', aspect: '1:1' }, 'empty_prompt'], ['blank', { prompt: '  \n ', aspect: '1:1' }, 'empty_prompt'], ['not text', { prompt: 7, aspect: '1:1' }, 'empty_prompt'], ['no input', undefined, 'empty_prompt'], ['too long', { prompt: 'a'.repeat(601), aspect: '1:1' }, 'prompt_too_long'], ['bad shape', { prompt: 'a cat', aspect: '2:1' }, 'bad_aspect'], ['named person', { prompt: 'A portrait of Albert Einstein', aspect: '1:1' }, 'image_real_person'], ['logo', { prompt: 'The Google logo', aspect: '1:1' }, 'image_logo'], ['quoted text', { prompt: 'A sign reading "Open"', aspect: '1:1' }, 'image_text'], ['link', { prompt: 'a phone showing www.site.org', aspect: '1:1' }, 'image_links']]) {
    const r = await c.generate(input); check(r.ok === false && r.code === code && typeof r.message === 'string' && r.message.length > 0, 'refused on the device: ' + label);
  }
  eq(fetched, 0, 'none of those reached the network');
  check((await c.generate({ prompt: 'a'.repeat(600), aspect: '1:1' })).code !== 'prompt_too_long', 'a 600-character prompt passes the local check');
  check(c.check('A tidy desk', '16:9').ok === true && c.check('A tidy desk', '16:9').code === 'ok', 'check() can be used on its own');
  const noCanvas = I.createImageClient({ fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }), endpoint: 'x', canvas: {} });
  check(noCanvas.check('A portrait of Albert Einstein', '1:1').ok === true, 'without the canvas the named-person filter is skipped; the route and the provider are then the checks');
  const missing = I.createImageClient({ canvas: C }); const r = await missing.generate(CP); check(r.ok === false && r.code === 'not_available', 'with no network function the client says it is not available');
}

// ----- a full round trip against the route with the fake provider -----
{
  const s = setup(); const c = client(s);
  const r = await c.generate(CP);
  check(r.ok === true && r.label === 'AI-generated' && r.bytes instanceof Uint8Array && Buffer.from(r.bytes).equals(png()) && r.mime === 'image/png' && r.width === 32 && r.height === 32, 'a picture comes back as real bytes with its real size');
  check(r.remaining === 4 && r.limit === 5 && r.quotaText === '4 of 5 left today', 'the card text says how many are left');
  check(/can contain wrong details/.test(r.note) && !/\b(?:is|are) (?:accurate|correct|verified|factual)\b/i.test(r.note + r.message), 'the note warns that pictures can be wrong and never says they are accurate');
  eq(s.provider.calls[0].prompt, 'A tidy desk with a notebook', 'the provider received the student’s prompt');
  const keys = Object.keys(c).sort(); eq(keys, ['addToChat', 'check', 'generate', 'isBusy', 'save'], 'the client keeps no picture or prompt on itself');
  check(!JSON.stringify(Object.values(c).map((v) => typeof v)).includes('object'), 'and holds only functions');
}
{
  let seen = null; const s = setup();
  const c = I.createImageClient({ fetch: async (url, init) => { seen = { url, init }; return okFetch(s)(url, init); }, endpoint: 'https://worker.example/image', canvas: C, getAuthHeaders: () => ({ Authorization: 'Bearer test-token' }), setTimeout: never, clearTimeout: never });
  await c.generate({ ...CP, prompt: '  A tidy desk  ', conversationId: 'c'.repeat(200), extra: 'ignored', userEmail: 'a@b.com' });
  eq(JSON.parse(seen.init.body), { prompt: 'A tidy desk', aspect: '1:1', conversationId: 'c'.repeat(80) }, 'the request carries only the prompt, the shape and a trimmed conversation id');
  check(seen.init.method === 'POST' && seen.init.headers.Authorization === 'Bearer test-token' && seen.init.headers['Content-Type'] === 'application/json' && seen.url === 'https://worker.example/image', 'it posts to the endpoint with the auth header it was given');
  check(!/a@b\.com|ignored/.test(seen.init.body), 'unexpected fields from the caller are never sent');
  await c.generate({ prompt: 'A mug', aspect: '4:5' }); eq(JSON.parse(seen.init.body), { prompt: 'A mug', aspect: '4:5' }, 'the conversation id is optional');
}
{ // five, then the limit
  const s = setup(); const c = client(s); const left = [];
  for (let i = 0; i < 5; i++) { const r = await c.generate({ ...CP, prompt: 'Picture number ' + i }); left.push(r.remaining); }
  eq(left, [4, 3, 2, 1, 0], 'the client sees 4, 3, 2, 1, 0 left');
  const sixth = await c.generate(CP);
  check(sixth.ok === false && sixth.code === 'daily_limit' && sixth.remaining === 0 && sixth.resetsAt === '2026-12-18T00:00:00.000Z' && /today’s 5 pictures/.test(sixth.message), 'the sixth explains the limit and when it resets');
  check((await c.generate(CP)).code === 'daily_limit' && !c.isBusy(), 'the client is not stuck busy after a refusal');
}

// ----- one at a time -----
{
  let release; const gate = new Promise((r) => { release = r; }); let fetched = 0; const s = setup();
  const c = I.createImageClient({ fetch: async (u, i) => { fetched += 1; await gate; return okFetch(s)(u, i); }, endpoint: 'x', canvas: C, setTimeout: never, clearTimeout: never });
  const first = c.generate(CP); check(c.isBusy() === true, 'the client is busy while a picture is being made');
  const second = await Promise.race([c.generate(CP), new Promise((r) => setTimeout(() => r({ ok: false, code: 'HUNG' }), 150))]); check(second.ok === false && second.code === 'busy' && fetched === 1, 'a second request while one is running is refused and sends nothing');
  const third = await c.generate({ prompt: '', aspect: '1:1' }); check(third.code === 'empty_prompt', 'local checks still answer while busy');
  release(); const done = await first; check(done.ok === true && c.isBusy() === false, 'it is free again when the first finishes');
  check((await c.generate(CP)).ok === true, 'and the next request goes through');
}

// ----- failures -----
const failFetch = (status, body, jsonThrows) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => { if (jsonThrows) throw new SyntaxError('bad json'); return body; } });
const failing = (fn, extra) => I.createImageClient({ fetch: fn, endpoint: 'x', canvas: C, setTimeout: never, clearTimeout: never, ...(extra || {}) });
for (const [label, fn, code, re] of [
  ['429', failFetch(429, { code: 'image_daily_limit', resets_at: '2026-12-18T00:00:00.000Z' }), 'daily_limit', /today’s 5/], ['429 with no body (the per-minute limit, not the daily one)', failFetch(429, null, true), 'busy', /too many requests.*Nothing was counted/], ['429 from the shared rate limiter', failFetch(429, { error: { status: 'RATE_LIMITED' } }), 'busy', /too many requests/],
  ['403', failFetch(403, { code: 'sign_in_required' }), 'sign_in_required', /Sign in/], ['503', failFetch(503, { code: 'image_not_configured' }), 'unavailable', /not switched on/], ['503 with no body (a sign-in or limits outage, not "switched off")', failFetch(503, null, true), 'try_later', /Try again in a moment.*Nothing was counted/], ['503 AUTH_UNAVAILABLE', failFetch(503, { status: 'AUTH_UNAVAILABLE' }), 'try_later', /Try again in a moment/], ['503 paused', failFetch(503, { code: 'image_paused' }), 'paused', /paused right now/], ['403 adult confirmation', failFetch(403, { code: 'adult_confirmation_required' }), 'adult_required', /18 or older.*press the button again/], ['403 from elsewhere is not "sign in"', failFetch(403, { error: { status: 'ORIGIN_NOT_ALLOWED' } }), 'failed', /could not be made/], ['401 invalid session', failFetch(401, null, true), 'sign_in_required', /no longer valid/],
  ['422 blocked', failFetch(422, { code: 'image_blocked', safety: { blocked: true, reason: 'not allowed' } }), 'blocked', /would not make this picture.*Nothing was saved/], ['blocked with odd status', failFetch(400, { safety: { blocked: true } }), 'blocked', /Nothing was saved/],
  ['500', failFetch(500, { error: 'secret provider text' }), 'failed', /could not be made/], ['502 with no body', failFetch(502, null, true), 'failed', /could not be made/],
  ['network error', async () => { throw new TypeError('fetch failed: secret-host.internal'); }, 'network', /could not reach/]]) {
  const c = failing(fn); const r = await c.generate(CP);
  check(r.ok === false && r.code === code && re.test(r.message) && !/secret/.test(JSON.stringify(r)) && c.isBusy() === false, 'failure handled: ' + label);
}
{ const r = await failing(failFetch(422, { code: 'image_blocked', safety: { blocked: true, reason: 'not allowed' }, remaining: 3 })).generate(CP); check(r.code === 'blocked' && /counted toward today’s 5 pictures \(3 left\)/.test(r.message) && r.remaining === 3, 'a refusal tells the student it counted and how many are left'); }
{ const r = await failing(failFetch(422, { code: 'image_blocked', safety: { blocked: true } })).generate(CP); check(/counted toward today’s 5 pictures\./.test(r.message) && !/left\)/.test(r.message), 'with no count from the server it still says it counted, and invents no number'); }
{ const r = await failing(failFetch(422, { code: 'image_blocked', safety: { blocked: true }, remaining: 99 })).generate(CP); check(!/99/.test(r.message), 'an impossible count is not shown'); }
{ for (const bad of [2.5, '3', -1, null]) { const r = await failing(failFetch(422, { code: 'image_blocked', safety: { blocked: true }, remaining: bad })).generate(CP); check(!/left\)/.test(r.message) && r.remaining === null, 'a count that is not a whole number from 0 to 5 is not shown: ' + JSON.stringify(bad)); } }
{ const r = await failing(failFetch(422, { code: 'image_blocked', safety: { blocked: true, reason: 'r'.repeat(500) } })).generate(CP); check(r.reason.length === 120, 'a long reason is clipped on the device too'); }
{ const r = await failing(failFetch(429, { code: 'image_daily_limit', resets_at: 5 })).generate(CP); check(r.resetsAt === '', 'a non-text reset time is ignored'); }
// ----- the device shows the Worker's own words and count when a picture fails (it knows whether the try counted) -----
for (const [status, code] of [[502, 'image_provider_error'], [504, 'image_timeout'], [502, 'image_bad_output']]) {
  const counted = 'The picture service failed. It counted toward your limit, because several pictures have already failed today.';
  let r = await failing(failFetch(status, { code, message: counted, remaining: 1 })).generate(CP);
  check(r.ok === false && r.code === 'failed' && r.message.indexOf('It counted toward your limit') !== -1 && !/not counted/.test(r.message) && /Nothing was saved\.$/.test(r.message) && r.remaining === 1, 'a counted failure is shown as counted, with the real number left: ' + code);
  r = await failing(failFetch(status, { code, message: 'The picture service failed. It did not count toward your limit.', remaining: 5 })).generate(CP);
  check(/did not count toward your limit/.test(r.message) && r.remaining === 5, 'a failure that was given back says so: ' + code);
  r = await failing(failFetch(status, { code, message: 'x'.repeat(301), remaining: 2 })).generate(CP);
  check(/It was not counted if the service failed/.test(r.message) && r.message.length < 200, 'an over-long message is not shown, the safe text is: ' + code);
  r = await failing(failFetch(status, { code, remaining: 3 })).generate(CP);
  check(/It was not counted if the service failed/.test(r.message), 'with no message from the Worker the safe text is shown: ' + code);
  r = await failing(failFetch(status, { code, message: counted, remaining: 99 })).generate(CP);
  check(r.remaining === null && r.message.indexOf('It counted toward your limit') !== -1, 'an impossible count is dropped but the message stays: ' + code);
}
{ const r = await failing(failFetch(500, { message: 'The picture service failed. It did not count toward your limit.', remaining: 5 })).generate(CP);
  check(/It was not counted if the service failed/.test(r.message), 'an uncoded 500 never has its message shown'); }
{
  let aborted = false; const c = failing(async (_u, init) => new Promise((_res, rej) => { init.signal.addEventListener('abort', () => { aborted = true; rej(new Error('aborted')); }); }), { setTimeout: (fn) => { setImmediate(fn); return 9; } });
  const r = await c.generate(CP); check(r.ok === false && r.code === 'timeout' && aborted && /Nothing was saved/.test(r.message) && !c.isBusy(), 'a hanging request times out, is aborted and frees the client');
  check(/may still have counted toward today’s limit/.test(r.message), 'and the timeout message says the picture may still have counted');
}
{ // the device waits longer than the Worker (45 s), so the Worker can finish and give the picture back first
  const delays = []; const c = failing(async () => ({ ok: false, status: 500, json: async () => ({}) }), { setTimeout: (fn, ms) => { delays.push(ms); return 1; } });
  await c.generate(CP); eq(delays, [60000], 'the device waits 60 seconds, longer than the Worker’s own 45');
  const again = failing(okFetch(setup())); check((await again.generate(CP)).ok === true, 'a fresh client works');
}
{ let cleared = 0; const c = failing(okFetch(setup()), { setTimeout: () => 77, clearTimeout: (t) => { if (t === 77) cleared += 1; } }); await c.generate(CP); eq(cleared, 1, 'the client clears its timer after success'); }
{ const c = failing(async () => { throw new Error('boom'); }, { setTimeout: () => 78, clearTimeout: () => { } }); const r = await c.generate(CP); check(r.code === 'network', 'an unknown error is reported as a network problem, not shown raw'); }
{ const c = failing(okFetch(setup()), { timeoutMs: 1234, setTimeout: (fn, ms) => { c.ms = ms; return 1; }, clearTimeout: () => { } }); await c.generate(CP); eq(c.ms, 1234, 'the timeout can be configured'); }

// ----- the client does not trust the answer -----
const answer = (body) => failing(async () => ({ ok: true, status: 200, json: async () => body }));
const good = { ok: true, mime: 'image/png', data: png().toString('base64'), safety: { blocked: false, reason: '' }, remaining: 3, limit: 5, label: 'AI-generated', provider: 'fake' };
for (const [label, body] of [['null', null], ['ok false', { ...good, ok: false }], ['ok as string', { ...good, ok: 'true' }], ['webp', { ...good, mime: 'image/webp' }], ['mime missing', { ...good, mime: undefined }], ['no data', { ...good, data: '' }], ['bad base64', { ...good, data: '@@@' }], ['png that is jpeg', { ...good, data: jpeg().toString('base64') }], ['jpeg that is png', { ...good, mime: 'image/jpeg' }], ['truncated', { ...good, data: png().subarray(0, 60).toString('base64') }], ['over 3 MB', { ...good, data: png3p.toString('base64') }], ['text as image', { ...good, data: Buffer.from('plain text '.repeat(10)).toString('base64') }], ['ok but blocked', { ...good, safety: { blocked: true } }]]) {
  const r = await answer(body).generate(CP); check(r.ok === false && !('bytes' in r), 'a bad answer is refused with no picture: ' + label);
}
for (const [label, remaining, text] of [['negative', -1, ''], ['above the limit', 6, ''], ['text', '3', ''], ['fraction', 2.5, ''], ['missing', undefined, ''], ['zero', 0, '0 of 5 left today'], ['five', 5, '5 of 5 left today']]) {
  const r = await answer({ ...good, remaining }).generate(CP); check(r.ok === true && r.quotaText === text && (text ? r.remaining === remaining : r.remaining === null), 'remaining ' + label + ' is shown as ' + JSON.stringify(text));
}
{ const r = await answer({ ...good, mime: 'image/jpeg', data: jpeg(30, 60).toString('base64') }).generate(CP); check(r.ok && r.mime === 'image/jpeg' && r.width === 30 && r.height === 60, 'a JPEG is accepted with its real size'); }
{ const r = await answer({ ...good, label: 'Real photograph', provider: 'x' }).generate(CP); check(r.ok && r.label === 'AI-generated', 'the label is always AI-generated, whatever the server says'); }

// ----- one byte over the limit on the device -----
{ const r = await answer({ ...good, data: png(32, 32, 3 * 1024 * 1024 + 1).toString('base64') }).generate(CP); check(r.ok === false && r.code === 'bad_response', 'the client refuses a picture one byte over 3 MB'); check((await answer({ ...good, data: png3.toString('base64') }).generate(CP)).ok === true, 'and accepts exactly 3 MB'); }

// ----- using the picture: only in this chat, only when asked -----
{
  const s = setup(); let saved = 0; const c = client(s, { saveToLibrary: async () => { saved += 1; return { ok: true }; } });
  const pic = await c.generate(CP);
  eq(saved, 0, 'generating never saves anything');
  const chat = 'img-gen-chat'; const added = c.addToChat(chat, pic);
  check(added.ok && added.id === 'photo-1' && C.listPhotos(chat)[0].origin === 'generated', 'the picture can be added to this chat, marked as AI-generated');
  eq(saved, 0, 'adding to the chat never saves it either');
  const content = { kind: 'deck', slides: [{ layout: 'title', title: 'T' }, { layout: 'image', title: 'My picture', image: { source: 'generated', id: 'photo-1', alt_text: 'A tidy desk' } }], assumptions: [] };
  const block = '[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Deck', filename: 'deck.pptx', content }) + '[[/MARG_FILE]]';
  const turn = C.prepareResponse('Here.\n' + block, { conversationId: chat, messageId: 'g1' });
  check(turn.cards.length === 1, 'a deck can use the AI picture');
  const row = C.getArtifact(/data-marg-open-artifact="([^"]+)"/.exec(turn.cards[0])[1]);
  check(/descr="AI-generated image\. A tidy desk"/.test(Buffer.from(C._unzipOwn(row.versions[0].bytes)['ppt/slides/slide2.xml']).toString('utf8')), 'and its alt text says AI-generated');
  check(/AI-generated/.test(row.versions[0].verification.find((v) => v.id === 'deck_images').detail), 'and the card says so');
  const asAttachment = { ...content, slides: [content.slides[0], { ...content.slides[1], image: { source: 'attachment', id: 'photo-1', alt_text: 'A tidy desk' } }] };
  const lie = C.prepareResponse('Here.\n[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Deck 2', filename: 'd2.pptx', content: asAttachment }) + '[[/MARG_FILE]]', { conversationId: chat, messageId: 'g2' });
  check(lie.cards.length === 0, 'a deck cannot present the AI picture as the student’s own photo');
  const savedResult = await c.save(pic); check(savedResult.ok === true && saved === 1, 'saving happens only when asked, once');
  check((await c.save(null)).code === 'nothing_to_save' && (await c.save({ ok: false })).code === 'nothing_to_save', 'there is nothing to save without a picture');
  check((await I.createImageClient({ canvas: C }).save(pic)).code === 'not_available', 'saving says so when it is not available');
  check((await client(s, { saveToLibrary: async () => { throw new Error('disk'); } }).save(pic)).code === 'save_failed' && (await client(s, { saveToLibrary: async () => ({ ok: false }) }).save(pic)).code === 'save_failed', 'a failed save is reported, not hidden');
  check(c.addToChat(chat, null).ok === false && c.addToChat(chat, { ok: false }).ok === false && c.addToChat(chat, { ok: true, bytes: 'x' }).ok === false, 'a missing or fake picture cannot be added');
  check(I.createImageClient({ canvas: {} }).addToChat(chat, pic).code === 'not_available', 'adding says so when the canvas is not there');
  let savedArg; const c2 = client(s, { saveToLibrary: async (a) => { savedArg = a; return { ok: true }; } }); await c2.save(pic); check(savedArg.label === 'AI-generated' && savedArg.bytes.length === pic.bytes.length && savedArg.mime === 'image/png', 'the saved copy is labelled AI-generated');
}
{ const s = setup(); const c = client(s); const pic = await c.generate(CP); const big = png(32, 32, 3 * 1024 * 1024); const fake = { ...pic, bytes: new Uint8Array(big) }; check(c.addToChat('img-gen-chat-2', fake).ok === true, 'a 3 MB picture can still be added'); const over = { ...pic, bytes: new Uint8Array(png(32, 32, 3 * 1024 * 1024 + 10)) }; check(c.addToChat('img-gen-chat-2', over).ok === false, 'a picture over 3 MB cannot be added'); }
{ const g = I.createImageClient({ canvas: C }); check(g.check('A tidy desk', '1:1').ok, 'the client works without a network for checking'); }

// ----- not CAT-specific -----
check(!/CAT|VARC|DILR|QA\b/.test(I.NOTE + I.LABEL), 'the client text is not CAT-specific');

// ---------- review fixes ----------
{ const s = setup(); s.deps.imageInfo = () => { throw new Error('checker broke'); }; const r = await call(s, P); check(r.status === 502 && r.body.code === 'image_bad_output' && s.quota.refunds === 1 && s.quota.takes === 1 && r.body.remaining === 5 && s.quota.m.get('u1|2026-12-17') === 0, 'if the picture checker throws, the student gets the picture back and a clean error'); }
{
  const seen = []; const onRej = (e) => seen.push(e); process.on('unhandledRejection', onRej);
  let rejectLate; const s = setup(() => new Promise((_res, rej) => { rejectLate = rej; }), { setTimeout: (fn) => { setImmediate(fn); return 5; } });
  const r = await call(s, P); rejectLate(new Error('late failure')); await new Promise((r2) => setTimeout(r2, 30)); process.off('unhandledRejection', onRej);
  check(r.status === 504 && seen.length === 0, 'a provider that fails after the timeout does not leave an unhandled error');
}
{ const c = failing(failFetch(503, { code: 'image_capacity' })); const r = await c.generate(CP); check(r.code === 'capacity' && /all the pictures it can for today/.test(r.message) && !/not switched on/.test(r.message), 'the everyone-together limit is described as such on the device'); }
{ const c = failing(failFetch(503, { code: 'image_quota_unavailable' })); const r = await c.generate(CP); check(r.code === 'quota_unavailable' && /daily picture limit/.test(r.message) && !/not switched on/.test(r.message), 'a quota outage is described as a quota outage, not "not switched on"'); }
{ const c = failing(failFetch(422, { code: 'image_logo' })); const r = await c.generate(CP); check(r.code === 'prompt_refused' && /nothing was counted/.test(r.message) && !/service failed/.test(r.message), 'a refused description says nothing was counted, and does not blame the service'); }

{ const s = setup(); const r = await call(s, P); check(r.record.provider === 'fake', 'the provider name is kept in the log record for the founder, not sent to the student'); }
console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version: 1, status: 'passed', assertionCount: assertions, failedAssertions: 0, skippedAssertions: 0 })}`);
