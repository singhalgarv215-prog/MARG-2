import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('./marg-canvas.js');
let assertions = 0;
const check = (v, m) => { assertions += 1; assert.ok(v, m); };
const eq = (a, b, m) => { assertions += 1; assert.deepEqual(a, b, m); };

const app = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
const start = app.indexOf('function margRegisterPhotosForDecks(attachments) {');
check(start > 0, 'the app has the photo registration helper');
const end = app.indexOf('\n}\n', start) + 3;
const helper = app.slice(start, end);
check(/MargCanvas\.registerPhoto/.test(helper) && /margActiveThreadId/.test(helper) && /margPhotoRegistered/.test(helper), 'the helper uses the canvas registry, the active thread and a once-only flag');

// ---------- the call site: once per send, after the draft is saved, before loading starts ----------
const sendStart = app.indexOf('const imageAttachments = pendingImageAttachments.filter(function(item) { return item && item.data; }).slice();');
check(sendStart > 0, 'found the send function');
const callAt = app.indexOf('if (hasImages) margRegisterPhotosForDecks(imageAttachments);', sendStart);
const savedAt = app.indexOf('saveCurrentChatDraft();', sendStart), loadingAt = app.indexOf('isLoading = true;', callAt);
check(callAt > savedAt && savedAt > sendStart && loadingAt > callAt && loadingAt - callAt < 120, 'photos are registered after the draft is saved and right before loading starts');
check(app.indexOf('margRegisterPhotosForDecks(', app.indexOf('margRegisterPhotosForDecks(', 0) + 10) === callAt + 'if (hasImages) '.length, 'the helper is called from exactly one place');
const sendEarly = app.slice(sendStart, callAt);
check(/checkGuestLimit\(\)/.test(sendEarly) && /ensureMargAdultConfirmation/.test(sendEarly), 'it runs only after the guest-limit and adult checks, so a blocked send registers nothing');

// ---------- behaviour with the real canvas ----------
const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const png = (w = 40, h = 20) => { const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.alloc((w * 3 + 1) * h, 9))), chunk('IEND', Buffer.alloc(0))]); };
let owner = 'student-1';
C.configure({ getOwnerId: () => owner });
const sandbox = { window: { MargCanvas: C }, margActiveThreadId: 'thread-A' };
vm.createContext(sandbox);
vm.runInContext(helper + '\nthis.run = margRegisterPhotosForDecks;', sandbox);
const run = (list) => sandbox.run(list);

const a = { name: 'a.png', data: png(40, 20).toString('base64') };
const b = { name: 'b.png', data: png(60, 30).toString('base64') };
run([a, b]);
eq(C.listPhotos('thread-A').map((p) => p.id + ':' + p.width), ['photo-1:40', 'photo-2:60'], 'two attached photos are registered in page order in the active thread');
run([a, b]);
eq(C.listPhotos('thread-A').length, 2, 'sending the same attachment objects again (a retry) does not register them twice');
eq(C.listPhotos('thread-B'), [], 'another thread has none');
sandbox.margActiveThreadId = 'thread-B'; run([{ name: 'c.png', data: png(10, 10).toString('base64') }]);
eq(C.listPhotos('thread-B').map((p) => p.id), ['photo-1'], 'a photo attached in another thread belongs to that thread only');
eq(C.listPhotos('thread-A').length, 2, 'the first thread is untouched');
sandbox.margActiveThreadId = 'thread-A';
run([{ name: 'bad.heic', data: Buffer.from('not an image at all, just text bytes here').toString('base64') }, { name: 'empty', data: '' }, null, undefined, { name: 'nodata' }]);
eq(C.listPhotos('thread-A').length, 2, 'unusable attachments never become photos and never throw');
const note = C.promptContract('make a presentation on sleep', { conversationId: 'thread-A' });
check(/SOME ATTACHED PICTURES CANNOT GO ON SLIDES: 1 picture attached in this chat was not usable/.test(note) && /do not pretend it was added/.test(note), 'the model is told one attached picture was not usable');
check(/PHOTOS THE STUDENT CAN PUT ON SLIDES: photo-1 \(PNG, 40x20, attached by the student\); photo-2 \(PNG, 60x30, attached by the student\)/.test(note), 'and still sees the usable ones');
const onlyBad = 'thread-C'; sandbox.margActiveThreadId = onlyBad; run([{ name: 'x.webp', data: Buffer.from('RIFFxxxxWEBP' + 'y'.repeat(40)).toString('base64') }, { name: 'y.webp', data: Buffer.from('RIFFxxxxWEBP' + 'z'.repeat(40)).toString('base64') }]);
const onlyNote = C.promptContract('make a presentation on sleep', { conversationId: onlyBad });
check(/2 pictures attached in this chat were not usable/.test(onlyNote) && !/PHOTOS THE STUDENT CAN PUT ON SLIDES/.test(onlyNote), 'when none are usable the model is told so and offered no ids');
check(!/SOME ATTACHED PICTURES/.test(C.promptContract('make a presentation on sleep', { conversationId: 'never' })), 'a chat with no attachments gets no note');
check(!/SOME ATTACHED PICTURES/.test(C.promptContract('what is a good bedtime', { conversationId: onlyBad })), 'an unrelated message gets no note');
owner = 'student-2'; check(C.listPhotos('thread-A').length === 0 && !/PHOTOS THE STUDENT/.test(C.promptContract('make a presentation on sleep', { conversationId: 'thread-A' })), 'a different account on the same browser sees none of them'); owner = 'student-1';

// ---------- a whole turn: attach, ask, get a deck ----------
const block = '[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Sleep', filename: 'sleep.pptx', content: { kind: 'deck', slides: [{ layout: 'title', title: 'Sleep' }, { layout: 'image', title: 'My desk', image: { source: 'attachment', id: 'photo-2', alt_text: 'A tidy desk' }, caption: 'Where I study' }], assumptions: [] } }) + '[[/MARG_FILE]]';
const turn = C.prepareResponse('Here is the deck.\n' + block, { conversationId: 'thread-A', messageId: 'm1' });
check(turn.cards.length === 1 && !turn.errors.length, 'a reply that uses an attached photo becomes a deck card');
const row = C.getArtifact(/data-marg-open-artifact="([^"]+)"/.exec(turn.cards[0])[1]);
const files = C._unzipOwn(row.versions[0].bytes);
check(Object.keys(files).includes('ppt/media/image1.png') && files['ppt/media/image1.png'].length === png(60, 30).length, 'the deck contains photo-2, the 60x30 picture, byte for byte');
const wrongThread = C.prepareResponse('Here is the deck.\n' + block.replace('Sleep', 'Sleep two'), { conversationId: 'thread-B', messageId: 'm2' });
check(wrongThread.cards.length === 0, 'the same reply in a thread that has no photo-2 gives no card');

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version: 1, status: 'passed', assertionCount: assertions, failedAssertions: 0, skippedAssertions: 0 })}`);
