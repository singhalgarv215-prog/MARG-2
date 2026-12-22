import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('./marg-sources.js');
const read = (file) => fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8');

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }

const payload = {
  candidates: [{
    groundingMetadata: {
      webSearchQueries: ['education loan abroad interest rates 2026', 'education loan abroad interest rates 2026', ' collateral free loan limit '],
      groundingChunks: [
        { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AAA', title: 'bankbazaar.com' } },
        { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/BBB', title: 'RBI circular on education loans' } },
        { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AAA', title: 'bankbazaar.com' } },
        { web: { uri: 'javascript:alert(1)', title: 'evil' } },
        { web: { uri: 'http://insecure.example.com/x', title: 'insecure.example.com' } }
      ],
      groundingSupports: [
        { segment: { text: 'Rates start near 9 percent.' }, groundingChunkIndices: [0, 1] },
        { segment: { text: 'Collateral is not needed up to a limit.' }, groundingChunkIndices: [1] },
        { segment: { text: 'This sentence is not in the reply.' }, groundingChunkIndices: [0] },
        { segment: { text: 'Only an unsafe source backs this.' }, groundingChunkIndices: [3] }
      ]
    }
  }]
};

check('SR1 parse keeps unique https sources in order, numbers them from 1, and de-duplicates queries', () => {
  const info = S.parse(payload);
  assert.deepEqual(info.queries, ['education loan abroad interest rates 2026', 'collateral free loan limit']);
  assert.equal(info.sources.length, 2, 'duplicate redirect, javascript: and http: sources are dropped');
  assert.equal(info.sources[0].title, 'bankbazaar.com');
  assert.equal(info.sources[1].title, 'RBI circular on education loans');
  assert.ok(info.sources.every((s) => /^https:\/\//.test(s.uri)));
});

check('SR2 a payload with no search data gives an empty result and never throws', () => {
  for (const bad of [null, undefined, {}, { candidates: [] }, { candidates: [{}] }, { candidates: [{ groundingMetadata: {} }] }]) {
    const info = S.parse(bad);
    assert.deepEqual([info.queries.length, info.sources.length, info.supports.length], [0, 0, 0]);
  }
});

check('SR3 annotate puts a citation marker after the sentence each source supports, before its full stop', () => {
  const info = S.parse(payload);
  const reply = 'Rates start near 9 percent. Collateral is not needed up to a limit. A closing line with no source.';
  const out = S.annotate(reply, info);
  assert.equal(out, 'Rates start near 9 percent[MARG_CITE:1,2]. Collateral is not needed up to a limit[MARG_CITE:2]. A closing line with no source.');
});

check('SR4 a supported sentence the reply no longer contains, or backed only by an unsafe source, gets no marker, and the text is otherwise unchanged', () => {
  const info = S.parse(payload);
  const reply = 'Nothing here matches. Only an unsafe source backs this.';
  assert.equal(S.annotate(reply, info), reply);
});

check('SR5 annotate is safe on empty input, caps the number of markers and never marks inside a code fence', () => {
  const info = S.parse(payload);
  assert.equal(S.annotate('', info), '');
  assert.equal(S.annotate('text', { sources: [], supports: [] }), 'text');
  const fenced = '```\nRates start near 9 percent.\n```';
  assert.equal(S.annotate(fenced, info), fenced);
  const many = { sources: info.sources, supports: Array.from({ length: 40 }, (_, i) => ({ text: 'Fact ' + i + '.', sources: [1] })) };
  const text = Array.from({ length: 40 }, (_, i) => 'Fact ' + i + '.').join(' ');
  assert.ok((S.annotate(text, many).match(/\[MARG_CITE:/g) || []).length <= 12);
});

check('SR6 encode and decode round-trip, and the older array-only format still decodes', () => {
  const info = S.parse(payload);
  const marker = S.encodeMarker(info);
  assert.match(marker, /^\[MARG_SOURCES:[^\]]+\]$/);
  const back = S.decodeMarker(marker.slice('[MARG_SOURCES:'.length, -1));
  assert.deepEqual(back.queries, info.queries);
  assert.deepEqual(back.sources.map((s) => s.uri), info.sources.map((s) => s.uri));
  const legacy = encodeURIComponent(JSON.stringify([{ title: 'Old', uri: 'https://old.example.com/a' }]));
  const old = S.decodeMarker(legacy);
  assert.equal(old.sources[0].title, 'Old');
  assert.deepEqual(old.queries, []);
  assert.deepEqual(S.decodeMarker('%%%not-json').sources, []);
});

check('SR6b a title with quotes, stars and brackets survives the marker and contains no character the text renderer would rewrite', () => {
  const info = { queries: ["what's *new* (2026)?"], sources: [{ title: "Bob's *guide* (2026)!", uri: 'https://a.example.com/it\'s' }] };
  const marker = S.encodeMarker(info);
  assert.ok(!/['*()!~]/.test(marker.slice('[MARG_SOURCES:'.length, -1)));
  const back = S.decodeMarker(marker.slice('[MARG_SOURCES:'.length, -1));
  assert.equal(back.sources[0].title, "Bob's *guide* (2026)!");
  assert.equal(back.queries[0], "what's *new* (2026)?");
});

check('SR7 render turns markers into numbered links to the right source, escapes text, and removes a marker with no matching source', () => {
  const info = { queries: [], sources: [{ title: 'A <b>site</b>', uri: 'https://a.example.com/x?y=1&z=2' }, { title: 'B', uri: 'https://b.example.com' }] };
  const html = S.renderCitations('One[MARG_CITE:1,2]. Two[MARG_CITE:9].', info);
  assert.match(html, /<a class="marg-cite" href="https:\/\/a\.example\.com\/x\?y=1&amp;z=2"[^>]*>1<\/a>/);
  assert.match(html, />2<\/a>/);
  assert.ok(!/MARG_CITE/.test(html), 'unknown index removed, none left raw');
  assert.ok(!/<b>site/.test(html), 'title is escaped');
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /target="_blank"/);
});

check('SR8 the research box lists what was searched and each site read, escapes everything, and is empty when there is nothing', () => {
  const info = S.parse(payload);
  const box = S.renderResearchBox(info);
  assert.match(box, /Searched the web/);
  assert.match(box, /education loan abroad interest rates 2026/);
  assert.match(box, /bankbazaar\.com/);
  assert.match(box, /2 sources/);
  assert.equal(S.renderResearchBox({ queries: [], sources: [] }), '');
  const hostile = S.renderResearchBox({ queries: ['<script>x</script>'], sources: [{ title: '"><img src=x>', uri: 'https://ok.example.com' }] });
  assert.ok(!/<script>|<img/.test(hostile));
});

check('SR9 searching is on for a real research question and off for small talk, sums, short replies, writing tasks, photos and personal mock results', () => {
  const app = read('marg-app.js');
  function extract(name) {
    const start = app.search(new RegExp('\\nfunction ' + name + '\\('));
    assert.ok(start >= 0, 'missing ' + name);
    let i = app.indexOf('{', start), depth = 0;
    for (; i < app.length; i += 1) { if (app[i] === '{') depth += 1; if (app[i] === '}') { depth -= 1; if (depth === 0) break; } }
    return app.slice(start + 1, i + 1);
  }
  const ctx = vm.createContext({});
  ['isPersonalMockPerformanceQuestion', 'isResearchWorthyQuestion', 'isReferenceCreationRequest', 'isBusinessInvestigation', 'shouldUseWebGrounding'].forEach((n) => vm.runInContext(extract(n), ctx));
  const g = (m, d) => ctx.shouldUseWebGrounding(m, d);
  assert.equal(g('Compare the pros and cons of education loans from public and private banks for an MBA abroad'), true);
  assert.equal(g('What are the eligibility rules for the new startup India seed fund scheme?'), true);
  assert.equal(g('How does a heat pump actually work and is it worth installing in a cold climate?'), true);
  assert.equal(g('hi'), false);
  assert.equal(g('thanks, that helps a lot'), false);
  assert.equal(g('What is 17 + 25?'), false);
  assert.equal(g('yes please do that for me now'), false);
  assert.equal(g('Write a polite email asking my supplier for a revised delivery date next week', { deliverableType: 'email' }), false);
  assert.equal(g('Can you write a polite email asking my supplier for a revised delivery date next week?', { deliverableType: 'email' }), false, 'a writing task phrased as a question still does not search');
  assert.equal(g('What does this photo of my notes say about the topic we discussed earlier today?', { hasImage: true }), false);
  assert.equal(g('I feel really stuck and tired of studying every single day, what should I do about it?'), false, 'a personal feeling is not a research question');
  assert.equal(g('I am thinking of switching careers, what is the average salary and demand for data analysts in India right now?'), true, 'a first-person question that asks for outside facts is researched');
  assert.equal(g('I scored 70 in my AIMCAT and got 60 percentile, how can I improve my score next time?'), false);
});

check('SR11 end to end: search data -> saved reply with markers -> what the student sees (box, numbered links, no raw markers); an old saved reply still renders', () => {
  const app = read('marg-app.js');
  function extract(name) {
    const start = app.search(new RegExp('\\nfunction ' + name + '\\('));
    let i = app.indexOf('{', start), depth = 0;
    for (; i < app.length; i += 1) { if (app[i] === '{') depth += 1; if (app[i] === '}') { depth -= 1; if (depth === 0) break; } }
    return app.slice(start + 1, i + 1);
  }
  const ctx = vm.createContext({ MargSources: S, MARG_GROUNDING_SOURCE_PATTERN: /\[MARG_SOURCES:([^\]]+)\]/g, ensureMentorRichTextStyles() {}, escapeChatHtml: (s) => String(s) });
  ['getGeminiGroundingSources', 'appendGroundingSources', 'renderGroundingSourcesForChat'].forEach((n) => vm.runInContext(extract(n), ctx));
  const reply = 'Rates start near 9 percent. Collateral is not needed up to a limit.';
  const saved = ctx.appendGroundingSources(reply, payload);
  assert.match(saved, /percent\[MARG_CITE:1,2\]\./);
  assert.match(saved, /\n\n\[MARG_SOURCES:[^\]]+\]$/);
  const html = ctx.renderGroundingSourcesForChat('<div class="mentor-rich"><div class="mentor-paragraph">' + saved.replace('\n\n', '</div><div class="mentor-paragraph">') + '</div></div>');
  assert.ok(html.startsWith('<details class="marg-research"'), 'research box comes first');
  assert.equal((html.match(/class="marg-cite"/g) || []).length, 3);
  assert.ok(!/MARG_CITE|MARG_SOURCES/.test(html));
  const legacy = '<div>Old answer.</div><div>[MARG_SOURCES:' + encodeURIComponent(JSON.stringify([{ title: 'Old', uri: 'https://old.example.com/a' }])) + ']</div>';
  const old = ctx.renderGroundingSourcesForChat(legacy);
  assert.match(old, /Old/);
  assert.ok(!/MARG_SOURCES/.test(old));
  assert.equal(ctx.appendGroundingSources('Plain.', { candidates: [{}] }), 'Plain.', 'no search data leaves the reply untouched');
});

check('SR10 the app uses the module for sources, citations and the research box, and the page loads it and the build allowlists it', () => {
  const app = read('marg-app.js');
  assert.match(app, /MargSources\.annotate\(/, 'citations are added to the saved reply');
  assert.match(app, /MargSources\.renderCitations\(/);
  assert.match(app, /MargSources\.renderResearchBox\(/);
  assert.match(read('index.html'), /<script defer src="\/marg-sources\.js\?v=[^"]+"><\/script>/);
  assert.ok(JSON.stringify(JSON.parse(read('frontend-artifact.json'))).includes('marg-sources.js'));
  assert.match(app, /\.marg-cite\{/);
  assert.match(app, /\.marg-research\{/);
});

console.log('RESULT ' + checks + ' source-research checks passed (pure logic, extracted functions and source wiring; no live search)');
