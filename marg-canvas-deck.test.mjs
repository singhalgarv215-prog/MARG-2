import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('./marg-canvas.js');
const Extract = require('./marg-extract.js');
let assertions = 0;
const check = (v, m) => { assertions += 1; assert.ok(v, m); };
const eq = (a, b, m) => { assertions += 1; assert.deepEqual(a, b, m); };

const SLIDES = [
  { layout: 'title', title: 'Study plan for term 1', subtitle: 'Prepared for Asha', notes: 'Welcome everyone. Say hello first.' },
  { layout: 'section', title: 'Where we are', subtitle: 'Marks so far' },
  { layout: 'bullets', title: 'Three things to fix', bullets: ['Revise algebra every day', 'Sleep before 11 pm', 'Do one timed test a week'], notes: 'Stress the sleep point.' },
  { layout: 'two_column', title: 'Before and after', left: { heading: 'Before', bullets: ['No schedule', 'Late nights'] }, right: { heading: 'After', bullets: ['Daily slot', 'Fixed bedtime'] } },
  { layout: 'table', title: 'Marks', rows: [['Subject', 'Marks'], ['Maths', '72'], ['Physics', '65']] },
  { layout: 'quote', quote: 'Small steps every day add up.', attribution: 'A teacher' },
  { layout: 'closing', title: 'Next step', subtitle: 'Start tomorrow', bullets: ['Pick a slot', 'Tell a friend'] },
];
const deck = (slides, extra) => ({ kind: 'deck', slides, assumptions: [], ...(extra || {}) });
const gen = (slides, title = 'Study plan') => C.generate({ format: 'pptx', title, content: deck(slides) });

// ---------- registration ----------
check(C.FORMATS ? C.FORMATS.includes('pptx') : true, 'pptx is a known format');
let made = gen(SLIDES);
check(made.ok && made.type === 'deck' && made.format === 'pptx', 'a deck with every layout generates: ' + (made.message || ''));
check(made.mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx mime type');
check(/\.pptx$/.test(made.filename), 'pptx extension: ' + made.filename);
check(made.bytes[0] === 0x50 && made.bytes[1] === 0x4b, 'bytes are a zip package');
const json = C.generate({ format: 'json', title: 'Deck json', content: deck(SLIDES) });
check(json.ok && json.type === 'deck', 'the same deck can be saved as json');
check(C.generate({ format: 'docx', title: 'x', content: deck(SLIDES) }).code === 'format_mismatch', 'a deck cannot be written as docx');
check(C.generate({ format: 'pptx', title: 'x', content: { kind: 'document', blocks: [{ type: 'paragraph', text: 'hi' }] } }).code === 'format_mismatch', 'a document cannot be written as pptx');

// ---------- package structure ----------
async function readAll(bytes) {
  const files = C._unzipOwn(bytes);
  check(files && Object.keys(files).length > 5, 'the package has a readable zip directory');
  const out = {}; for (const n of Object.keys(files)) out[n] = new TextDecoder().decode(files[n]); return out;
}
const pkg = await readAll(made.bytes);
for (const part of ['[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels', 'ppt/slideMasters/slideMaster1.xml', 'ppt/slideLayouts/slideLayout1.xml', 'ppt/theme/theme1.xml', 'docProps/core.xml']) check(pkg[part], 'package has ' + part);
for (let i = 1; i <= 7; i++) check(pkg['ppt/slides/slide' + i + '.xml'], 'slide ' + i + ' part exists');
check(!pkg['ppt/slides/slide8.xml'], 'no extra slide part');
check(pkg['ppt/notesSlides/notesSlide1.xml'] && pkg['ppt/notesSlides/notesSlide3.xml'] && !pkg['ppt/notesSlides/notesSlide2.xml'], 'notes slides exist only for slides with notes');
check(pkg['ppt/notesMasters/notesMaster1.xml'], 'a notes master exists when notes exist');
const withoutNotes = gen(SLIDES.map((s) => ({ ...s, notes: undefined })));
check(withoutNotes.ok && !Object.keys(await readAll(withoutNotes.bytes)).some((n) => /notes/i.test(n)), 'no notes parts when no slide has notes');
// every part is well-formed and every relationship target exists and every part is declared
const xmlOk = made.verification.find((v) => v.id === 'xml');
check(xmlOk && xmlOk.status === 'pass', 'package xml parsed and balanced');
const partNames = Object.keys(pkg);
for (const relName of partNames.filter((n) => /\.rels$/.test(n))) {
  const base = relName.replace(/_rels\/[^/]*$/, '');
  for (const m of pkg[relName].matchAll(/Target="([^"]+)"/g)) {
    const target = m[1].startsWith('/') ? m[1].slice(1) : (base + m[1]).replace(/[^/]+\/\.\.\//g, '');
    check(pkg[target], relName + ' points at a part that exists: ' + target);
  }
}
const ct = pkg['[Content_Types].xml'];
for (const part of partNames.filter((n) => /^ppt\/(slides|slideMasters|slideLayouts|theme|notesSlides|notesMasters)\/[^/]+\.xml$/.test(n) || n === 'ppt/presentation.xml')) check(ct.includes('PartName="/' + part + '"'), 'content type declared for ' + part);
const pres = pkg['ppt/presentation.xml'];
check((pres.match(/<p:sldId /g) || []).length === 7 && /<p:sldSz cx="12192000" cy="6858000"/.test(pres), 'presentation lists 7 slides at 16:9');
const ids = [...pres.matchAll(/<p:sldId id="(\d+)"/g)].map((m) => Number(m[1]));
check(ids.every((n, i) => n >= 256 && (i === 0 || n > ids[i - 1])), 'slide ids are valid and increasing');
// safety: nothing external, nothing executable
const everything = partNames.map((n) => pkg[n]).join('\n');
check(!/TargetMode="External"/.test(everything), 'no external relationships');
check(!/hlinkClick|hlinkHover|oleObj|vbaProject|embeddings|<p:pic|<a:blip|externalLink/i.test(everything), 'no hyperlinks, embedded objects, pictures or macros');
check(!/https?:\/\/(?!schemas\.openxmlformats\.org|purl\.org|www\.w3\.org|schemas\.microsoft\.com)/.test(everything.replace(/xmlns(?::\w+)?="[^"]*"/g, '')), 'no web addresses other than the XML namespaces');
// accessibility: each slide has one title placeholder
for (let i = 1; i <= 7; i++) check((pkg['ppt/slides/slide' + i + '.xml'].match(/<p:ph type="title"/g) || []).length === 1, 'slide ' + i + ' has exactly one title placeholder');

// ---------- round trip and honest verification ----------
const reopen = made.verification.find((v) => v.id === 'reopen');
check(reopen && reopen.status === 'pass', 'reopened bytes match the structured source');
const re = C.reopen('pptx', made.bytes);
check(re.ok && re.content.kind === 'deck' && re.content.slides.length === 7, 'reopen reads 7 slides back');
eq(re.content.slides.map((s) => s.layout), SLIDES.map((s) => s.layout), 'layouts round-trip in order');
check(re.content.slides[2].texts.join('|') === 'Three things to fix|Revise algebra every day|Sleep before 11 pm|Do one timed test a week' && re.content.slides[2].notes === 'Stress the sleep point.', 'bullets and notes round-trip');
check(re.content.slides[4].texts.join('|') === 'Marks|Subject|Marks|Maths|72|Physics|65', 'table cells round-trip in row order');
check(C.equivalent('pptx', re.content, made.content), 'equivalent() accepts matching content');
const tampered = JSON.parse(JSON.stringify(re.content)); tampered.slides[2].texts[1] = 'Something else';
check(!C.equivalent('pptx', tampered, made.content), 'equivalent() rejects changed text');
const swapped = JSON.parse(JSON.stringify(re.content)); swapped.slides.reverse();
check(!C.equivalent('pptx', swapped, made.content), 'equivalent() rejects reordered slides');
const wrongLayout = JSON.parse(JSON.stringify(re.content)); wrongLayout.slides[0].layout = 'bullets';
check(!C.equivalent('pptx', wrongLayout, made.content), 'equivalent() rejects a changed layout');
const noNotes = JSON.parse(JSON.stringify(re.content)); noNotes.slides[0].notes = '';
check(!C.equivalent('pptx', noNotes, made.content), 'equivalent() rejects lost notes');
const text = made.verification.map((v) => v.label + ' ' + v.detail).join(' ');
check(/facts/i.test(text) && /PowerPoint|Keynote|Google Slides/.test(text) && /not (?:been )?checked|not checked|did not check/i.test(text), 'the card says facts and real-app rendering were not checked');
check(!/looks good|opens (?:cleanly|correctly)|will open|guarantee|accurate|verified facts/i.test(text), 'the card makes no claim about appearance, opening or accuracy');
check(made.verification.some((v) => v.id === 'deck_fit' && v.status === 'pass'), 'the text-fit estimate is reported as an estimate');
check(/estimate/i.test(made.verification.find((v) => v.id === 'deck_fit').detail), 'fit is described as an estimate');

// ---------- text safety ----------
const nasty = ['</a:t><a:t>x', ']]>', 'A & B < C > D "q" \'s\'', 'ctrl\u0001\u0008chars', '😀 emoji', 'नमस्ते दुनिया', 'שלום עולם', '<script>alert(1)</script>', 'https://example.com/a?b=1&c=2'];
made = gen([{ layout: 'bullets', title: 'Nasty', bullets: nasty.slice(0, 8) }, { layout: 'table', title: nasty[8], rows: [[nasty[0], nasty[1]], [nasty[2], nasty[5]]] }]);
check(made.ok, 'hostile text still generates: ' + (made.message || ''));
check(made.verification.find((v) => v.id === 'xml').status === 'pass', 'xml stays well-formed with hostile text');
const nastyPkg = await readAll(made.bytes);
check(!/<a:t>x<\/a:t>/.test(nastyPkg['ppt/slides/slide1.xml']) || /&lt;\/a:t&gt;/.test(nastyPkg['ppt/slides/slide1.xml']), 'tag-closing text is escaped, not interpreted');
check(!/<script/i.test(Object.values(nastyPkg).join('')), 'script text is escaped in every part');
check(!/hlink/.test(nastyPkg['ppt/slides/slide2.xml']) && /https:\/\/example\.com/.test(nastyPkg['ppt/slides/slide2.xml']), 'a web address stays plain text and is not turned into a link');
const nastyRe = C.reopen('pptx', made.bytes);
check(nastyRe.ok && nastyRe.content.slides[0].texts.includes('नमस्ते दुनिया') && nastyRe.content.slides[0].texts.includes('😀 emoji') && nastyRe.content.slides[0].texts.includes('A & B < C > D "q" \'s\''), 'unicode and special characters round-trip exactly');
check(made.verification.some((v) => v.id === 'sanitised'), 'removed control characters are reported');
check(made.verification.find((v) => v.id === 'links') && /example\.com/.test(made.verification.find((v) => v.id === 'links').detail), 'links in the text are listed as not live-checked');

// ---------- limits ----------
const bad = (slides, code, pattern, label) => { let r; try { r = gen(slides); } catch (e) { r = { ok: 'threw', code: 'threw', message: String(e && e.message) }; } check(r.ok === false && r.code === code && pattern.test(r.message), label + ' (got ' + r.code + ': ' + r.message + ')'); };
const plain = (n) => Array.from({ length: n }, (_, i) => ({ layout: 'bullets', title: 'S' + i, bullets: ['a'] }));
check(gen(plain(40)).ok, '40 slides is allowed');
bad(plain(41), 'slide_limit', /40 slides/, '41 slides');
bad([], 'empty_content', /no slides/i, 'no slides');
check(gen([{ layout: 'bullets', title: 'T', bullets: Array.from({ length: 8 }, () => 'a') }]).ok, '8 bullets allowed');
bad([{ layout: 'bullets', title: 'T', bullets: Array.from({ length: 9 }, () => 'a') }], 'invalid_slide', /slide 1[\s\S]*8 bullets/i, '9 bullets');
check(gen([{ layout: 'bullets', title: 'T', bullets: ['x'.repeat(140)] }]).ok, '140-character bullet allowed');
bad([{ layout: 'bullets', title: 'T', bullets: ['x'.repeat(141)] }], 'invalid_slide', /slide 1[\s\S]*140/, '141-character bullet');
check(gen([{ layout: 'title', title: 'x'.repeat(90) }]).ok, '90-character title allowed');
bad([{ layout: 'title', title: 'x'.repeat(91) }], 'invalid_slide', /slide 1[\s\S]*90/, '91-character title');
bad([{ layout: 'title', title: 'ok', notes: 'n'.repeat(1201) }], 'invalid_slide', /slide 1[\s\S]*1,?200/, 'long notes');
bad([{ layout: 'title', title: 'ok' }, { layout: 'wow', title: 'x' }], 'invalid_slide', /slide 2[\s\S]*layout/i, 'unknown layout is named by slide');
bad([{ layout: 'bullets', bullets: ['a'] }], 'invalid_slide', /slide 1[\s\S]*title/i, 'missing title');
bad([{ layout: 'bullets', title: 'T', bullets: [] }], 'invalid_slide', /slide 1[\s\S]*bullet/i, 'empty bullets');
bad([{ layout: 'bullets', title: 'T', bullets: ['a', { x: 1 }] }], 'invalid_slide', /slide 1[\s\S]*text/i, 'a non-text bullet');
bad([{ layout: 'bullets', title: 'T', bullets: ['a', 5] }], 'invalid_slide', /slide 1[\s\S]*text/i, 'a number is not accepted as a bullet');
bad([{ layout: 'table', title: 'T', rows: [['a']] }], 'invalid_slide', /slide 1[\s\S]*table/i, 'a table with only a header');
bad([{ layout: 'table', title: 'T', rows: [Array.from({ length: 9 }, () => 'h'), Array.from({ length: 9 }, () => 'c')] }], 'invalid_slide', /slide 1[\s\S]*8 columns/, '9 table columns');
bad([{ layout: 'table', title: 'T', rows: Array.from({ length: 14 }, () => ['a', 'b']) }], 'invalid_slide', /slide 1[\s\S]*12/, '13 body rows');
check(gen([{ layout: 'table', title: 'T', rows: Array.from({ length: 13 }, () => ['a', 'b']) }]).ok, 'a header plus 12 rows is allowed');
bad([{ layout: 'table', title: 'T', rows: [['a', 'b'], ['c']] }], 'invalid_slide', /slide 1[\s\S]*same number/i, 'ragged table');
bad([{ layout: 'table', title: 'T', rows: [['a', 'b'], ['c', 'x'.repeat(81)]] }], 'invalid_slide', /slide 1[\s\S]*80/, 'long cell');
bad([{ layout: 'quote', quote: '' }], 'invalid_slide', /slide 1[\s\S]*quote/i, 'empty quote');
bad([{ layout: 'quote', quote: 'q'.repeat(301) }], 'invalid_slide', /slide 1[\s\S]*300/, 'long quote');
bad([{ layout: 'two_column', title: 'T', left: { bullets: ['a'] } }], 'invalid_slide', /slide 1[\s\S]*right/i, 'missing column');
bad([null], 'invalid_slide', /slide 1/, 'a null slide');
bad(['text'], 'invalid_slide', /slide 1/, 'a string slide');
check(C.generate({ format: 'pptx', title: 'x', content: { kind: 'deck' } }).ok === false, 'a deck with no slides key is refused');
check(C.generate({ format: 'pptx', title: 'x', content: { kind: 'deck', slides: 'nope' } }).ok === false, 'slides must be a list');
check(C.generate({ format: 'pptx', title: '', content: deck(SLIDES) }).code === 'empty_title', 'a deck needs a title');

// ---------- text fit estimate ----------
const long = ('This is a fairly long bullet that goes on for a good while to use real space on the slide ' + 'and then keeps going so it wraps to a second line ').slice(0, 139);
check(long.length === 139, 'fixture is a full-length bullet');
const overflow = gen([{ layout: 'bullets', title: 'Too much', bullets: Array.from({ length: 8 }, () => long) }]);
check(overflow.ok === false && overflow.code === 'slide_overflow' && /slide 1/.test(overflow.message) && /too much text/i.test(overflow.message) && /room for/.test(overflow.message), 'overflowing bullets are rejected with the slide number and room: ' + overflow.message);
check(gen([{ layout: 'bullets', title: 'Fine', bullets: Array.from({ length: 6 }, () => 'Short bullet about one idea') }]).ok, 'six short bullets fit');
const wideTable = gen([{ layout: 'table', title: 'Wide', rows: [Array.from({ length: 8 }, (_, i) => 'Column heading number ' + i), ...Array.from({ length: 12 }, () => Array.from({ length: 8 }, () => 'A long cell value for width'))] }]);
check(wideTable.ok === false && wideTable.code === 'slide_overflow', 'a crowded table is rejected as overflow');
const colOverflow = gen([{ layout: 'two_column', title: 'Cols', left: { bullets: Array.from({ length: 8 }, () => long) }, right: { bullets: ['x'] } }]);
check(colOverflow.ok === false && colOverflow.code === 'slide_overflow', 'an overflowing column is rejected');
const longTitle = gen([{ layout: 'bullets', title: 'W'.repeat(90), bullets: ['a'] }]);
check(longTitle.ok === false && longTitle.code === 'slide_overflow', 'a title that needs more than two lines is rejected');
check(gen([{ layout: 'bullets', title: 'A reasonable title about a plan', bullets: ['a'] }]).ok, 'a normal title fits');
const hindi = gen([{ layout: 'bullets', title: 'अध्ययन योजना', bullets: ['प्रतिदिन गणित का अभ्यास करें', 'रात ११ बजे से पहले सोएं'] }]);
check(hindi.ok, 'Hindi text generates and is not wrongly rejected');

// ---------- review markers ----------
made = gen([{ layout: 'bullets', title: 'Claims', bullets: ['Most students improve 20% [check this]', 'Sleep matters [Check This]', 'Plain line'], notes: 'Source needed [check this]' }]);
const marker = made.verification.find((v) => v.id === 'review_markers');
check(marker && marker.status === 'info' && /3 /.test(marker.label + marker.detail), 'check-this markers are counted (including notes and any capitalisation)');
check(!gen([{ layout: 'bullets', title: 'Plain', bullets: ['x'] }]).verification.some((v) => v.id === 'review_markers'), 'no marker line when there are none');

// ---------- preview ----------
const preview = C.previewHtml(made.content);
check(/class="marg-deck"/.test(preview) && (preview.match(/class="marg-deck-slide"/g) || []).length === 1, 'preview has one card per slide');
check(/Claims/.test(preview) && /Source needed/.test(preview) && /Notes/.test(preview), 'preview shows slide text and notes');
const evilPreview = C.previewHtml(deck([{ layout: 'bullets', title: '<img src=x onerror=alert(1)>', bullets: ['<script>alert(1)</script>'], notes: '<b>n</b>' }]));
check(!/<img|<script|<b>/.test(evilPreview), 'preview escapes hostile text');
check(/Marg's own layout|Marg’s own layout|may look different/i.test(preview), 'preview says it is not the PowerPoint rendering');
const outline = C.previewText(made.content);
check(/Claims/.test(outline) && /Plain line/.test(outline), 'text outline lists slide text');
const fullPreview = C.previewHtml(deck(SLIDES));
for (const word of ['Study plan for term 1', 'Where we are', 'Three things to fix', 'Before', 'After', 'Maths', 'Small steps every day add up.', 'A teacher', 'Start tomorrow', 'Pick a slot']) check(fullPreview.includes(word), 'preview shows: ' + word);

// ---------- prompt contract ----------
const offer = C.shouldOfferDeckContract;
check(typeof offer === 'function', 'shouldOfferDeckContract is exported');
['make a presentation on photosynthesis', 'create a 6 slide deck about my startup', 'build me a pitch deck for investors', 'generate slides for my class on fractions', 'prepare a powerpoint on time management', 'make a pptx about my study plan', 'I need a slide deck for tomorrow'].forEach((m) => check(offer(m), 'offers deck contract: ' + m));
['how do I improve my presentation skills', 'explain the present tense', 'I have a presentation tomorrow and I am nervous', 'make a pdf of my slides', 'write a document about decks', 'what is a good deck of cards game', 'create a docx report on my presentation', 'make a spreadsheet of slide counts', 'give feedback on my presentation style', 'create a web page for my presentation'].forEach((m) => check(!offer(m), 'does not offer deck contract: ' + m));
const contract = C.promptContract('make a 5 slide presentation on sleep', { conversationId: 'deck-1' });
check(/"kind":"deck"/.test(contract) && /pptx/.test(contract) && /\[\[MARG_FILE\]\]/.test(contract), 'the contract asks for a deck block');
check(/title, section, bullets, two_column, table, quote, closing/.test(contract) && /40 slides/.test(contract) && /\[check this\]/.test(contract), 'the contract lists layouts, limits and the check-this rule');
check(!/images?\b[^.]*\b(?:add|include|insert)/i.test(contract) || /no images/i.test(contract), 'the contract tells the model not to add images');
check(!/\[\[MARG_FILE\]\]/.test(C.promptContract('how do I improve my presentation skills', { conversationId: 'deck-none' })) || !/"kind":"deck"/.test(C.promptContract('how do I improve my presentation skills', { conversationId: 'deck-none' })), 'presentation-skills question gets no deck contract');

// ---------- response parsing, store, persistence, revisions ----------
const block = (content, extra) => '[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Sleep deck', filename: 'sleep.pptx', content, ...(extra || {}) }) + '[[/MARG_FILE]]';
const reply = 'Here is your deck.\n' + block(deck(SLIDES));
const parsed = C.parseResponse(reply);
check(parsed.files.length === 1 && parsed.files[0].format === 'pptx' && !parsed.errors.length, 'parseResponse accepts a deck block');
check(C.parseResponse('x ' + block(deck([{ layout: 'wow', title: 'x' }]))).errors.length === 1, 'parseResponse rejects an invalid deck');
const saved = [];
C.configure({ getOwnerId: () => 'owner-deck', saveArtifact: async (row, version) => { saved.push({ row, version }); return { ok: true }; } });
const prepared = C.prepareResponse(reply, { conversationId: 'conv-deck', messageId: 'msg-deck' });
check(prepared.cards.length === 1 && /pptx/i.test(prepared.cards[0]), 'a deck becomes a file card');
await new Promise((r) => setTimeout(r, 20));
check(saved.length === 1 && saved[0].row.type === 'deck', 'a deck is saved like other files (type deck), unlike pages');
const edit = C.promptContract('make slide 2 shorter', { conversationId: 'conv-deck' });
check(/artifactId/.test(edit) && /"kind":"deck"/.test(edit), 'an edit to an active deck gets the deck revision contract: ' + edit.slice(0, 80));
check(!/"kind":"deck"/.test(C.promptContract('add 2 and 3', { conversationId: 'conv-deck' })), 'an unrelated message does not get the deck contract');
check(!/"kind":"deck"/.test(C.promptContract('change my study plan', { conversationId: 'conv-deck' })), 'a plan question does not hijack the deck');
const store = C.createStore();
const row = store.create({ id: '11111111-1111-4111-8111-111111111111', ownerId: 'o', versionId: '22222222-2222-4222-8222-222222222222', sourceConversationId: 'c', sourceMessageId: 'm', format: 'pptx', title: 'D', filename: 'd.pptx', content: deck(SLIDES) });
check(row.ok !== false, 'a deck row is created in the store');
const docRow = store.create({ id: '33333333-3333-4333-8333-333333333333', ownerId: 'o', versionId: '44444444-4444-4444-8444-444444444444', sourceConversationId: 'c', sourceMessageId: 'm', format: 'docx', title: 'Doc', filename: 'd.docx', content: { kind: 'document', blocks: [{ type: 'paragraph', text: 'hi' }] } });
const mismatch = store.addVersion('33333333-3333-4333-8333-333333333333', { ownerId: 'o', versionId: '55555555-5555-4555-8555-555555555555', format: 'pptx', title: 'D', filename: 'd.pptx', content: deck(SLIDES) });
check(mismatch.ok === false && mismatch.reason === 'type_mismatch', 'a deck cannot be added as a version of a document');
const okVersion = store.addVersion('11111111-1111-4111-8111-111111111111', { ownerId: 'o', versionId: '66666666-6666-4666-8666-666666666666', format: 'pptx', title: 'D', filename: 'd.pptx', content: deck(SLIDES.slice(0, 3)) });
check(okVersion.ok !== false, 'a deck can get a new deck version');

// ---------- extra contract and total-size cases ----------
['write me tips on presentation skills', 'make a study plan to fix my presentation anxiety', 'help me prepare for my presentation tomorrow', 'I need to rehearse for my slides on Monday'].forEach((m) => check(!offer(m), 'does not offer deck contract: ' + m));
['prepare slides for my class on fractions', 'create a presentation about presentation skills'].forEach((m) => check(offer(m), 'offers deck contract: ' + m));
const heavy = Array.from({ length: 40 }, (_, i) => ({ layout: 'bullets', title: 'S' + i, bullets: Array.from({ length: 8 }, () => 'b'.repeat(140)), notes: 'n'.repeat(1200) }));
const tooBig = gen(heavy);
check(tooBig.ok === false && tooBig.code === 'source_limit' && /60,000/.test(tooBig.message), 'the whole deck has a text limit: ' + tooBig.code);

// ---------- review round 1 ----------
// wrong triggers (note/summary/reply requests that merely mention slides) must not start a deck
['make notes from these slides I uploaded', 'write a summary of the slides', 'write an essay about presentation of data', 'draft a reply about the presentation', 'make a study plan; slides are boring', 'create a research report on slides'].forEach((m) => check(!offer(m), 'review: does not offer deck contract: ' + m));
// wrong misses (plain presentation requests, including ones that mention a source file type)
['give me a presentation on time management', 'I need a presentation on DILR sets', 'make a presentation from this pdf', 'build a presentation about json parsing', 'make a presentation using excel data', 'Make a presentation about my csv analysis', 'make slides from my docx notes', 'generate a keynote', 'create a 6 slide deck about sleep', 'I want slides on photosynthesis'].forEach((m) => check(offer(m), 'review: offers deck contract: ' + m));
// follow-ups on an active deck
const followId = '77777777-7777-4777-8777-777777777777';
C.prepareResponse('Deck.\n' + block(deck(SLIDES)), { conversationId: 'conv-follow', messageId: 'msg-follow' });
['make it shorter', 'shorten it', 'change the title', 'add 3 more points', 'make it more concise', 'make it look better', 'make slide 2 shorter', 'rewrite the bullets on slide 3', 'remove the quote slide'].forEach((m) => check(/"kind":"deck"/.test(C.promptContract(m, { conversationId: 'conv-follow' })) && /artifactId/.test(C.promptContract(m, { conversationId: 'conv-follow' })), 'review: deck follow-up is a revision: ' + m));
['make a new presentation on DILR', 'rewrite it as a separate presentation for my parents', 'add a deck of flashcards', 'make notes from these slides', 'add 2 and 3', 'change my study plan', 'what is a good bedtime'].forEach((m) => check(!/artifactId/.test(C.promptContract(m, { conversationId: 'conv-follow' })), 'review: not a revision of the old deck: ' + m));
check(/"kind":"deck"/.test(C.promptContract('make a new presentation on DILR', { conversationId: 'conv-follow' })), 'review: a new deck request still gets a (new) deck contract');
// empty bullets
for (const empty of ['', '   ', '\ud800']) { const r = gen([{ layout: 'bullets', title: 'T', bullets: ['ok', empty] }]); check(r.ok === false && r.code === 'invalid_slide' && /empty bullet/.test(r.message), 'review: empty bullet rejected: ' + JSON.stringify(empty) + ' ' + r.code); }
const emptyCol = gen([{ layout: 'two_column', title: 'T', left: { bullets: ['a'] }, right: { bullets: [' '] } }]);
check(emptyCol.ok === false && /empty bullet/.test(emptyCol.message), 'review: empty column bullet rejected');
const strayCol = gen([{ layout: 'two_column', title: 'T', left: { bullets: ['a'], foo: 2 }, right: { bullets: ['b'] } }]);
check(strayCol.ok === false && strayCol.code === 'invalid_slide' && /slide 1[\s\S]*foo/.test(strayCol.message), 'review: unused key inside a column is rejected');
// wide characters (CJK, emoji) in the fit estimate
const cjk = gen([{ layout: 'bullets', title: 'T', bullets: Array.from({ length: 8 }, () => '这'.repeat(70)) }]);
check(cjk.ok === false && cjk.code === 'slide_overflow', 'review: CJK overflow is rejected, not passed');
const emoji = gen([{ layout: 'bullets', title: 'T', bullets: Array.from({ length: 8 }, () => '🔥'.repeat(60)) }]);
check(emoji.ok === false && emoji.code === 'slide_overflow', 'review: emoji overflow is rejected');
const cjkTitle = gen([{ layout: 'bullets', title: '这'.repeat(60), bullets: ['a'] }]);
check(cjkTitle.ok === false && cjkTitle.code === 'slide_overflow', 'review: a CJK title that needs 3+ lines is rejected');
check(gen([{ layout: 'bullets', title: '学习计划', bullets: ['每天练习数学', '十一点之前睡觉'] }]).ok, 'review: short CJK text still fits');
check(/Chinese|wide/i.test(made.verification.find((v) => v.id === 'deck_fit').detail), 'review: the fit note says wide characters are counted at full width');
check(!/No (?:images, )?links/.test(made.verification.find((v) => v.id === 'deck_limits').detail), 'review: no blanket "no links" claim while text can contain web addresses');

// ---------- speed and size ----------
const t0 = Date.now();
const full = gen(Array.from({ length: 40 }, (_, i) => (i % 2 ? { layout: 'bullets', title: 'Slide ' + i, bullets: ['One', 'Two', 'Three'], notes: 'Notes ' + i } : { layout: 'table', title: 'Slide ' + i, rows: [['a', 'b'], ['1', '2']], notes: 'Notes ' + i })));
const stray = gen([{ layout: 'table', title: 'T', rows: [['a', 'b'], ['1', '2']], bullets: ['extra'] }]);
check(stray.ok === false && stray.code === 'invalid_slide' && /slide 1[\s\S]*bullets/.test(stray.message), 'a field the layout does not use is rejected, not silently dropped');
check(full.ok && Date.now() - t0 < 2000 && full.bytes.length < 1024 * 1024, '40 slides generate quickly and stay small (' + (Date.now() - t0) + ' ms, ' + (full.bytes && full.bytes.length) + ' bytes)');
check(full.verification.every((v) => v.status !== 'fail'), 'a full deck has no failed checks');

// ---------- review fixes: flashcards and generic edits must not be taken for slides ----------
['create a flashcard deck', 'make a deck of flashcards', 'create a deck of questions on RC', 'make a quiz deck for DILR', 'build a revision deck of cards', 'generate flashcards for vocabulary', 'make a study set of cards'].forEach((m, i) => {
  check(!/"kind":"deck"/.test(C.promptContract(m, { conversationId: 'deck-route-' + i })), 'flashcards and question decks are not turned into a PowerPoint: ' + m);
});
['make a 6 slide deck on sleep', 'create a presentation about photosynthesis', 'make a flashcard presentation with slides', 'build a pitch deck for my startup'].forEach((m, i) => {
  check(/"kind":"deck"/.test(C.promptContract(m, { conversationId: 'deck-route-yes-' + i })), 'a real slides request still gets the deck contract: ' + m);
});
['I got 60% in the mock, add that', 'fix my grammar in this', 'add it to my notes', 'what does this mean', 'make this into a quiz', 'explain this to me', 'update my schedule with this', 'rewrite this paragraph', 'add that score to my plan'].forEach((m) => {
  check(!/"kind":"deck"/.test(C.promptContract(m, { conversationId: 'conv-deck' })), 'with a deck open, an ordinary message is not a deck edit: ' + m);
});
['make slide 2 shorter', 'shorten it', 'add a bullet to slide 3', 'make the title bigger', 'make the deck more concise', 'remove the last slide'].forEach((m) => {
  check(/"kind":"deck"/.test(C.promptContract(m, { conversationId: 'conv-deck' })) && /artifactId/.test(C.promptContract(m, { conversationId: 'conv-deck' })), 'a real edit still revises the deck: ' + m);
});

// ---------- review fixes: the edge cases the first routing tests missed ----------
['what should I change in this', 'how do I improve this', 'which one should I fix first', 'why would I remove this', 'is it better to shorten this'].forEach((m) => {
  check(!/"kind":"deck"/.test(C.promptContract(m, { conversationId: 'conv-deck' })), 'a question with an edit word is not a deck edit: ' + m);
});
check(!/"kind":"deck"/.test(C.promptContract('shorten it a little bit and also make the whole thing a lot more simple for me please thanks', { conversationId: 'conv-deck' })), 'a long message with no slide words is not a deck edit');
['add 60% to this', 'change it to 75 %', 'set this to 80%'].forEach((m) => {
  check(!/"kind":"deck"/.test(C.promptContract(m, { conversationId: 'conv-deck' })), 'a message about a percentage is not a deck edit: ' + m);
});
['change the weather today', 'update me tomorrow morning', 'add some milk', 'remove the noise'].forEach((m) => {
  check(!/"kind":"deck"/.test(C.promptContract(m, { conversationId: 'conv-deck' })), 'a message with no pronoun, slide word or edit target is not a deck edit: ' + m);
});

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version: 1, status: 'passed', assertionCount: assertions, failedAssertions: 0, skippedAssertions: 0 })}`);
