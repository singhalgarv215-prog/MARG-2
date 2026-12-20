// Tests for the in-chat "Make picture" buttons: the card, the click, the picture maker and the Worker headers.
// No network, no real browser: a small fake DOM and a fake fetch are used. A real browser or phone has not been used.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('./marg-canvas.js');
const I = require('./marg-image.js');
let assertions = 0;
const check = (v, m) => { assertions += 1; assert.ok(v, m); };
const eq = (a, b, m) => { assertions += 1; assert.deepEqual(a, b, m); };

const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const png = () => { const ih = Buffer.alloc(13); ih.writeUInt32BE(32, 0); ih.writeUInt32BE(20, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.alloc((32 * 3 + 1) * 20, 7))), chunk('IEND', Buffer.alloc(0))]); };
const PNG_B64 = png().toString('base64');

// ---------- a small fake DOM ----------
class Node {
  constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this._text = ''; this.disabled = false; this.parentNode = null; }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  click() { (this.listeners.click || []).forEach((fn) => fn({ target: this })); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  all() { return [this].concat(...this.children.map((c) => c.all())); }
  byClass(name) { return this.all().filter((n) => (' ' + n.className + ' ').indexOf(' ' + name + ' ') !== -1); }
}
const doc = { createElement: (tag) => new Node(tag) };

// ---------- the card ----------
const ITEMS = [
  { purpose: 'Cover image', prompt: 'A tidy desk with an open notebook and a small timer in soft morning light', alt_text: 'A desk with a notebook and a timer', aspect: '16:9', style_notes: 'Warm, flat illustration' },
  { purpose: 'Slide 3', prompt: 'Two students comparing notes at a library table, seen from above', alt_text: 'Two students at a library table', aspect: '1:1' }
];
const block = (content) => '[[MARG_FILE]]' + JSON.stringify({ format: 'docx', title: 'Pictures', filename: 'pictures.docx', content }) + '[[/MARG_FILE]]';
const briefOf = (items, title) => ({ kind: 'imagebrief', title: title || 'Study deck pictures', items, assumptions: ['You will check each picture yourself'] });
C.configure({ getOwnerId: () => 'student-ui', makePicture: undefined });
let conv = 0;
const cardsFor = (content) => C.prepareResponse('Here you go.\n' + block(content), { conversationId: 'conv-ui-' + (conv += 1) });

let off = cardsFor(briefOf(ITEMS));
eq(off.cards.length, 1, 'one card');
check(!/Make picture|data-marg-make-picture|marg-picture/.test(off.cards[0]), 'with picture making off, the card has no picture button at all');

const calls = [];
C.configure({ makePicture: (args) => { calls.push(args); } });
let on = cardsFor(briefOf(ITEMS));
const html = on.cards[0];
eq((html.match(/class="marg-make-picture"/g) || []).length, 2, 'one button per image');
check(/Make picture 1 · Cover image/.test(html) && /Make picture 2 · Slide 3/.test(html), 'each button says which image it makes');
check(/aria-label="Make picture 1 of 2: Cover image"/.test(html), 'each button has an accessible name');
eq((html.match(/class="marg-picture-slot"/g) || []).length, 2, 'one slot per image for the result');
check(html.indexOf('</article>') > html.indexOf('marg-picture-tools'), 'the buttons are inside the card');
check(/data-marg-open-artifact/.test(html), 'the normal Open button is still there');
{
  const hostile = briefOf([{ ...ITEMS[1], purpose: '<img src=x onerror=alert(1)>' }]);
  const h = cardsFor(hostile).cards[0];
  check(h.indexOf('<img') === -1 && /&lt;img/.test(h), 'a purpose containing HTML is escaped in the button');
}
{
  const doc2 = C.prepareResponse('A file.\n[[MARG_FILE]]' + JSON.stringify({ format: 'txt', title: 'Notes', filename: 'notes.txt', content: { kind: 'text', text: 'hello', format: 'txt' } }) + '[[/MARG_FILE]]', { conversationId: 'conv-ui-doc' });
  check(doc2.cards.length === 1 && !/Make picture|marg-picture/.test(doc2.cards[0]), 'a card that is not an image brief never gets a picture button');
}

// ---------- what the model is told ----------
{
  C.configure({ makePicture: undefined });
  const without = C.promptContract('make an image prompt for my study deck cover', { conversationId: 'conv-contract-off' });
  check(/IMAGE BRIEF/.test(without) && !/Make picture/.test(without), 'with picture making off the model is not told about a button');
  C.configure({ makePicture: (args) => { calls.push(args); } });
  const onAgain = C.promptContract('make an image prompt for my study deck cover', { conversationId: 'conv-contract-on2' });
  check(/IMAGE BRIEF/.test(onAgain) && /"Make picture" button appears under the brief card/.test(onAgain), 'with it on the model is told the button exists');
  check(/Never say you made, drew or generated a picture yourself/.test(onAgain) && /AI pictures can contain wrong details/.test(onAgain), 'and not to claim it made the picture or that it is accurate');
}

// ---------- natural picture requests get the card while picture making is on ----------
{
  const yes = ['generate an image of a flower', 'make me a picture of a flower', 'create an illustration of a sunset', 'I want an AI picture of a desk', 'draw a picture of a cat', 'can you generate an image of a lever for my notes', 'give me a nice simple picture of a library', 'Make a realistic image about exam stress', 'show me an illustration of a plant cell', 'make a picture for my deck'];
  const no = ['what is a picture of a flower', 'explain how to draw a picture of a cat', 'draw a conclusion from the picture of the graph', 'can you make images?', 'generate image', 'create a deck with an image of a flower on each slide', 'describe a picture of a beach', 'write an essay about an image of a flower', 'make the picture bigger', 'make notes on the picture of the cell', 'give me feedback on the picture of my desk setup', 'how do I make a picture of a flower in Photoshop'];
  C.configure({ makePicture: undefined });
  for (const m of yes) check(C.shouldOfferImageContract(m) === false, 'with picture making off, a plain request is left alone: ' + m);
  C.configure({ makePicture: (a) => calls.push(a) });
  yes.forEach((m, i) => { const p = C.promptContract(m, { conversationId: 'c-natural-' + i }); check(C.shouldOfferImageContract(m) === true && /"kind":"imagebrief"/.test(p), 'with picture making on, this gets the picture card: ' + m); });
  no.forEach((m, i) => { check(C.shouldOfferImageContract(m) === false, 'with picture making on, this is not a picture request: ' + m); });
  const p = C.promptContract('generate an image of a flower', { conversationId: 'c-natural-wording' });
  check(/You cannot make a picture yourself/.test(p) && !/No picture is generated/.test(p) && /"Make picture" button appears/.test(p), 'the model is told it cannot draw but a button exists');
  C.configure({ makePicture: undefined });
  check(/No picture is generated/.test(C.promptContract('give me an image prompt for a flower', { conversationId: 'c-natural-off' })), 'with it off the original wording is unchanged');
C.configure({ makePicture: (args) => { calls.push(args); } });
}

// ---------- the click ----------
const idMatch = /data-marg-make-picture="([^"]+)" data-marg-picture-index="(\d+)"/.exec(html);
const artifactId = idMatch[1];
const slots = [new Node('div'), new Node('div')];
const card = { querySelector: (sel) => { const m = /data-marg-picture-slot="(\d+)"/.exec(sel); return m ? slots[Number(m[1])] : null; } };
const buttonFor = (index, id) => ({ getAttribute: (k) => (k === 'data-marg-make-picture' ? (id || artifactId) : k === 'data-marg-picture-index' ? String(index) : null), closest: (sel) => (sel === '.marg-file-card' ? card : null) });
let listener = null;
C.bind({ addEventListener: (type, fn) => { if (type === 'click') listener = fn; } });
check(typeof listener === 'function', 'the card listener is installed');
const clickOn = (button) => listener({ target: { closest: (sel) => (sel === '[data-marg-make-picture]' ? button : null) } });
calls.length = 0; clickOn(buttonFor(0));
eq(calls.length, 1, 'clicking Make picture asks the app to make one picture');
eq([calls[0].aspect, calls[0].alt, calls[0].slot === slots[0]], ['16:9', 'A desk with a notebook and a timer', true], 'it passes that image’s shape, alt text and its own slot');
eq(calls[0].prompt, ITEMS[0].prompt + ' Style: Warm, flat illustration', 'style notes are added to the description when they fit');
check(/^conv-ui-/.test(calls[0].conversationId), 'it passes the chat the brief came from');
calls.length = 0; clickOn(buttonFor(1));
eq([calls[0].prompt, calls[0].aspect], [ITEMS[1].prompt, '1:1'], 'an image with no style notes sends just its description');
calls.length = 0; clickOn(buttonFor(5)); clickOn(buttonFor(-1)); clickOn(buttonFor('x')); clickOn(buttonFor(0, 'not-an-artifact'));
eq(calls.length, 0, 'a bad number or an unknown card makes nothing');
check(/can no longer be made from here\. Ask Marg for the image description again\./.test(slots[0].textContent), 'and a card that can no longer be served says so in its own slot');
slots[0].textContent = '';
C.configure({ getOwnerId: () => 'someone-else' });
calls.length = 0; clickOn(buttonFor(0));
eq(calls.length, 0, 'another account cannot make a picture from this student’s brief');
C.configure({ getOwnerId: () => 'student-ui' });
{
  const longStyle = cardsFor(briefOf([{ ...ITEMS[0], style_notes: 'x'.repeat(180), prompt: 'p'.repeat(500) }]));
  const m = /data-marg-make-picture="([^"]+)"/.exec(longStyle.cards[0]);
  calls.length = 0; clickOn(buttonFor(0, m[1]));
  eq(calls[0] && calls[0].prompt, 'p'.repeat(500), 'when description plus style would pass 600 characters, only the description is sent');
}
C.configure({ makePicture: undefined });
calls.length = 0; clickOn(buttonFor(0));
eq(calls.length, 0, 'with picture making off, the click does nothing');

// ---------- the Worker headers ----------
{
  const seen = [];
  const wf = I.createWorkerFetch({ fetch: async (url, init) => { seen.push({ url, init }); return { ok: true }; }, getToken: () => 'tok-1', getClientId: () => 'c'.repeat(200), getAdult: async () => 'v1.adult.proof' });
  await wf('https://w.test/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const h = seen[0].init.headers;
  eq([h.Authorization, h['X-Marg-Adult-Confirmed'], h['Content-Type'], h['X-Marg-Client-Id'].length], ['Bearer tok-1', 'v1.adult.proof', 'application/json', 120], 'sign-in, adult proof and client id are added, the client id is clipped, the content type is kept');
  eq([seen[0].url, seen[0].init.method, seen[0].init.body], ['https://w.test/image', 'POST', '{}'], 'the request itself is passed through unchanged');
  const bare = I.createWorkerFetch({ fetch: async (url, init) => { seen.push({ url, init }); return { ok: true }; } });
  await bare('https://w.test/image', { method: 'POST' });
  check(!('Authorization' in seen[1].init.headers) && !('X-Marg-Adult-Confirmed' in seen[1].init.headers), 'nothing is invented when there is no token or proof');
}

// ---------- the picture maker ----------
const okFetch = (hits) => async () => { hits.push(1); return { ok: true, status: 200, json: async () => ({ ok: true, mime: 'image/png', data: PNG_B64, label: 'AI-generated', safety: { blocked: false, reason: '' }, remaining: 4, limit: 5 }) }; };
const failFetch = (status, body) => async () => ({ ok: false, status, json: async () => body });
function maker(fetchFn, extra) {
  const log = { urls: [], revoked: [], downloads: [] };
  const client = I.createImageClient(Object.assign({ endpoint: 'https://w.test/image', fetch: fetchFn, canvas: C }, extra && extra.client || {}));
  const m = I.createPictureMaker(Object.assign({ client, document: doc, makeUrl: (bytes, mime) => { const u = 'blob:fake-' + (log.urls.length + 1) + ':' + mime + ':' + bytes.length; log.urls.push(u); return u; }, revokeUrl: (u) => log.revoked.push(u), download: (u, name) => log.downloads.push([u, name]) }, extra && extra.maker || {}));
  return { m, log, client };
}
{
  const hits = []; const saves = []; const { m, log, client } = maker(okFetch(hits), { maker: { saveToLibrary: (p) => saves.push(p) }, client: { saveToLibrary: (p) => saves.push(p) } });
  const slot = new Node('div'); const trigger = new Node('button');
  const pending = m.make({ prompt: 'a tidy desk with a notebook', aspect: '1:1', alt: 'A desk with a notebook', conversationId: 'conv-pm', slot, button: trigger });
  check(trigger.disabled === true, 'the button is disabled while the picture is being made');
  check(/Making your picture\. This can take up to 60 seconds and uses one of your 5 pictures a day\./.test(slot.textContent), 'the student is told it takes time and uses one of 5');
  eq(slot.children[0].getAttribute('role'), 'status', 'progress is announced politely');
  const r = await pending;
  eq([r.ok, hits.length, trigger.disabled], [true, 1, false], 'one request was made and the button is back');
  eq(saves.length, 0, 'nothing is saved to the library when a picture is made');
  const img = slot.all().find((n) => n.tagName === 'img');
  check(img && /^blob:fake-1:image\/png:/.test(img.getAttribute('src')), 'the picture is shown from the bytes');
  eq(img.getAttribute('alt'), 'AI-generated: A desk with a notebook', 'its alt text says it is AI-generated and uses the brief’s alt text');
  eq([img.getAttribute('width'), img.getAttribute('height')], ['32', '20'], 'its real size is set so the page does not jump');
  const text = slot.textContent;
  check(/AI-generated/.test(text) && /AI pictures can contain wrong details\. Check before you use one\./.test(text) && /4 of 5 left today\./.test(text), 'it is labelled, carries the accuracy note and says how many are left');
  const actions = slot.byClass('marg-picture-action');
  eq(actions.map((a) => a.textContent), ['Download', 'Use in a deck'], 'two actions: download and use in a deck. Nothing is saved on its own');
  eq(actions.map((a) => a.getAttribute('aria-label')), ['Download this picture', 'Use this picture in a deck in this chat'], 'both have accessible names');
  actions[0].click();
  eq(log.downloads, [[log.urls[0], 'marg-picture.png']], 'Download hands the picture and a file name to the browser');
  const photosBefore = (C.listPhotos ? C.listPhotos('conv-pm') : []).length;
  actions[1].click();
  eq(saves.length, 0, 'not even after Download or Use in a deck: saving is a separate choice');
  check(/Added to this chat as an AI-generated picture\. Ask Marg to put it on a slide\./.test(slot.textContent), 'Use in a deck confirms what happened');
  const photosAfter = C.listPhotos ? C.listPhotos('conv-pm') : [];
  eq(photosAfter.length, photosBefore + 1, 'the picture is now one of this chat’s photos');
  eq(photosAfter[photosAfter.length - 1].origin, 'generated', 'and it is marked as generated, not as the student’s own photo');
  actions[1].click();
  eq(slot.byClass('marg-picture-status').length, 1, 'pressing it again updates the same note and does not stack notes');
  const second = await m.make({ prompt: 'a tidy desk with a notebook', aspect: '1:1', alt: 'x', conversationId: 'conv-pm', slot, button: trigger });
  eq([second.ok, log.revoked], [true, ['blob:fake-1:image/png:' + png().length]], 'making another picture in the same slot frees the previous picture');
  check(slot.all().filter((n) => n.tagName === 'img').length === 1, 'and only one picture is shown');
  m.clear(slot); eq([slot.children.length, log.revoked.length], [0, 2], 'clearing a slot frees its picture too');
}
{ // two pictures alive at once: making or failing one must not break the other
  const hits = []; const { m, log } = maker(okFetch(hits)); const slotA = new Node('div'), slotB = new Node('div');
  await m.make({ prompt: 'a tidy desk', aspect: '1:1', alt: 'A', conversationId: 'c', slot: slotA });
  await m.make({ prompt: 'a lamp on a table', aspect: '1:1', alt: 'B', conversationId: 'c', slot: slotB });
  eq(log.revoked, [], 'making a second picture in another slot frees nothing');
  const imgA = slotA.all().find((n) => n.tagName === 'img'), imgB = slotB.all().find((n) => n.tagName === 'img');
  check(imgA && imgB && imgA.getAttribute('src') !== imgB.getAttribute('src') && log.revoked.indexOf(imgA.getAttribute('src')) === -1, 'both pictures still point at live addresses');
  const busyFail = maker(failFetch(500, null)); const slotC = new Node('div');
  await busyFail.m.make({ prompt: 'a tidy desk', aspect: '1:1', alt: 'x', conversationId: 'c', slot: slotC });
  await m.make({ prompt: 'a poster with text reading "Hello class"', aspect: '1:1', alt: 'x', conversationId: 'c', slot: slotB });
  check(log.revoked.length === 0 || log.revoked.every((u) => u !== imgA.getAttribute('src')), 'a refused or failed attempt in one slot never frees another slot’s picture');
  await m.make({ prompt: 'a lamp on a table', aspect: '1:1', alt: 'B2', conversationId: 'c', slot: slotB });
  eq(log.revoked.length >= 1 && log.revoked.every((u) => u !== imgA.getAttribute('src')), true, 'replacing slot B frees only slot B’s old picture');
  m.clear(slotA); check(log.revoked.indexOf(imgA.getAttribute('src')) !== -1, 'clearing slot A frees slot A’s picture');
}
{
  const { m, log } = maker(failFetch(422, { ok: false, code: 'image_blocked', safety: { blocked: true, reason: 'SAFETY' } }));
  const slot = new Node('div'); const trigger = new Node('button');
  const r = await m.make({ prompt: 'a tidy desk', aspect: '1:1', alt: 'x', conversationId: 'c', slot, button: trigger });
  eq([r.ok, r.code, trigger.disabled], [false, 'blocked', false], 'a refusal is reported and the button is usable again');
  check(/would not make this picture/.test(slot.textContent) && slot.all().every((n) => n.tagName !== 'img'), 'the student is told, and no picture is shown');
  eq(slot.children[0].getAttribute('role'), 'alert', 'a failure is announced as an alert');
  eq(log.urls.length, 0, 'no picture address was made');
}
for (const [status, body, code, re] of [[429, { code: 'image_daily_limit', resets_at: 'x' }, 'daily_limit', /today’s 5 pictures/], [503, { code: 'image_capacity' }, 'capacity', /all the pictures it can for today/], [503, { code: 'image_not_configured' }, 'unavailable', /not switched on/], [403, { code: 'sign_in_required' }, 'sign_in_required', /Sign in/], [500, null, 'failed', /could not be made/]]) {
  const { m } = maker(failFetch(status, body)); const slot = new Node('div');
  const r = await m.make({ prompt: 'a tidy desk', aspect: '1:1', alt: 'x', conversationId: 'c', slot });
  check(r.code === code && re.test(slot.textContent), 'failure ' + status + ' is explained in plain words: ' + code);
}
{
  const { m } = maker(async () => { throw new Error('offline'); }); const slot = new Node('div');
  const r = await m.make({ prompt: 'a tidy desk', aspect: '1:1', alt: 'x', conversationId: 'c', slot });
  eq(r.code, 'network', 'a network failure is explained'); check(/could not reach the picture service/.test(slot.textContent), 'in plain words');
}
{
  let generates = 0;
  const { m } = maker(okFetch([]), { maker: { preflight: () => ({ ok: false, code: 'sign_in_required', message: 'Sign in to make pictures.' }), client: null } });
  const hits = []; const guarded = maker(okFetch(hits), { maker: { preflight: () => ({ ok: false, code: 'sign_in_required', message: 'Sign in to make pictures.' }) } });
  const slot = new Node('div'); const trigger = new Node('button');
  const r = await guarded.m.make({ prompt: 'a tidy desk', aspect: '1:1', alt: 'x', conversationId: 'c', slot, button: trigger });
  eq([r.ok, r.code, hits.length, trigger.disabled], [false, 'sign_in_required', 0, false], 'a guest is stopped before any request is made');
  eq(slot.textContent, 'Sign in to make pictures.', 'and told why');
  generates += 1; check(generates === 1 && m, 'the maker without a client is built');
  const none = I.createPictureMaker({ document: doc }); const r2 = await none.make({ slot: new Node('div') });
  eq(r2.code, 'not_available', 'a maker with no client refuses cleanly');
  const r3 = await guarded.m.make({}); eq(r3.code, 'not_available', 'a call with no slot refuses cleanly');
}
{
  const hits = []; const { m } = maker(okFetch(hits)); const slot = new Node('div');
  const first = m.make({ prompt: 'a tidy desk', aspect: '1:1', alt: 'x', conversationId: 'c', slot });
  const slot2 = new Node('div'); const second = await m.make({ prompt: 'a lamp on a table', aspect: '1:1', alt: 'y', conversationId: 'c', slot: slot2 });
  eq(second.code, 'busy', 'a second picture while one is being made is refused');
  check(/already being made/.test(slot2.textContent), 'with a plain explanation');
  await first; eq(hits.length, 1, 'only one request was sent');
}
{
  const hits = []; const { m } = maker(okFetch(hits)); const slot = new Node('div');
  const r = await m.make({ prompt: 'a poster with text reading "Hello class"', aspect: '1:1', alt: 'x', conversationId: 'c', slot });
  eq([r.ok, hits.length], [false, 0], 'a description the filter refuses is stopped on the device, with no request');
}

// ---------- the app's own glue code, run for real with stand-ins for the page ----------
{
  const appText = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
  const start = appText.indexOf('var MARG_IMAGES_ENABLED = false;'), end = appText.indexOf('function renderMentorStructuredText(text) {');
  check(start > 0 && end > start, 'the picture glue code is found in the app');
  const glue = appText.slice(start, end);
  function app(opts) {
    const sent = []; const shown = [];
    const win = { MargImage: I, MargCanvas: C, MargAdultGate: opts.gate === false ? null : {}, fetch: async (url, init) => { sent.push({ url, init }); return { ok: true, status: 200, json: async () => ({ ok: true, mime: 'image/png', data: PNG_B64, remaining: 3, limit: 5, safety: { blocked: false } }) }; } };
    const factory = new Function('window', 'document', 'WORKER_URL', 'SUPABASE_TOKEN', 'getAcquisitionVisitorId', 'margAdultAccessGranted', 'margEnsureAdultWorkerAssertion', 'showMargAdultGate', glue + '\nreturn { margMakePicture, margGetPictureMaker };');
    const api = factory(win, Object.assign({ body: { appendChild() {} } }, doc), opts.worker || 'https://worker.test/', opts.token, () => 'visitor-1', opts.adult, async () => 'v1.proof.abc', () => shown.push(1));
    return { api, sent, shown };
  }
  const args = (slot) => ({ prompt: 'a tidy desk with a notebook', aspect: '1:1', alt: 'A desk', conversationId: 'conv-app', slot, button: new Node('button') });
  let a = app({ token: '', adult: true }); let slot = new Node('div');
  let r = await a.api.margMakePicture(args(slot));
  eq([r.code, a.sent.length, slot.textContent], ['sign_in_required', 0, 'Sign in to make pictures.'], 'a guest is stopped before any request');
  a = app({ token: 'tok', adult: false }); slot = new Node('div');
  r = await a.api.margMakePicture(args(slot));
  eq([r.code, a.sent.length, a.shown.length], ['adult_confirmation_required', 0, 1], 'without the adult confirmation the gate is shown and no request is made');
  check(/Confirm that you are 18 or older, then press the button again\./.test(slot.textContent), 'and the student is told what to do');
  a = app({ token: 'tok', adult: true }); slot = new Node('div');
  r = await a.api.margMakePicture(args(slot));
  eq([r.ok, a.sent.length, a.sent[0] && a.sent[0].url], [true, 1, 'https://worker.test/image'], 'a signed-in, confirmed student makes one request to the Worker’s /image address');
  const sentHeaders = a.sent[0].init.headers;
  eq([sentHeaders.Authorization, sentHeaders['X-Marg-Adult-Confirmed'], sentHeaders['X-Marg-Client-Id'], sentHeaders['Content-Type']], ['Bearer tok', 'v1.proof.abc', 'visitor-1', 'application/json'], 'with sign-in, adult proof and client id');
  eq(JSON.parse(a.sent[0].init.body), { prompt: 'a tidy desk with a notebook', aspect: '1:1', conversationId: 'conv-app' }, 'and only the description, shape and chat id in the body');
  a = app({ token: 'tok', adult: false, gate: false }); slot = new Node('div');
  r = await a.api.margMakePicture(args(slot));
  eq([r.ok, a.shown.length], [true, 0], 'where there is no adult gate on the page (local development) it is not demanded');
  a = app({ token: 'tok', adult: true, worker: 'not a url at all' });
  eq(a.api.margGetPictureMaker(), null, 'a bad Worker address gives no picture maker rather than a broken one');
  a = app({ token: 'tok', adult: true }); const first = a.api.margGetPictureMaker();
  check(first && first === a.api.margGetPictureMaker(), 'one picture maker is kept and reused');
}

// ---------- safety of the source ----------
const imageSource = fs.readFileSync(new URL('./marg-image.js', import.meta.url), 'utf8');
check(!/innerHTML|insertAdjacentHTML|document\.write/.test(imageSource), 'the picture maker never builds HTML from text');
const appSource = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
{ // the canvas is configured when the app starts, not only after the first reply is drawn
  const s0 = appSource.indexOf('var MARG_IMAGES_ENABLED = false;'), e0 = appSource.indexOf('function renderMentorStructuredText(text) {');
  const run = (flag) => { const g = appSource.slice(s0, e0).replace('var MARG_IMAGES_ENABLED = false;', 'var MARG_IMAGES_ENABLED = ' + flag + ';'); C.configure({ makePicture: undefined }); new Function('window', 'document', 'WORKER_URL', 'SUPABASE_TOKEN', 'getAcquisitionVisitorId', 'margAdultAccessGranted', 'margEnsureAdultWorkerAssertion', 'showMargAdultGate', g)({ MargImage: I, MargCanvas: C, fetch: async () => ({}) }, doc, 'https://w.test/', 't', () => 'v', true, async () => '', () => {}); return C.promptContract('make an image prompt for my study deck cover', { conversationId: 'conv-start-' + flag }); };
  check(/Make picture/.test(run('true')), 'switched on, the very first image request already tells the model about the button, before any reply is drawn');
  check(!/Make picture/.test(run('false')), 'switched off, it does not');
  C.configure({ makePicture: undefined });
}
check(/^var MARG_IMAGES_ENABLED = false;$/m.test(appSource), 'picture making ships switched OFF in the app');
check(/makePicture:MARG_IMAGES_ENABLED \? margMakePicture : undefined/.test(appSource), 'the card buttons only exist when the app switch is on');
check(/new URL\('image', WORKER_URL\)/.test(appSource), 'the app calls the Worker’s /image address');

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version: 1, status: 'passed', assertionCount: assertions, failedAssertions: 0, skippedAssertions: 0 })}`);
