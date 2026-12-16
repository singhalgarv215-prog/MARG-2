import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('./marg-canvas.js');
let assertions = 0;
const check = (v, m) => { assertions += 1; assert.ok(v, m); };
const eq = (a, b, m) => { assertions += 1; assert.deepEqual(a, b, m); };

const BEATS = [
  { start: 0, end: 4, voiceover: 'Most people study the wrong way.', visual: 'Close-up, you at a desk, looking at the camera', on_screen_text: 'Study smarter' },
  { start: 4, end: 20, voiceover: 'Pick one topic, set a twenty minute timer, and close every other tab before you begin.', visual: 'Screen recording of the timer starting', on_screen_text: '20 minutes, one topic' },
  { start: 20, end: 38, voiceover: 'When it rings, write three lines from memory, then check your notes for what you missed.', visual: 'Hand writing in a notebook', on_screen_text: 'Recall, then check' },
  { start: 38, end: 45, voiceover: 'Try it tonight and tell me how it went.', visual: 'You smiling, pointing at the comments', on_screen_text: '' },
];
const pack = (extra) => ({
  kind: 'reelpack', title: 'Study smarter in 20 minutes', platform: 'reels', length_seconds: 45, audience: 'Class 12 students who study for hours but forget',
  hook: 'Most people study the wrong way.', beats: BEATS.map((b) => ({ ...b })),
  captions: { short: 'One timer, one topic. Try it tonight.', long: 'A simple recall routine. Set a timer, write what you remember, then check your notes.' },
  hashtags: ['#studytips', '#class12', '#studywithme'], posting_checklist: ['Watch it once with the sound off', 'Check the on-screen text is readable on a phone', 'Add the caption and hashtags'], assumptions: ['You film vertically on a phone'], ...(extra || {}),
});
const gen = (content, format = 'docx', title = 'Study reel') => C.generate({ format, title, content });
const bad = (content, code, re, msg) => { let r; try { r = gen(content); } catch (e) { r = { ok: false, code: 'THREW', message: String(e) }; } check(r.ok === false && r.code === code && (!re || re.test(r.message)), msg + ' [' + r.code + ': ' + (r.message || '').slice(0, 140) + ']'); };

// ---------- registration and every format ----------
check(C.TYPES.reelpack && C.TYPES.reelpack.formats.join() === 'pdf,docx,txt,md,json', 'reelpack is a Canvas type written as pdf, docx, txt, md or json');
for (const f of ['docx', 'pdf', 'txt', 'md', 'json']) {
  const m = gen(pack(), f);
  check(m.ok && m.type === 'reelpack' && m.format === f, f + ' generates: ' + (m.message || ''));
  check(m.verification.filter((v) => v.status === 'fail').length === 0, f + ': no failed checks ' + JSON.stringify(m.verification.filter((v) => v.status === 'fail')));
}
check(gen(pack(), 'pptx').code === 'format_mismatch' && gen(pack(), 'xlsx').code === 'format_mismatch', 'a reel pack cannot be written as pptx or xlsx');
check(C.generate({ format: 'docx', title: 'x', content: { kind: 'document', blocks: [{ type: 'paragraph', text: 'hi' }] } }).type === 'document', 'ordinary documents are unchanged');

// ---------- the written pack contains the plan ----------
const txt = new TextDecoder().decode(gen(pack(), 'txt').bytes);
for (const part of ['Hook', 'Most people study the wrong way.', '0–4 s', '4–20 s', 'Pick one topic', 'Screen recording of the timer', '20 minutes, one topic', 'One timer, one topic', '#studytips', 'Watch it once with the sound off', 'Instagram Reels', '45 seconds', 'Class 12 students']) check(txt.includes(part), 'the text file includes: ' + part);
check(/not check|did not check|not been checked/i.test(txt), 'the written pack says what was not checked');
const md = new TextDecoder().decode(gen(pack(), 'md').bytes);
check(/^## Hook/m.test(md) && /^### Beat 1 · 0–4 s/m.test(md) && /^- Voiceover: Most people/m.test(md) && /^- Visual: /m.test(md), 'markdown has headings and one section per beat');
const reopened = C.reopen('docx', gen(pack(), 'docx').bytes);
check(reopened.ok && reopened.content.blocks.length > 8 && JSON.stringify(reopened.content).includes('Pick one topic'), 'the docx reopens with the plan inside');
const full = gen(pack(), 'json');
eq(JSON.parse(new TextDecoder().decode(full.bytes)).hook, 'Most people study the wrong way.', 'json keeps the structured pack');
check(C.previewText(pack()).includes('Pick one topic') && C.previewText(pack()).includes('0–4 s'), 'the preview text shows the plan');

// ---------- checks shown to the student ----------
const ids = gen(pack(), 'docx').verification.map((v) => v.id);
for (const id of ['reel_structure', 'reel_timing', 'reel_words', 'reel_unchecked']) check(ids.includes(id), 'check card has ' + id);
const wordsCheck = gen(pack(), 'docx').verification.find((v) => v.id === 'reel_words');
check(/spoken words/.test(wordsCheck.label) && /45 seconds fits about 112/.test(wordsCheck.detail), 'the word budget names the numbers: ' + wordsCheck.label + ' / ' + wordsCheck.detail);
const unchecked = gen(pack(), 'docx').verification.find((v) => v.id === 'reel_unchecked');
check(/facts/.test(unchecked.detail) && /perform|reach/.test(unchecked.detail) && /platform/.test(unchecked.detail), 'the card says facts, performance and platform rules were not checked');
check(!/will (?:go viral|perform|get views)/i.test(JSON.stringify(gen(pack(), 'docx').verification)), 'the card never promises reach');
const marked = pack(); marked.beats[1].voiceover = 'Most students forget 70 percent in a day [check this] so recall early.';
const mk = gen(marked, 'docx');
check(mk.ok && mk.verification.some((v) => v.id === 'review_markers' && /1 “\[check this\]” marker/.test(v.label)), 'a [check this] marker is counted on the card');
check(!ids.includes('review_markers'), 'no marker line when there are none');

// ---------- structure and limits ----------
bad({ ...pack(), platform: 'facebook' }, 'invalid_reelpack', /platform/i, 'an unknown platform is refused');
['reels', 'shorts', 'tiktok'].forEach((p) => check(gen(pack({ platform: p })).ok, p + ' is accepted'));
bad(pack({ length_seconds: 14 }), 'invalid_reelpack', /15/, 'under 15 seconds is refused');
bad(pack({ length_seconds: 91 }), 'invalid_reelpack', /90/, 'over 90 seconds is refused');
bad(pack({ length_seconds: 45.5 }), 'invalid_reelpack', /whole/i, 'a fractional length is refused');
bad(pack({ length_seconds: '45' }), 'invalid_reelpack', /length/i, 'a string length is refused');
bad(pack({ title: '' }), 'invalid_reelpack', /title/i, 'a title is required');
bad(pack({ audience: '' }), 'invalid_reelpack', /audience/i, 'an audience is required');
bad(pack({ hook: '' }), 'invalid_reelpack', /hook/i, 'a hook is required');
bad(pack({ beats: [] }), 'invalid_reelpack', /beat/i, 'no beats is refused');
bad(pack({ extra_key: 1 }), 'invalid_reelpack', /extra_key|unknown/i, 'stray top-level keys are refused');
bad(pack({ captions: { short: 'a', long: 'b', surprise: 'c' } }), 'invalid_reelpack', /captions/i, 'stray caption keys are refused');
bad(pack({ captions: { short: '', long: '' } }), 'invalid_reelpack', /caption/i, 'a short caption is required');
bad(pack({ captions: { short: 'x'.repeat(151), long: '' } }), 'invalid_reelpack', /150/, 'the short caption is limited');
bad(pack({ captions: { short: 'ok', long: 'x'.repeat(1001) } }), 'invalid_reelpack', /1,?000/, 'the long caption is limited');
bad(pack({ posting_checklist: [] }), 'invalid_reelpack', /checklist/i, 'a checklist is required');
bad(pack({ posting_checklist: Array.from({ length: 11 }, (_, i) => 'step ' + i) }), 'invalid_reelpack', /10/, 'the checklist is limited to 10');
bad(pack({ assumptions: 'none' }), 'invalid_reelpack', /assumptions/i, 'assumptions must be a list');
bad(pack({ audience: 'x'.repeat(141) }), 'invalid_reelpack', /audience/i, 'a long audience is refused');
bad(pack({ title: 'x'.repeat(91) }), 'invalid_reelpack', /title/i, 'a long title is refused');

// beats
const many = Array.from({ length: 13 }, (_, i) => ({ start: i * 3, end: i * 3 + 3, voiceover: 'one', visual: 'shot', on_screen_text: '' }));
bad(pack({ length_seconds: 45, beats: many }), 'invalid_reelpack', /12/, 'more than 12 beats is refused');
check(gen(pack({ length_seconds: 36, beats: many.slice(0, 12) })).ok, 'exactly 12 beats is accepted');
const tweak = (i, patch) => { const p = pack(); p.beats[i] = { ...p.beats[i], ...patch }; return p; };
bad(tweak(0, { start: 1 }), 'reel_timing', /first beat/i, 'the first beat must start at 0');
bad(tweak(1, { start: 3 }), 'reel_timing', /beat 2/, 'overlapping beats are refused and named');
bad(tweak(2, { start: 19 }), 'reel_timing', /beat 3/, 'a beat that starts before the previous one ends is refused');
bad(tweak(1, { end: 4 }), 'reel_timing', /beat 2/, 'a beat that ends when it starts is refused');
bad(tweak(1, { end: 3 }), 'reel_timing', /beat 2/, 'a beat that ends before it starts is refused');
bad(tweak(3, { end: 46 }), 'reel_timing', /beat 4.*45/, 'a beat past the length is refused with the length');
bad(tweak(0, { start: '0' }), 'reel_timing', /beat 1/, 'string times are refused');
bad(tweak(0, { end: NaN }), 'reel_timing', /beat 1/, 'NaN times are refused');
bad(tweak(0, { start: -1 }), 'reel_timing', /beat 1/, 'negative times are refused');
check(gen((() => { const p = pack(); p.beats[2] = { ...p.beats[2], start: 21 }; return p; })()).ok, 'a pause between beats is allowed');
bad(tweak(1, { voiceover: 'a '.repeat(151) }), 'invalid_reelpack', /300/, 'voiceover is limited to 300 characters per beat');
bad(tweak(1, { visual: '' }), 'invalid_reelpack', /visual/i, 'every beat needs a visual');
bad(tweak(1, { visual: 'v'.repeat(201) }), 'invalid_reelpack', /200/, 'a long visual is refused');
bad(tweak(1, { on_screen_text: 't'.repeat(81) }), 'invalid_reelpack', /80/, 'long on-screen text is refused');
bad(tweak(1, { surprise: 1 }), 'invalid_reelpack', /beat 2/, 'stray beat keys are refused');
check(gen(tweak(1, { voiceover: '' })).ok, 'a beat with no voiceover (visual only) is allowed');
check(gen((() => { const p = pack(); delete p.beats[3].on_screen_text; return p; })()).ok, 'on-screen text is optional');

// hook
bad(pack({ hook: 'one two three four five six seven eight nine ten eleven twelve thirteen' }), 'reel_hook', /13 words.*12/, 'a hook over 12 words is refused with the count');
check(gen(pack({ hook: 'one two three four five six seven eight nine ten eleven twelve' })).ok, 'a 12-word hook is accepted');
bad(pack({ hook: 'x'.repeat(141) }), 'reel_hook', /140/, 'a very long single-word hook is refused');

// word budget
const wordy = pack(); wordy.beats[1].voiceover = 'word '.repeat(60).trim(); wordy.beats[2].voiceover = 'word '.repeat(60).trim();
const wr = gen(wordy);
check(wr.ok === false && wr.code === 'reel_words' && /about \d+ words/.test(wr.message) && /45 seconds fits about 112/.test(wr.message), 'too many spoken words is refused with both numbers: ' + wr.message);
const edge = pack(); edge.length_seconds = 45; edge.beats = [{ start: 0, end: 45, voiceover: 'a '.repeat(112).trim(), visual: 'talking', on_screen_text: '' }]; edge.hook = 'w0 w1 w2';
check(gen(edge).ok, 'exactly the word budget (112 words in 45 seconds) is accepted');
edge.beats[0].voiceover += ' extra';
check(gen(edge).code === 'reel_words', 'one word over the budget is refused');
const short15 = pack({ length_seconds: 15, beats: [{ start: 0, end: 15, voiceover: 'a '.repeat(38).trim(), visual: 'x', on_screen_text: '' }], hook: 'w0 w1' });
check(gen(short15).code === 'reel_words' && /15 seconds fits about 37/.test(gen(short15).message), '15 seconds fits about 37 words');
const cjk = pack({ beats: [{ start: 0, end: 45, voiceover: Array.from({ length: 113 }, () => '词').join(' '), visual: 'x', on_screen_text: '' }], hook: 'w' });
check(gen(cjk).code === 'reel_words', 'words are counted by spaces, so 113 space-separated tokens is over');

// hashtags
bad(pack({ hashtags: Array.from({ length: 11 }, (_, i) => '#tag' + i) }), 'invalid_reelpack', /10/, 'more than 10 hashtags is refused');
bad(pack({ hashtags: ['studytips'] }), 'invalid_reelpack', /hashtag/i, 'a hashtag needs the # sign');
bad(pack({ hashtags: ['#study tips'] }), 'invalid_reelpack', /hashtag/i, 'a hashtag cannot hold a space');
bad(pack({ hashtags: ['#a', '#A'] }), 'invalid_reelpack', /twice|duplicate/i, 'duplicate hashtags are refused');
bad(pack({ hashtags: ['#' + 'a'.repeat(31)] }), 'invalid_reelpack', /hashtag/i, 'a very long hashtag is refused');
check(gen(pack({ hashtags: ['#पढ़ाई', '#étude'] })).ok === true, 'non-Latin and accented hashtags are accepted');
check(gen(pack({ hashtags: [] })).ok, 'hashtags are optional');

// links and promises
for (const [field, patch] of [['hook', { hook: 'Visit https://example.com now' }], ['voiceover', null], ['caption', { captions: { short: 'see www.example.com', long: '' } }], ['checklist', { posting_checklist: ['Open http://x.co first'] }], ['audience', { audience: 'readers of https://blog.example' }], ['hook', { hook: 'Visit www.mysite today' }]]) {
  const p = patch ? pack(patch) : tweak(1, { voiceover: 'Go to example.com/offer for the link https://a.b' });
  bad(p, 'reel_links', /web address|link/i, 'a web address in the ' + field + ' is refused');
}
check(gen(tweak(1, { voiceover: 'Say the site name out loud instead of a link.' })).ok, 'plain talk about links is fine');
for (const phrase of ['This will go viral.', 'This reel is guaranteed to go viral', 'You will get 100k views', 'This gets you 10,000 followers in a week', 'We guarantee reach', 'sure to go viral']) {
  bad(tweak(1, { voiceover: phrase }), 'reel_claims', /reach|views|viral|promis/i, 'promised reach is refused: ' + phrase);
}
bad(pack({ captions: { short: 'Guaranteed to blow up', long: '' } }), 'reel_claims', /reach|viral|promis/i, 'a promise in the caption is refused');
check(gen(tweak(1, { voiceover: 'Some videos go viral, most do not, so test it.' })).ok, 'honest talk about virality is allowed');
check(gen(pack({ hashtags: ['#viral'] })).ok, 'a plain #viral hashtag is not a promise');

// sanitising and safety
const hostile = pack({ title: 'Plan <script>alert(1)</script>', hook: 'Hello \u0000 there' });
const hm = gen(hostile, 'docx'); check(hm.ok || hm.code, 'hostile text does not crash');
const hostileTxt = gen(pack({ audience: '<img src=x onerror=1>' }), 'txt'); check(hostileTxt.ok && new TextDecoder().decode(hostileTxt.bytes).includes('<img src=x onerror=1>'), 'markup stays as plain text in the written file');
check(gen(pack({ beats: 'nope' })).code === 'invalid_reelpack' && gen(pack({ beats: [null] })).code === 'invalid_reelpack' && gen(pack({ beats: [[]] })).code === 'invalid_reelpack', 'malformed beats do not crash');
check(gen(null).ok === false && gen([]).ok === false, 'non-object content is refused');
const huge = pack({ posting_checklist: Array.from({ length: 10 }, () => 'p'.repeat(140)), captions: { short: 'y'.repeat(150), long: 'z'.repeat(1000) }, beats: Array.from({ length: 12 }, (_, i) => ({ start: i * 5, end: i * 5 + 5, voiceover: 'v '.repeat(10).trim(), visual: 'q'.repeat(200), on_screen_text: 'o'.repeat(80) })), length_seconds: 60, hook: 'a b', assumptions: Array.from({ length: 8 }, () => 'a'.repeat(200)) });
const hg = gen(huge, 'pdf'); check(hg.ok && hg.verification.every((v) => v.status !== 'fail'), 'a maximum-size pack fits in a PDF with no failed check: ' + (hg.message || JSON.stringify(hg.verification && hg.verification.filter((v) => v.status === 'fail'))));
const wide = pack({ title: 'Étude “smart” – plan', hook: 'Quoi de neuf ?' }); check(gen(wide, 'pdf').ok, 'accented text writes to PDF');
const emoji = pack({ hook: 'Study 🎬 now' }); const em = gen(emoji, 'pdf'); check(em.ok === false && em.code === 'pdf_unicode_unsupported', 'a PDF with unsupported characters is refused with the existing clear message');
check(gen(emoji, 'docx').ok, 'the same pack works as DOCX');

// ---------- review round: promises, links, pace, coverage, CJK ----------
for (const phrase of ['This will definitely blow up', 'It will definitely go viral', 'sure to blow up', 'This is 100% viral', 'Get 10x your views', 'This can get you 1 million views', 'You will get lakhs of views', "You'll get a thousand followers"]) {
  bad(tweak(1, { voiceover: phrase }), 'reel_claims', /reach|views|viral|promis/i, 'promised reach is refused: ' + phrase);
}
for (const phrase of ['How to get 1000 followers', 'It can take 2 views to learn', 'You can see 3 views per hour in analytics', 'I can make 5 subscribers happy', 'You will need 10 likes', 'There is no guarantee this works', 'I cannot guarantee results', "I can't guarantee anything", 'Our money-back guarantee is clear', 'This will not go viral, and that is fine', 'Some reels go viral but most do not']) {
  check(gen(tweak(1, { voiceover: phrase })).ok, 'honest sentence is accepted: ' + phrase);
}
for (const phrase of ['Visit mysite.xyz now', 'see example.page today', 'go to foo.store', 'open t.me/channel', 'bit.ly/abc is short', 'mysite.in/offer']) {
  bad(tweak(1, { voiceover: phrase }), 'reel_links', /web address|link/i, 'a web address is refused: ' + phrase);
}
for (const phrase of ['Ok.In summary, sleep early', 'Study.in the morning works', 'This works.me too', 'Do it.Co-op style', 'e.g. a timer']) {
  check(gen(tweak(1, { voiceover: phrase })).ok, 'a missing space after a full stop is not a web address: ' + phrase);
}
const paceBad = pack(); paceBad.beats = [{ start: 0, end: 2, voiceover: 'a '.repeat(100).trim(), visual: 'x', on_screen_text: '' }, { start: 2, end: 45, voiceover: 'ok', visual: 'y', on_screen_text: '' }];
const pb = gen(paceBad); check(pb.ok === false && pb.code === 'reel_words' && /beat 1 has about 100 spoken words, but its 2 seconds fits about 5 words/.test(pb.message), 'one beat with far too many words for its time is refused: ' + pb.message);
const paceEdge = pack(); paceEdge.beats = [{ start: 0, end: 4, voiceover: 'a b c d e f g h i j', visual: 'x', on_screen_text: '' }, { start: 4, end: 45, voiceover: 'ok', visual: 'y', on_screen_text: '' }];
check(gen(paceEdge).ok, 'a beat exactly at its pace (10 words in 4 seconds) is accepted');
paceEdge.beats[0].voiceover += ' k'; check(gen(paceEdge).code === 'reel_words', 'one word over a beat’s pace is refused');
const shortBeat = pack(); shortBeat.beats = [{ start: 0, end: 1, voiceover: 'one two three', visual: 'x', on_screen_text: '' }, { start: 1, end: 45, voiceover: 'ok', visual: 'y', on_screen_text: '' }];
check(gen(shortBeat).ok, 'a very short beat may still hold three words');
shortBeat.beats[0].voiceover = 'one two three four'; check(gen(shortBeat).code === 'reel_words', 'but not four');
const early = pack(); early.beats = [{ start: 0, end: 2, voiceover: 'Hi', visual: 'x', on_screen_text: '' }, { start: 2, end: 3, voiceover: 'bye', visual: 'y', on_screen_text: '' }];
const er = gen(early); check(er.ok === false && er.code === 'reel_timing' && /end at 3 s but the reel is 45 seconds.*at least 36/.test(er.message), 'beats that stop far short of the length are refused: ' + er.message);
const near = pack(); near.beats = [{ start: 0, end: 36, voiceover: 'Hello there', visual: 'x', on_screen_text: '' }]; check(gen(near).ok, 'beats that run to exactly 80% of the length are accepted');
near.beats[0].end = 35; check(gen(near).code === 'reel_timing', 'and 35 of 45 is refused');
const zh = pack({ length_seconds: 15, hook: '你好', beats: [{ start: 0, end: 15, voiceover: '这是一个很长很长的没有空格的中文口播内容'.repeat(10), visual: 'x', on_screen_text: '' }] });
check(gen(zh).code === 'reel_words', 'unspaced Chinese is counted by characters, not as one word');
check(gen(pack({ hook: '这是一个超过十二个词的很长很长很长很长很长很长很长很长的钩子文字内容在这里' })).code === 'reel_hook', 'a long unspaced hook is refused');
check(gen(pack({ length_seconds: 15, hook: '你好', beats: [{ start: 0, end: 15, voiceover: '大家好今天我们聊聊学习方法', visual: 'x', on_screen_text: '' }] })).ok, 'a short Chinese script is accepted');
const tfile = new TextDecoder().decode(gen(pack(), 'txt').bytes);
check(tfile.includes('Reel: Study smarter in 20 minutes'), 'the pack title is written inside the file');
check(/obvious promises of reach are rejected; this is a filter/.test(gen(pack()).verification.find((v) => v.id === 'reel_structure').detail), 'the card does not overclaim what the filter catches');

// pace: each beat fits its own time, but the 3-word minimum for very short beats must not let the total run over
const sum = pack(); sum.hook = 'Quick hook'; sum.beats = Array.from({ length: 11 }, (_, i) => ({ start: i, end: i + 1, voiceover: 'one two three', visual: 'x', on_screen_text: '' })).concat([{ start: 11, end: 45, voiceover: 'a '.repeat(80).trim(), visual: 'y', on_screen_text: '' }]);
const su = gen(sum); check(su.ok === false && su.code === 'reel_words' && /about 113 words/.test(su.message) && /45 seconds fits about 112/.test(su.message), 'every beat within its own pace but the total one word over is still refused: ' + su.message);
sum.beats[11].voiceover = 'a '.repeat(79).trim(); check(gen(sum).ok, 'and exactly the budget is accepted');

// ---------- contract: when it is offered ----------
const ctx = (id) => ({ conversationId: id });
const offered = (m) => /"kind":"reelpack"/.test(C.promptContract(m, ctx('reel-fresh-' + m.length + m.slice(0, 5))));
['make a reel about study tips', 'Create a 30 second reel on how to revise', 'write me a script for a youtube short', 'plan a tiktok for my coaching page', 'I need a reel script for my channel', 'can you draft a video script for instagram reels', 'give me a short video script on sleep', 'make 3 reels for my profile', 'generate a youtube shorts plan on saving money', 'storyboard a reel about my college day', 'make a pdf reel script about exams', 'script a Reel in Hindi', 'add a new reel about my hostel life', 'make a short video about sleep', 'write a reel script and give it as a docx'].forEach((m) => check(offered(m), 'offered: ' + m));
["I can't reel in my attention while studying", 'how long should reels be', 'I watch reels all day and cannot focus', 'make a short summary of this chapter', 'write an essay about reels and attention', 'my shorts are torn, make a shopping list', 'what is the reel size for instagram', 'create a study plan for CAT', 'make a presentation on reels', 'reel in the fish', 'plan how to reel in more followers on my page', 'draft a plan to reel in new clients', 'draft a short plan for tomorrow', 'make a short plan for my mock week', 'give me a short plan for DILR', 'make a plan to reduce reel time', 'write a short note on reel addiction', 'make a short script of this RC', 'write a short idea list', 'plan a short video lecture schedule', 'write a research report on Instagram reels engagement', 'make a short summary of reels research'].forEach((m) => check(!offered(m), 'not offered: ' + m));
const c = C.promptContract('make a reel about study tips', ctx('reel-c1'));
check(/\[\[MARG_FILE\]\]/.test(c) && /"format":"docx"/.test(c) && /15 to 90|15–90|15-90/.test(c) && /2\.5 words/.test(c) && /\[check this\]/.test(c) && /never promise|do not promise|no promise/i.test(c) && /12 words/.test(c), 'the contract states the format, limits, pace, markers and the no-promise rule');
check(!/CAT|VARC|DILR|\bQA\b/.test(c), 'the contract is not CAT-specific');
check(!/"kind":"deck"/.test(c), 'a reel request does not get the deck contract');
check(C.shouldOfferReelContract('make a presentation on reels') === false && C.shouldOfferReelContract('make a reel about sleep') === true, 'the reel check on its own leaves presentation requests to the deck contract');
check(C.shouldOfferReelContract('create slides for my reel') === false && !offered('plan my watching reels schedule') && !offered('write what I can reel in') && !offered('plan a talk about reels') && !offered('plan a reduced reel schedule') && !offered('write a report for my reel') && !offered('write an essay for my reel') && offered('write a brief reel script on sleep') && !offered('I want to watch reels for study ideas') && !offered('I need to stop scrolling reels'), 'watching or scrolling reels is not a request to make one');
check(!/"kind":"reelpack"/.test(C.promptContract('make a presentation on reels', ctx('reel-c2'))) && /"kind":"deck"/.test(C.promptContract('make a presentation on reels', ctx('reel-c2b'))), 'a presentation request still gets the deck contract');
check(!/"kind":"reelpack"/.test(C.promptContract('create a docx report of my reels plan', ctx('reel-c3'))), 'an explicit file-format request is not hijacked');

// ---------- end to end: reply -> card -> edit follow-ups ----------
const block = (content, extra) => '[[MARG_FILE]]' + JSON.stringify({ format: 'docx', title: 'Study reel', filename: 'study-reel.docx', content, ...(extra || {}) }) + '[[/MARG_FILE]]';
const prepared = C.prepareResponse('Here is your plan.\n' + block(pack()), { conversationId: 'conv-reel', messageId: 'msg-reel' });
check(prepared.cards.length === 1 && /Study reel/.test(prepared.cards[0]) && !prepared.errors.length, 'a reel pack in a reply becomes one file card');
const bareBad = C.prepareResponse('Plan.\n' + block(pack({ hook: 'a b c d e f g h i j k l m n' })), { conversationId: 'conv-reel-bad', messageId: 'm2' });
check(bareBad.cards.length === 0 && /could not be created/.test(bareBad.visibleText), 'an invalid pack gives the existing friendly error and no card');
const row = C.getArtifact ? null : null;
['change it to tiktok', 'rewrite this', 'make the hook shorter', 'shorten it', 'change the hashtags', 'make the voiceover simpler', 'add a beat about sleep', 'rewrite the caption', 'make beat 2 shorter', 'remove the last hashtag', 'make it 30 seconds', 'make the script more casual'].forEach((m) => check(/"kind":"reelpack"/.test(C.promptContract(m, ctx('conv-reel'))) && /artifactId/.test(C.promptContract(m, ctx('conv-reel'))), 'edit follow-up revises the pack: ' + m));
['make a new reel about sleep', 'make another reel for my channel', 'create a separate reel script for tiktok', 'what is a good bedtime', 'add 2 and 3', 'change my study plan'].forEach((m) => { const p = C.promptContract(m, ctx('conv-reel')); check(!/artifactId/.test(p), 'not an edit of the active pack: ' + m); });
check(/"kind":"reelpack"/.test(C.promptContract('make a new reel about sleep', ctx('conv-reel'))) && !/artifactId/.test(C.promptContract('make a new reel about sleep', ctx('conv-reel'))), 'a new reel request gets a fresh (non-revision) contract');
const store = C.createStore();
const made = store.create({ ownerId: 'u1', format: 'docx', title: 'Reel', content: pack() });
check(made.type === 'reelpack', 'the store records the type as reelpack');
const rev = store.addVersion(made.id, { ownerId: 'u1', format: 'docx', title: 'Reel', content: pack({ hook: 'Study differently today.' }) });
check(rev.ok !== false && made.versions.length === 2, 'a reel pack can be revised into a second version');
const wrong = store.addVersion(made.id, { ownerId: 'u1', format: 'docx', title: 'Reel', content: { kind: 'document', blocks: [{ type: 'paragraph', text: 'x' }] } });
check(wrong.ok === false && wrong.code === 'type_mismatch', 'a reel pack cannot be turned into a plain document');

// ---------- not CAT-specific ----------
check(gen(pack({ title: 'My profile story', audience: 'Hiring managers in design', hook: 'I changed careers at thirty.' })).ok, 'a non-exam goal (profile building) works the same');

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version: 1, status: 'passed', assertionCount: assertions, failedAssertions: 0, skippedAssertions: 0 })}`);
