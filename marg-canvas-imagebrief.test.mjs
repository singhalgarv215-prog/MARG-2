import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('./marg-canvas.js');
let assertions = 0;
const check = (v, m) => { assertions += 1; assert.ok(v, m); };
const eq = (a, b, m) => { assertions += 1; assert.deepEqual(a, b, m); };

const ITEMS = [
  { purpose: 'Cover image', prompt: 'A tidy desk with an open notebook and a small timer in soft morning light', alt_text: 'A desk with a notebook and a timer', aspect: '16:9', style_notes: 'Warm, flat illustration' },
  { purpose: 'Slide 3', prompt: 'Two students comparing notes at a library table, seen from above', alt_text: 'Two students at a library table', aspect: '1:1' },
];
const brief = (extra) => ({ kind: 'imagebrief', title: 'Study deck pictures', items: ITEMS.map((i) => ({ ...i })), assumptions: ['You will check each picture yourself'], ...(extra || {}) });
const gen = (content, format = 'docx', title = 'Pictures') => C.generate({ format, title, content });
const bad = (content, code, re, msg) => { let r; try { r = gen(content); } catch (e) { r = { ok: false, code: 'THREW', message: String(e) }; } check(r.ok === false && r.code === code && (!re || re.test(r.message)), msg + ' [' + r.code + ': ' + (r.message || '').slice(0, 140) + ']'); };
const withItem = (patch) => brief({ items: [{ ...ITEMS[0], ...patch }] });

// ---------- registration and every format ----------
check(C.TYPES.imagebrief && C.TYPES.imagebrief.formats.join() === 'pdf,docx,txt,md,json', 'imagebrief is a Canvas type written as pdf, docx, txt, md or json');
for (const f of ['docx', 'pdf', 'txt', 'md', 'json']) {
  const m = gen(brief(), f);
  check(m.ok && m.type === 'imagebrief' && m.format === f, f + ' generates: ' + (m.message || ''));
  check(m.verification.filter((v) => v.status === 'fail').length === 0, f + ': no failed checks');
}

// ---------- written content ----------
const txt = gen(brief(), 'txt');
const body = Buffer.from(txt.bytes).toString('utf8');
for (const needle of ['Image brief: Study deck pictures', 'Image 1 · Cover image', 'Prompt: A tidy desk', 'Alt text: A desk with a notebook and a timer', 'Aspect ratio: 16:9', 'Style notes: Warm, flat illustration', 'Image 2 · Slide 3', 'No picture was made', 'What was not checked', 'wrong details']) check(body.includes(needle), 'the file says: ' + needle);
check(!/Style notes: undefined|undefined/.test(body), 'no "undefined" appears when style notes are missing');
const json = gen(brief(), 'json');
eq(JSON.parse(Buffer.from(json.bytes).toString('utf8')).items.length, 2, 'json keeps the structure');
const docx = gen(brief(), 'docx');
const reopened = C.reopen('docx', docx.bytes);
check(reopened.ok && /Prompt: A tidy desk/.test(JSON.stringify(reopened.content)), 'the docx reopens with the prompts inside');
check(C.previewText(brief()).includes('Alt text: A desk'), 'preview text shows the prompts');

// ---------- verification card ----------
const ids = docx.verification.map((v) => v.id);
check(ids.includes('image_structure') && ids.includes('image_unchecked'), 'card has a structure line and a not-checked line');
const unchecked = docx.verification.find((v) => v.id === 'image_unchecked');
check(/No picture was generated/.test(unchecked.detail) && /wrong details/.test(unchecked.detail), 'the card says no picture was made and pictures can be wrong');
check(!/accurate|verified|correct/i.test(docx.verification.find((v) => v.id === 'image_structure').label), 'the card never claims the pictures are accurate');
check(/pattern filter/.test(docx.verification.find((v) => v.id === 'image_structure').detail), 'the card is honest that the filter is partial');
check(docx.verification.find((v) => v.id === 'image_structure').label.includes('2 images') && gen(brief({ items: [ITEMS[0]] })).verification.find((v) => v.id === 'image_structure').label.includes('1 image)'), 'the image count is shown with correct plural');

// ---------- limits ----------
check(gen(brief({ items: Array.from({ length: 8 }, (_, i) => ({ ...ITEMS[0], prompt: 'Scene number ' + i + ' with a plant' })) })).ok, 'eight images are accepted');
bad(brief({ items: Array.from({ length: 9 }, (_, i) => ({ ...ITEMS[0], prompt: 'Scene number ' + i + ' with a plant' })) }), 'invalid_imagebrief', /9 images; the limit is 8/, 'nine images are refused');
bad(brief({ items: [] }), 'invalid_imagebrief', /no images/, 'zero images are refused');
bad(brief({ items: 'x' }), 'invalid_imagebrief', /no images/, 'items must be a list');
check(gen(withItem({ prompt: 'a'.repeat(600) })).ok, 'a 600-character prompt is accepted');
bad(withItem({ prompt: 'a'.repeat(601) }), 'invalid_imagebrief', /601 characters; the limit is 600/, 'a 601-character prompt is refused');
bad(withItem({ prompt: '   ' }), 'invalid_imagebrief', /prompt of image 1 is missing/, 'a blank prompt is refused');
check(gen(withItem({ alt_text: 'a'.repeat(140) })).ok, 'alt text of 140 is accepted');
bad(withItem({ alt_text: 'a'.repeat(141) }), 'invalid_imagebrief', /alt text/, 'alt text over 140 is refused');
bad(withItem({ alt_text: '' }), 'invalid_imagebrief', /alt text/, 'missing alt text is refused');
bad(withItem({ purpose: '' }), 'invalid_imagebrief', /purpose/, 'missing purpose is refused');
bad(withItem({ purpose: 'p'.repeat(81) }), 'invalid_imagebrief', /purpose/, 'long purpose is refused');
bad(withItem({ aspect: '3:2' }), 'invalid_imagebrief', /aspect/, 'unknown aspect is refused');
bad(withItem({ aspect: undefined }), 'invalid_imagebrief', /aspect/, 'missing aspect is refused');
for (const a of ['1:1', '4:5', '9:16', '16:9']) check(gen(withItem({ aspect: a })).ok, 'aspect ' + a + ' is accepted');
check(gen(withItem({ style_notes: 's'.repeat(200) })).ok, 'style notes of 200 are accepted');
bad(withItem({ style_notes: 's'.repeat(201) }), 'invalid_imagebrief', /style notes/, 'style notes over 200 are refused');
bad(withItem({ style_notes: 5 }), 'invalid_imagebrief', /style notes/, 'non-text style notes are refused');
bad(brief({ title: '' }), 'invalid_imagebrief', /title/, 'missing title is refused');
bad(brief({ title: 't'.repeat(91) }), 'invalid_imagebrief', /title/, 'long title is refused');
bad(brief({ extra: 1 }), 'invalid_imagebrief', /unknown field/, 'stray top-level key is refused');
bad(withItem({ colour: 'red' }), 'invalid_imagebrief', /unknown field/, 'stray item key is refused');
bad(brief({ items: [ITEMS[0], 'oops'] }), 'invalid_imagebrief', /image 2 is not a valid/, 'non-object item is refused');
bad(brief({ items: [ITEMS[0], null] }), 'invalid_imagebrief', /image 2 is not a valid/, 'null item is refused');
bad(brief({ items: [ITEMS[0], [1]] }), 'invalid_imagebrief', /image 2 is not a valid/, 'array item is refused');
bad(brief({ items: [ITEMS[0], { ...ITEMS[0], alt_text: 'Another' }] }), 'invalid_imagebrief', /same prompt/, 'two identical prompts are refused');
bad(brief({ items: [ITEMS[0], { ...ITEMS[0], prompt: '  ' + ITEMS[0].prompt.toUpperCase() + ' ' }] }), 'invalid_imagebrief', /same prompt/, 'identical prompts differing only in case and spacing are refused');
bad(brief({ assumptions: 'x' }), 'invalid_imagebrief', /assumptions/, 'assumptions must be a list');
bad(brief({ assumptions: Array.from({ length: 9 }, () => 'a') }), 'invalid_imagebrief', /assumptions/, 'nine assumptions are refused');
bad(brief({ assumptions: ['a'.repeat(201)] }), 'invalid_imagebrief', /assumption 1/, 'long assumption is refused');
bad(brief({ assumptions: [''] }), 'invalid_imagebrief', /assumption 1/, 'empty assumption is refused');
check(gen(brief({ assumptions: undefined })).ok, 'assumptions are optional');

// ---------- prompt rules: people, places, logos, text, links ----------
bad(withItem({ prompt: 'A photo of Narendra Modi at a podium' }), 'image_real_person', /named person or place/, 'a named person is refused');
bad(withItem({ prompt: 'portrait of Dr. Anita Rao smiling' }), 'image_real_person', null, 'a titled named person is refused');
bad(withItem({ prompt: 'A picture of Mount Everest at dawn' }), 'image_real_person', null, 'a named place is refused (generic scenes only)');
check(gen(withItem({ prompt: 'A photo of a mountain at dawn' })).ok, 'a generic photo request is accepted');
check(gen(withItem({ prompt: 'An image of class 12 students studying' })).ok, '"class 12 students" is not read as a person');
check(gen(withItem({ prompt: 'A picture of two friends laughing' })).ok, 'a generic picture of friends is accepted');
bad(withItem({ prompt: 'Draw the Google logo on a notebook' }), 'image_logo', /logo/, 'a logo request is refused');
bad(withItem({ prompt: 'A mug with a brand mark on it' }), 'image_logo', null, 'a brand mark is refused');
bad(withItem({ prompt: 'A poster that says "Study Hard" in bold letters' }), 'image_text', /words written inside/, 'quoted text in the picture is refused');
bad(withItem({ prompt: 'A sign reading “Open Now” above a door' }), 'image_text', null, 'curly-quoted sign text is refused');
check(gen(withItem({ prompt: 'A poster with bold colours and a rising sun' })).ok, 'a poster without quoted text is accepted');
check(gen(withItem({ prompt: 'A student says hello to a friend' })).ok, '"says" without quoted text is accepted');
bad(withItem({ prompt: 'A phone showing https://example.com' }), 'image_links', /web address/, 'a link in the prompt is refused');
bad(withItem({ prompt: 'A banner reading visit www.site.org' }), 'image_links', null, 'a www address is refused');
bad(withItem({ alt_text: 'Photo of Albert Einstein' }), 'image_real_person', null, 'the rules also apply to alt text');
bad(withItem({ style_notes: 'In the style of the Nike logo' }), 'image_logo', null, 'the rules also apply to style notes');
bad(withItem({ purpose: 'See https://x.com' }), 'image_links', null, 'the rules also apply to purpose');
check(C.imagePromptProblem('a quiet library') === null && C.imagePromptProblem('photo of Rahul Dravid').code === 'image_real_person', 'imagePromptProblem is exported and reusable');
check(C.imagePromptProblem(undefined) === null && C.imagePromptProblem(null) === null, 'imagePromptProblem tolerates missing input');

// ---------- hostile and malformed input ----------
for (const evil of ['<script>alert(1)</script>', '=HYPERLINK("http://x")', '</w:t><w:t>', '& < > "', '\u0000bad', '😀 emoji scene']) {
  let r; try { r = gen(withItem({ prompt: 'A scene ' + evil })); } catch (e) { r = { ok: false, code: 'THREW', message: String(e) }; }
  check(r.ok === true || (r.ok === false && r.code !== 'THREW'), 'hostile text never crashes: ' + JSON.stringify(evil));
}
let bigPdf; try { bigPdf = gen(brief({ items: Array.from({ length: 8 }, (_, i) => ({ purpose: 'Image ' + i, prompt: ('Scene ' + i + ' ').repeat(80).slice(0, 600), alt_text: 'x'.repeat(140), aspect: '16:9', style_notes: 'y'.repeat(200) })) }), 'pdf'); } catch (e) { bigPdf = { ok: false, message: String(e) }; }
check(bigPdf.ok, 'the largest allowed brief still writes a valid PDF: ' + (bigPdf.message || ''));

// ---------- contract routing ----------
const ctx = (id) => ({ conversationId: id });
const yes = ['create image prompts for my slides', 'write 5 image prompts for a poster', 'generate image prompts for my study deck', 'give me some midjourney prompts for a thumbnail', 'make prompts for the illustrations in my notes site', 'I need image prompts for my podcast cover', 'draft a picture brief for my newsletter', 'write dall-e prompts for 3 diagrams', 'suggest photo prompts for my profile page', 'list some illustration prompts for my story'];
yes.forEach((m) => { check(C.shouldOfferImageContract(m) && /"kind":"imagebrief"/.test(C.promptContract(m, ctx('c-img-' + m))), 'offers the image contract: ' + m); });
const no = ['how do I write good image prompts', 'what are image prompts', 'explain midjourney prompts', 'write an essay about image prompts', 'tips for photo prompts', 'make a deck with image prompts', 'make a reel with image prompts', 'make me a picture of a cat', 'what is a good bedtime', 'write a report on illustration prompts', 'create a spreadsheet of images', 'summary of the prompts for images', 'research image prompts'];
no.forEach((m) => { check(!C.shouldOfferImageContract(m) && !/"kind":"imagebrief"/.test(C.promptContract(m, ctx('c-no-' + m))), 'does not offer the image contract: ' + m); });
check(/"kind":"deck"|slide/i.test(C.promptContract('make a deck with image prompts', ctx('deck-wins'))), 'a deck request that mentions image prompts stays a deck');
check(/cover|Never ask for a picture of a named real person/.test(C.promptContract('create image prompts for my slides', ctx('c-rules'))), 'the contract states the safety rules');
check(!/CAT|VARC|DILR/.test(C.promptContract('create image prompts for my slides', ctx('c-cat'))), 'the contract is not CAT-specific');
check(/never promise|Do not promise the picture will be accurate/i.test(C.promptContract('create image prompts for my slides', ctx('c-honest'))), 'the contract forbids promising accuracy');

// ---------- store, edits, revisions ----------
const store = C.createStore();
const made = store.create({ ownerId: 'u1', format: 'docx', title: 'Pictures', content: brief() });
check(made.type === 'imagebrief', 'the store records the type as imagebrief');
const rev = store.addVersion(made.id, { ownerId: 'u1', format: 'docx', title: 'Pictures', content: brief({ title: 'Updated pictures' }) });
check(rev.ok !== false && made.versions.length === 2, 'a brief can be revised into a second version');
const wrong = store.addVersion(made.id, { ownerId: 'u1', format: 'docx', title: 'Pictures', content: { kind: 'document', blocks: [{ type: 'paragraph', text: 'x' }] } });
check(wrong.ok === false && wrong.code === 'type_mismatch', 'a brief cannot be turned into a plain document');
const block = (content, extra) => '[[MARG_FILE]]' + JSON.stringify({ format: 'docx', title: 'Pictures', filename: 'pictures.docx', content, ...(extra || {}) }) + '[[/MARG_FILE]]';
const prepared = C.prepareResponse('Here are your prompts.\n' + block(brief()), { conversationId: 'conv-img', messageId: 'msg-img' });
check(prepared.cards.length === 1 && /Pictures/.test(prepared.cards[0]) && !prepared.errors.length, 'a brief in a reply becomes one file card');
const badReply = C.prepareResponse('Prompts.\n' + block(withItem({ prompt: 'A photo of Narendra Modi' })), { conversationId: 'conv-img-bad', messageId: 'm2' });
check(badReply.cards.length === 0 && /could not be created/.test(badReply.visibleText), 'an invalid brief gives the existing friendly error and no card');
['make the prompts shorter', 'change image 2 to 9:16', 'add alt text to it', 'rewrite this', 'remove the last image', 'simplify the style notes', 'make it brighter'].forEach((m) => {
  const p = C.promptContract(m, ctx('conv-img'));
  check(/"kind":"imagebrief"/.test(p) && /artifactId/.test(p), 'edit follow-up revises the active brief: ' + m);
});
['create another image prompts brief for my reel', 'make a new picture brief', 'what is a good bedtime', 'add 2 and 3', 'change my study plan'].forEach((m) => { const p = C.promptContract(m, ctx('conv-img')); check(!/artifactId/.test(p), 'not an edit of the active brief: ' + m); });

// ---------- not CAT-specific ----------
check(gen(brief({ title: 'Portfolio page pictures', items: [{ purpose: 'Hero', prompt: 'A clean desk with a laptop showing a design sketch', alt_text: 'A desk with a laptop', aspect: '16:9' }] })).ok, 'a non-exam goal (profile building) works the same');

// ---------- review fixes: routing ----------
['make a quiz on this', 'can you add it to my study plan', 'how do I improve my prompt', 'explain this to me', 'what does this mean', 'make it into a deck', 'turn this into a mock test', 'add it to my notes', 'why is it like that', 'update my schedule with this'].forEach((m) => {
  const p = C.promptContract(m, ctx('conv-img'));
  check(!/IMAGE BRIEF/.test(p), 'a later non-picture message does not get the picture-brief contract: ' + m);
});
['make the images brighter', 'shorten it', 'make it shorter', 'change the aspect to 9:16', 'rewrite the alt text', 'fix the second prompt', 'update the thumbnail brief'].forEach((m) => {
  const p = C.promptContract(m, ctx('conv-img'));
  check(/"kind":"imagebrief"/.test(p) && /artifactId/.test(p), 'a real edit still revises the brief: ' + m);
});
check(!/IMAGE BRIEF/.test(C.promptContract('shorten it a little bit and also make the whole thing a lot more simple for me please thanks', ctx('conv-img'))), 'a long message with no picture words is never treated as a short picture edit');
check(/IMAGE BRIEF/.test(C.promptContract('shorten it', ctx('conv-img'))), 'but a short pronoun edit still is');
['give me a writing prompt for a picture', 'write a picture prompt for my English paragraph', 'write a composition about this picture prompt', 'describe this picture prompt'].forEach((m) => {
  check(C.shouldOfferImageContract(m) === false, 'a writing-practice request is not an image-brief request: ' + m);
});
check(C.shouldOfferImageContract('write 3 image prompts for my slides') === true && C.shouldOfferImageContract('give me a midjourney prompt for a quiet library') === true, 'real image-prompt requests are still recognised');

// ---------- review fixes: logo wording ----------
['a logo-free poster of a quiet library', 'a clean desk with no logo on the laptop', 'a notebook without any logos', 'a trademark-free abstract pattern'].forEach((p) => check(C.imagePromptProblem(p) === null, 'a request to leave logos out is not refused: ' + p));
['a poster with the Nike logo', 'a laptop with a logo on it', 'no logo on the desk but add the Google logo', 'a brand mark in the corner', 'a logo-free poster with a trademark in the corner'].forEach((p) => check(C.imagePromptProblem(p) && C.imagePromptProblem(p).code === 'image_logo', 'a real logo request is still refused: ' + p));
// ---------- review fixes: the word "prompt" alone ----------
['add a prompt for my essay', 'change the writing prompt', 'update the discussion prompt for GD', 'make the essay prompt harder', 'add a prompt for my interview practice', 'rewrite this prompt for ChatGPT as a study plan'].forEach((m) => {
  check(!/IMAGE BRIEF/.test(C.promptContract(m, ctx('conv-img'))), 'a writing prompt is not a picture-brief edit: ' + m);
});
['make the prompts shorter', 'change the prompt for image 2', 'fix the second prompt', 'update the image prompt', 'make the picture prompts simpler'].forEach((m) => {
  check(/IMAGE BRIEF/.test(C.promptContract(m, ctx('conv-img'))), 'a picture-prompt edit still revises the brief: ' + m);
});

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version: 1, status: 'passed', assertionCount: assertions, failedAssertions: 0, skippedAssertions: 0 })}`);
