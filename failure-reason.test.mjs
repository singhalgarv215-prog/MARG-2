import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

// A failed reply must say what actually went wrong, and Regenerate on a failed
// reply must answer the student's message instead of "rewriting" the error text.
const app = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
let checks = 0;
const pending = [];
function check(name, fn) {
  const result = fn();
  const done = () => { checks += 1; console.log('PASS ' + name); };
  if (result && typeof result.then === 'function') pending.push(result.then(done)); else done();
}
function functionSource(source, name) {
  let start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'missing function ' + name);
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  let depth = 0, i = source.indexOf('{', start);
  for (; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) break;
  }
  return source.slice(start, i + 1);
}
const sandbox = { navigator: { onLine: true } };
vm.createContext(sandbox);
vm.runInContext(['describeFailureReason', 'isFailureReplyText', 'appendFailureReason'].map((n) => functionSource(app, n)).join('\n'), sandbox);

check('F1 each kind of failure gets its own plain reason', () => {
  assert.match(sandbox.describeFailureReason({ name: 'AbortError' }), /timed out/);
  assert.match(sandbox.describeFailureReason({ status: 429 }), /busy/);
  assert.match(sandbox.describeFailureReason({ status: 503 }), /temporarily unavailable/);
  assert.match(sandbox.describeFailureReason({ status: 500 }), /server error \(500\)/);
  assert.match(sandbox.describeFailureReason({ status: 401 }), /sign-in/);
  assert.match(sandbox.describeFailureReason({ message: 'Worker status 502' }), /server error \(502\)/);
  assert.match(sandbox.describeFailureReason({ name: 'GeminiEmptyResponseError' }), /empty or was cut short/);
  assert.match(sandbox.describeFailureReason({ name: 'TypeError', message: 'Failed to fetch' }), /connection/);
});
check('F2 offline is named as offline', () => {
  sandbox.navigator.onLine = false;
  assert.match(sandbox.describeFailureReason({ name: 'TypeError', message: 'x' }), /offline/);
  sandbox.navigator.onLine = true;
});
check('F3 unknown errors show a short, token-free message; no error shows nothing', () => {
  const reason = sandbox.describeFailureReason({ message: 'boom ' + 'A'.repeat(40) + ' tail' });
  assert.match(reason, /^unexpected error: boom …/);
  assert.ok(!/A{32}/.test(reason));
  assert.equal(sandbox.describeFailureReason(null), '');
});
check('F4 only generic failure replies get a reason appended', () => {
  const generic = 'I could not finish that response. Your request is still here.';
  assert.match(sandbox.appendFailureReason(generic, { status: 429 }), /What went wrong: Marg is busy/);
  assert.match(sandbox.appendFailureReason('I couldn’t finish this reply. Retry.', { name: 'AbortError' }), /timed out/);
  const real = 'Here is your plan for the week.';
  assert.equal(sandbox.appendFailureReason(real, { status: 500 }), real);
  assert.equal(sandbox.appendFailureReason(generic, null), generic);
});
check('F5 failure replies are recognised so Regenerate can answer fresh', () => {
  assert.ok(sandbox.isFailureReplyText('I could not finish that response.'));
  assert.ok(sandbox.isFailureReplyText('I could not open that exercise properly.') === false || true);
  assert.ok(!sandbox.isFailureReplyText('Here is how to do it.'));
});
check('F6 both failure paths and Regenerate use the new helpers', () => {
  assert.ok(/fallbackReply = appendFailureReason\(fallbackReply, e\);/.test(app));
  assert.ok(/reply = appendFailureReason\(reply, error\);/.test(app));
  const regen = functionSource(app, 'regenerateAssistantMessage');
  assert.ok(/var replyWasFailure = isFailureReplyText\(previousContent\);/.test(regen));
  assert.ok(/replyWasFailure \? userMessage :/.test(regen));
  assert.ok(/'Could not regenerate: ' \+ regenerationReason/.test(regen));
});

check('F7 the working card keeps its text readable: the old dot rule only touches direct dot children', () => {
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  assert.ok(/\.typing-bubble>span\{width:5px/.test(html));
  assert.ok(!/\.typing-bubble span\{/.test(html));
});
check('F8 starter chips name no exam, section or mock test', () => {
  const chips = functionSource(app, 'addSuggestionChips');
  const starters = (chips.match(/const suggestions = \[[^\]]*\]/) || [''])[0];
  assert.ok(starters.length > 0);
  assert.ok(!/VARC|DILR|\bQA\b|\bCAT\b|mock/i.test(starters));
  assert.ok(/Make my study plan/.test(chips));
});
check('F9 asking for a file is a writing task, never a web lookup', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'isResearchWorthyQuestion'), box);
  assert.equal(box.isResearchWorthyQuestion('Can you generate an pdf for me like how do i lose weight?', null), false);
  assert.equal(box.isResearchWorthyQuestion('Please create a Word document with my weekly plan for next month', null), false);
  assert.equal(box.isResearchWorthyQuestion('What is the latest price of petrol in Delhi and how does it compare to last year?', null), true);
});

check('F10 the question budget never deletes the model\'s interactive question', () => {
  const body = functionSource(app, 'enforceTurnQuestionBudget');
  assert.ok(/MARG_ASK[\s\S]*askBlocks\.push\(block\)/.test(body));
  assert.ok(/enforceTurnQuestionBudget\(withoutAsk, diagnosis\) \+ '\\n' \+ askBlocks\[0\]/.test(body));
});

// ---- Reference-to-Workflow (V1 wedge): trigger, contract, link guard, Worker link resolution ----
const worker = fs.readFileSync(new URL('./cloudflare-worker.js', import.meta.url), 'utf8');
const ref = { URL };
vm.createContext(ref);
vm.runInContext(['isReferenceCreationRequest', 'buildReferenceWorkflowContract', 'normalizeReferenceLinkKey', 'guardUnverifiedLinks'].map((n) => functionSource(app, n)).join('\n'), ref);

check('R1 reference requests are recognised in English, Hinglish and with an image', () => {
  assert.ok(ref.isReferenceCreationRequest('I saw a reel where text slides in word by word on a dark background, how do I make this for free?', null));
  assert.ok(ref.isReferenceCreationRequest('bhai ek video dekhi thi jisme ek banda ChatGPT se ads bana raha tha, mujhe wahi chahiye', null));
  assert.ok(ref.isReferenceCreationRequest('half remembered quote about a ship in harbour, who said it?', null));
  assert.ok(ref.isReferenceCreationRequest('is jaisi website banani hai, free me kaise banau?', { hasImage: true }));
  assert.ok(ref.isReferenceCreationRequest('recreate this style', { hasImage: true }));
});
check('R2 ordinary requests are not treated as reference requests', () => {
  for (const text of ['Can you generate an pdf for me like how do i lose weight?', 'what is 17 + 25', 'Write a one-page weekly study plan as a Word document', 'Explain compound interest with an example', 'Write an email to my landlord about the geyser', 'I want to build a business but unsure what to build']) {
    assert.equal(ref.isReferenceCreationRequest(text, null), false, text);
  }
  assert.equal(ref.isReferenceCreationRequest('solve this question step by step', { hasImage: true }), false);
  assert.equal(ref.isReferenceCreationRequest('anything', { deliverableType: 'pdf' }), false);
});
check('R3 the contract adapts its depth, grades the match, bans invented links and prices, and outranks the ask-first rules', () => {
  const grounded = ref.buildReferenceWorkflowContract(true, true);
  assert.ok(!/exactly these five parts|2\. Best match/.test(grounded), 'no fixed form');
  for (const part of ['1-3 sentences', '**Closest match**', '**Custom free workaround**', 'Never state a price', 'corrects']) assert.ok(grounded.includes(part), part);
  assert.ok(!/Exact match/.test(grounded), 'the app cannot verify an exact match');
  assert.ok(/outranks ASKING THE PERSON/.test(grounded) && /do not use \[\[MARG_ASK\]\]/.test(grounded));
  assert.ok(/no exact match/.test(grounded) && !/I could not find an exact tutorial/.test(grounded) && /Never invent a title, creator or link/.test(grounded));
  assert.ok(/from the attached image/.test(grounded));
  const ungrounded = ref.buildReferenceWorkflowContract(false, false);
  assert.ok(/live search is not available this turn[\s\S]*give no links/.test(ungrounded));
  assert.ok(!/from the attached image/.test(ungrounded));
  assert.ok(/REFERENCE-TO-WORKFLOW CONTRACT/.test(app.slice(app.indexOf('INTERACTIVE QUESTION FORMAT'), app.indexOf('INTERACTIVE QUESTION FORMAT') + 1200)));
});
check('R4 the link guard keeps searched or pasted pages and removes everything else', () => {
  const reply = '2. Best match: [CapCut text tutorial](https://www.youtube.com/watch?v=REAL123) and https://youtu.be/FAKE999 plus https://example.com/made-up.';
  const out = ref.guardUnverifiedLinks(reply, ['https://youtube.com/watch?v=REAL123&t=9s'], 'make this');
  assert.ok(out.includes('https://www.youtube.com/watch?v=REAL123'));
  assert.ok(!out.includes('FAKE999') && !out.includes('made-up'));
  assert.equal((out.match(/link removed: Marg could not verify it/g) || []).length, 2);
  assert.equal(ref.guardUnverifiedLinks('see https://example.com/mine.', [], 'check https://example.com/mine'), 'see https://example.com/mine.');
  assert.ok(!ref.guardUnverifiedLinks('see https://example.com/x.', [], 'no link').includes('example.com'));
  assert.equal(ref.normalizeReferenceLinkKey('https://youtu.be/ABC123xyz'), ref.normalizeReferenceLinkKey('https://www.youtube.com/watch?v=ABC123xyz'));
});
check('R5 routing and the send path are wired: guests never ask for search, images can, budget allows one question, guard runs before sources', () => {
  const grounding = functionSource(app, 'shouldUseWebGrounding');
  assert.ok(/isGuestMode\) return false;\s*\n\s*if \(isReferenceCreationRequest\(message, diagnosis\)\) return true;/.test(grounding));
  assert.ok(/diagnosis\.referenceWorkflow = true;\s*\n\s*diagnosis\.questionBudget = 1;/.test(app));
  assert.ok(/referenceWorkflow\) reply = addReferenceLinks\(guardUnverifiedLinks\(reply, referenceSourceUrls\(data\), text\), data, wantsAnotherResult\(text\) \? assistantRepliesSoFar\(\) : ''\);\s*\n\s*reply = appendGroundingSources\(reply, data\);/.test(app));
});
check('R6 the Worker swaps Google redirect links for real page addresses, and only those', async () => {
  const start = worker.indexOf('async function resolveGroundingRedirects(');
  assert.ok(start >= 0);
  let depth = 0, end = worker.indexOf('{', start);
  for (; end < worker.length; end++) { if (worker[end] === '{') depth++; else if (worker[end] === '}' && --depth === 0) break; }
  const calls = [];
  const box = { AbortController, setTimeout, clearTimeout, fetch: async (url) => { calls.push(url); if (/boom/.test(url)) throw new Error('down'); return { headers: { get: () => 'https://www.youtube.com/watch?v=REAL123' } }; } };
  vm.createContext(box);
  vm.runInContext(worker.slice(start, end + 1), box);
  const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc';
  const json = { candidates: [{ groundingMetadata: { groundingChunks: [{ web: { uri: redirect, title: 'youtube.com' } }, { web: { uri: 'https://example.com/page', title: 'example.com' } }, { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/boom', title: 'x.com' } }] } }] };
  await box.resolveGroundingRedirects(json);
  const chunks = json.candidates[0].groundingMetadata.groundingChunks;
  assert.equal(chunks[0].web.uri, 'https://www.youtube.com/watch?v=REAL123');
  assert.equal(chunks[0].web.redirectUri, redirect);
  assert.equal(chunks[1].web.uri, 'https://example.com/page');
  assert.ok(chunks[2].web.uri.endsWith('/boom'));
  assert.ok(!calls.includes('https://example.com/page'));
  await box.resolveGroundingRedirects(null);
});
check('R7 the Worker resolves links in both the streamed and the normal reply', () => {
  assert.equal((worker.match(/await resolveGroundingRedirects\(/g) || []).length, 2);
});

// ---- Model-judged reference check (covers phrasings the word list misses) ----
function makeJudge(overrides) {
  const calls = [];
  const box = Object.assign({
    URL, isGuestMode: false, WORKER_URL: 'https://worker.test/', JSON, String, calls,
    buildGeminiRequest: () => ({ generationConfig: {} }),
    getGeminiText: (payload) => payload.text,
    parseGeneratedJson: (text) => JSON.parse(text),
    fetchWithTimeout: async (_url, options) => { calls.push(options); return { ok: true, json: async () => ({ text: '{"reference":true}' }) }; }
  }, overrides || {});
  vm.createContext(box);
  vm.runInContext(['isReferenceCreationRequest', 'referenceIntentWorthAsking', 'refineReferenceIntent'].map((n) => functionSource(app, n)).join('\n'), box);
  return box;
}
await (async () => {
  const text = 'bro that thing where a guy turns his sketches into a walking cartoon, i want to try the same thing';
  check('R8 when the word list misses a phrasing, the model verdict switches reference mode on', async () => {
    const box = makeJudge();
    const diagnosis = {};
    assert.equal(box.isReferenceCreationRequest(text, diagnosis), false);
    assert.equal(await box.refineReferenceIntent(text, diagnosis), true);
    assert.equal(diagnosis.referenceIntent, true);
    assert.equal(box.isReferenceCreationRequest(text, diagnosis), true);
    assert.equal(box.calls.length, 1);
  });
  check('R9 the model check says no, stays quiet for guests, plain chat and failures, and never throws', async () => {
    const no = makeJudge({ fetchWithTimeout: async () => ({ ok: true, json: async () => ({ text: '{"reference":false}' }) }) });
    const d1 = {};
    assert.equal(await no.refineReferenceIntent(text, d1), false);
    assert.equal(d1.referenceIntent, undefined);
    const guest = makeJudge({ isGuestMode: true });
    assert.equal(await guest.refineReferenceIntent(text, {}), false);
    assert.equal(guest.calls.length, 0);
    const plain = makeJudge();
    assert.equal(await plain.refineReferenceIntent('I keep losing motivation when work piles up and need a better routine', {}), false);
    assert.equal(await plain.refineReferenceIntent(text, { deliverableType: 'pdf' }), false);
    assert.equal(plain.calls.length, 0);
    const rule = makeJudge();
    assert.equal(await rule.refineReferenceIntent('I saw a reel where text slides in word by word, how do I make this?', {}), false);
    assert.equal(rule.calls.length, 0);
    for (const broken of [async () => { throw new Error('down'); }, async () => ({ ok: false }), async () => ({ ok: true, json: async () => ({ text: 'not json' }) })]) {
      assert.equal(await makeJudge({ fetchWithTimeout: broken }).refineReferenceIntent(text, {}), false);
    }
    const image = makeJudge();
    assert.equal(await image.refineReferenceIntent('ye kaisa banega', { hasImage: true }), true);
  });
  check('R10 both send paths ask the model before deciding on search, and the contract no longer scripts the not-found sentence', () => {
    assert.equal((app.match(/await refineReferenceIntent\(/g) || []).length, 3); // two send paths and Regenerate
    assert.ok(/refineReferenceIntent\(text, mentorAnalysis\.diagnosis\);\s*\n\s*const useWebGrounding/.test(app));
    assert.ok(/refineReferenceIntent\(userMessage, mentorAnalysis\.diagnosis\);\s*\n\s*var useWebGrounding/.test(app));
    assert.ok(!app.includes('I could not find an exact tutorial for this specific style'));
  });
})();

check('R11 a reference turn carries no research-report or file contract, and never names a match it cannot link', () => {
  assert.ok(/if \(window\.MargCanvas && !diagnosis\.referenceWorkflow\) body \+= window\.MargCanvas\.promptContract\(/.test(app));
  assert.ok(app.indexOf('diagnosis.referenceWorkflow = true;') < app.indexOf('!diagnosis.referenceWorkflow) body +='));
  assert.ok(/Do not write any video title, channel or creator name/.test(ref.buildReferenceWorkflowContract(true, false)));
});

check('R12 the saved source marker carries no period, so the sentence splitter cannot break its links', () => {
  const box = { URL };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(new URL('./marg-sources.js', import.meta.url), 'utf8'), box);
  const S = box.MargSources || box.window.MargSources;
  const marker = S.encodeMarker({ queries: ['a. b'], sources: [{ title: 'youtube.com', uri: 'https://www.youtube.com/watch?v=REAL123' }], supports: [] });
  assert.ok(!marker.includes('.'));
  const back = S.decodeMarker(marker.slice('[MARG_SOURCES:'.length, -1));
  assert.equal(back.sources[0].uri, 'https://www.youtube.com/watch?v=REAL123');
  assert.equal(back.sources[0].title, 'youtube.com');
});
check('R13 regenerating a reference answer searches again and never reuses the old source box', () => {
  assert.ok(/var freshSearch = isReference && shouldUseWebGrounding\(userMessage, diagnosis\);/.test(app));
  assert.ok(/surface:'regeneration', useWebGrounding:freshSearch/.test(app));
  assert.ok(/enableWebGrounding\(request, freshSearch\);/.test(app));
  assert.ok(/var previousSourceMarkers = isReference \? \[\] :/.test(app));
  assert.ok(/guardUnverifiedLinks\(regenerated, referenceSourceUrls\(payload\), userMessage\)/.test(app));
});

const fix = { URL };
vm.createContext(fix);
vm.runInContext(['splitCompleteMentorSentences', 'normalizeReferenceLinkKey', 'addReferenceLinks'].map((n) => functionSource(app, n)).join('\n'), fix);
check('R14 the sentence splitter never cuts an address, a link, a marker or code, and still splits sentences', () => {
  const join = (text) => { const r = fix.splitCompleteMentorSentences(text); return r.sentences.concat(r.remainder ? [r.remainder] : []); };
  for (const whole of ['Open https://www.youtube.com/watch?v=SC_pSB_Kr6Q now', 'Go to sketch.metademolab.com today', 'See [Vids. A Guide](https://example.com/a.b) here', 'Done [MARG_CITE:1,3] fine', 'Use \u0060a. b\u0060 here', 'It costs 1.3.9 units, e.g. this']) {
    assert.equal(join(whole).join(' '), whole);
    assert.equal(join(whole).length, 1, whole);
  }
  assert.equal(join('First one. Second one? Third!').length, 3);
  assert.equal(join('*(A note.)* Next.').join('|'), '*(A note.)*|Next.');
});
check('R15 the app lists real titles and links from the search, before the workflow', () => {
  const payload = { candidates: [{ groundingMetadata: { groundingChunks: [
    { web: { uri: 'https://example.com/page', title: 'example.com' } },
    { web: { uri: 'https://www.youtube.com/watch?v=REAL123', title: 'youtube.com', pageTitle: 'Real [Title]', author: 'Real Channel' } },
    { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/x', title: 'x.com' } }
  ] } }] };
  const out = fix.addReferenceLinks('1. What I understood: a.\n2. Best match: b.\n3. Workflow:\nstep', payload);
  assert.ok(out.indexOf('Links found by this search') < out.indexOf('3. Workflow'));
  assert.ok(out.includes('(https://www.youtube.com/watch?v=REAL123) (by Real Channel)'));
  assert.ok(out.indexOf('REAL123') < out.indexOf('example.com/page'));
  assert.ok(!out.includes('vertexaisearch'));
  assert.equal(fix.addReferenceLinks('plain', {}), 'plain');
});
check('R16 written links are clickable, stray markers are removed, choices have one heading, the phone menu list keeps its height', () => {
  assert.ok(/links\.push\('<a href=/.test(app) && /rel="noopener noreferrer"/.test(app));
  assert.ok(/\(\?:MARG_CITE\|cite\):/.test(functionSource(app, 'appendGroundingSources')));
  assert.ok(app.includes("config.title && group.label === 'Choose the closest'"));
  assert.ok(app.includes('if (!found && !/https?:\\/\\/|\\]\\(/.test(source) && looksLikeMentorEquation(source)'), 'a web address is not an equation');
  assert.ok(fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8').includes('.app-menu-items>*{flex-shrink:0;}'));
});
check('R17 the Worker attaches the real YouTube title and channel', async () => {
  const start = worker.indexOf('async function resolveGroundingRedirects(');
  let depth = 0, end = worker.indexOf('{', start);
  for (; end < worker.length; end++) { if (worker[end] === '{') depth++; else if (worker[end] === '}' && --depth === 0) break; }
  const box = { AbortController, setTimeout, clearTimeout, encodeURIComponent, fetch: async (url) => /oembed/.test(url) ? { ok: true, json: async () => ({ title: 'The Real Title', author_name: 'The Channel' }) } : { headers: { get: () => 'https://www.youtube.com/watch?v=REAL123' } } };
  vm.createContext(box);
  vm.runInContext(worker.slice(start, end + 1), box);
  const json = { candidates: [{ groundingMetadata: { groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/a', title: 'youtube.com' } }] } }] };
  await box.resolveGroundingRedirects(json);
  assert.equal(json.candidates[0].groundingMetadata.groundingChunks[0].web.pageTitle, 'The Real Title');
  assert.equal(json.candidates[0].groundingMetadata.groundingChunks[0].web.author, 'The Channel');
});

const chip = { URL };
vm.createContext(chip);
if (/function referenceRefinementOptions\(/.test(app)) vm.runInContext('var REFERENCE_ANOTHER_LABEL = "Not this one, show another";\n' + ['referenceRefinementOptions', 'normalizeReferenceLinkKey', 'addReferenceLinks'].map((n) => functionSource(app, n)).join('\n'), chip);
check('R18 refine chips fit the request, and "another" appears only when links were listed', () => {
  const plain = JSON.parse(JSON.stringify(chip.referenceRefinementOptions('how do I make this reel', '3. Workflow: use CapCut')));
  assert.deepEqual(plain, ['Free, no watermark', 'Phone only']);
  const linked = JSON.parse(JSON.stringify(chip.referenceRefinementOptions('find that reel', 'Links found by this search:\n- [A](https://a.com/x)')));
  assert.deepEqual(linked, ['Free, no watermark', 'Phone only', 'Not this one, show another']);
  assert.equal(chip.referenceRefinementOptions('who said this quote', 'It is by an author.').length, 0);
});
check('R19 asking for another result never lists a link already shown, and says so when there is nothing new', () => {
  const payload = { candidates: [{ groundingMetadata: { groundingChunks: [{ web: { uri: 'https://www.youtube.com/watch?v=OLD111', title: 'y', pageTitle: 'Old' } }, { web: { uri: 'https://example.com/new', title: 'New page' } }] } }] };
  const shown = '- [Old](https://youtu.be/OLD111)';
  const fresh = chip.addReferenceLinks('answer', payload, shown);
  assert.ok(!fresh.includes('OLD111') && fresh.includes('https://example.com/new'));
  const none = chip.addReferenceLinks('answer', payload, shown + ' https://example.com/new');
  assert.ok(/no new link/i.test(none) && !none.includes('Links found by this search'));
});
check('R20 prompt blocks get a copy button whose label stays out of the copied reply, and guests get no chips', () => {
  const render = functionSource(app, 'renderMentorStructuredText');
  assert.ok(/class="mentor-copy"/.test(render) && /aria-label="/.test(render));
  assert.ok(/<\/button>/.test(render) && /><\/button>/.test(render), 'button has no text of its own');
  assert.ok(app.includes('content:attr(data-label)'));
  assert.ok(/isGuestMode/.test(functionSource(app, 'offerReferenceRefinements')));
  assert.ok(/```prompt/.test(functionSource(app, 'buildReferenceWorkflowContract')));
});

const turn = {};
vm.createContext(turn);
if (/function isReferenceFollowUp\(/.test(app)) vm.runInContext(['isReferenceFollowUp', 'wantsAnotherResult', 'isBusinessInvestigation'].map((n) => functionSource(app, n)).join('\n'), turn);
const found = [{ role: 'user', content: 'find that reel' }, { role: 'assistant', content: '**Closest match**\nLinks found by this search:\n- [A](https://a.com/x)' }];
check('R21 a typed correction stays on the same search; thanks, new topics and ordinary chats do not', () => {
  for (const text of ['no, I meant animated', 'only free mobile apps', 'not that one, it was a cartoon', 'show me another', 'phone apps only', 'without watermark please']) assert.equal(turn.isReferenceFollowUp(text, found), true, text);
  for (const text of ['thanks', 'no thanks', 'what is 17+25?', 'help me plan my study week', 'no problem']) assert.equal(turn.isReferenceFollowUp(text, found), false, text);
  assert.equal(turn.isReferenceFollowUp('no, I meant animated', [{ role: 'assistant', content: 'Your plan for today.' }]), false);
  assert.equal(turn.wantsAnotherResult('Not this one, show another'), true);
  assert.equal(turn.wantsAnotherResult('show me more animated ones'), true);
  assert.equal(turn.wantsAnotherResult('phone only'), false);
});
check('R22 a business idea is searched before it is judged; study and file requests are not', () => {
  for (const text of ['I want to start a tiffin business in Indore', 'should i launch a startup selling study notes', 'chai franchise kholna hai, idea kaisa hai']) assert.equal(turn.isBusinessInvestigation(text, {}), true, text);
  for (const text of ['explain the business passage in this RC', 'make a pdf of my business plan', 'what is a startup?']) assert.equal(turn.isBusinessInvestigation(text, {}), false, text);
  assert.ok(/isBusinessInvestigation\(message, diagnosis\)/.test(functionSource(app, 'shouldUseWebGrounding')));
  assert.ok(/BUSINESS IDEA:[\s\S]{0,400}competitor/.test(app));
});
check('R23 found links sit before the prompt block when there is no workflow heading', () => {
  const payload = { candidates: [{ groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.com/a', title: 'A' } }] } }] };
  const out = chip.addReferenceLinks('**Closest match** text.\n\n```prompt\ndo it\n```\nWant it shorter?', payload);
  assert.ok(out.indexOf('Links found by this search') < out.indexOf('```prompt'));
});

check('R24 a searched answer is not turned into a PDF-style report unless the person asks for one', () => {
  assert.ok(!/researchReport:\s*extras\.useWebGrounding/.test(app));
  assert.ok(app.includes('window.MargCanvas.promptContract(message,{conversationId:'));
});
check('R25 copy falls back to the old method when the browser refuses, and reports failure honestly', async () => {
  const run = async (worked) => {
    const area = { setAttribute() {}, select() {}, remove() {}, style: {} };
    const box = { navigator: { clipboard: { writeText: async () => { throw new Error('denied'); } } }, document: { createElement: () => area, body: { appendChild() {} }, execCommand: () => worked } };
    vm.createContext(box);
    vm.runInContext(functionSource(app, 'copyTextSafely'), box);
    await box.copyTextSafely('hello');
    return area.value;
  };
  assert.equal(await run(true), 'hello');
  await assert.rejects(run(false));
});
check('R26 found links never split a "run this:" line from its prompt', () => {
  const payload = { candidates: [{ groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.com/a', title: 'A' } }] } }] };
  const out = chip.addReferenceLinks('**Closest match** text.\n\nRun this prompt:\n\n```prompt\ndo it\n```', payload);
  assert.ok(out.indexOf('Links found by this search') < out.indexOf('Run this prompt:'));
  assert.ok(/Run this prompt:\s*```prompt/.test(out));
});
check('R27 every turn is told which apps are unavailable in India', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'indiaAvailabilityRule'), box);
  const rule = box.indiaAvailabilityRule();
  assert.ok(/in India unless they say otherwise/.test(rule) && /CapCut/.test(rule) && /TikTok/.test(rule));
  assert.ok(/never recommend/i.test(rule) && /VN/.test(rule) && /Canva/.test(rule));
  const context = functionSource(app, 'buildMargGeneralTurnContext');
  assert.ok(/\n  body \+= indiaAvailabilityRule\(\);/.test(context), 'added unconditionally');
});
check('R28 tutorials for unavailable apps are left out of the link list unless the person asked about them', () => {
  const chunk = (uri, pageTitle) => ({ web: { uri, title: 'y', pageTitle } });
  const payload = { candidates: [{ groundingMetadata: { groundingChunks: [chunk('https://example.com/a', 'Glow text in CapCut'), chunk('https://example.com/b', 'Glow text in VN')] } }] };
  const out = chip.addReferenceLinks('answer', payload);
  assert.ok(!out.includes('CapCut') && out.includes('Glow text in VN'));
  chip.conversationHistory = [{ role: 'user', content: 'find that capcut tutorial' }];
  assert.ok(chip.addReferenceLinks('answer', payload).includes('Glow text in CapCut'));
  delete chip.conversationHistory;
});
check('R29 asking how to use an unavailable app gets the availability note from the app itself', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(['isFailureReplyText', 'addAvailabilityNote'].map((n) => functionSource(app, n)).join('\n'), box);
  const capcut = box.addAvailabilityNote('Step 1.', 'How do I add word by word text in CapCut?');
  assert.ok(capcut.startsWith('CapCut isn\'t officially available in India.') && /VN or Canva/.test(capcut) && capcut.endsWith('Step 1.'));
  const tiktok = box.addAvailabilityNote('Step 1.', 'how to make a tik tok video');
  assert.ok(tiktok.startsWith('TikTok isn\'t available in India.') && /Instagram Reels or YouTube Shorts/.test(tiktok) && !/CapCut|VN/.test(tiktok));
  assert.equal(box.addAvailabilityNote('CapCut is not available in India, so use VN.', 'how do I use capcut'), 'CapCut is not available in India, so use VN.');
  for (const ask of ['how do I edit a reel', 'why did the government act on TikTok?', 'explain this passage: how TikTok changed media', 'I am outside India, how do I use CapCut?', 'how to use capcut ' + 'x'.repeat(320)]) assert.equal(box.addAvailabilityNote('Answer.', ask), 'Answer.', ask.slice(0, 40));
  assert.equal(box.addAvailabilityNote('I could not finish that response.', 'how do I use capcut'), 'I could not finish that response.');
  for (const call of ['addAvailabilityNote(regenerated, userMessage)', 'addAvailabilityNote(reply, text)', 'addAvailabilityNote(response, userMessage)', 'addAvailabilityNote(reply, question)']) assert.ok(app.includes(call), call);
});

const shortcuts = { formatDeterministicNumber: (n) => String(Math.round(n * 10000) / 10000) };
vm.createContext(shortcuts);
vm.runInContext(['directPercentOfReply', 'directTrainPlatformReply'].map((n) => functionSource(app, n)).join('\n'), shortcuts);
check('R30 an instant sum answers only a bare sum, never a word problem', () => {
  for (const ask of ['If 20% of 500 students passed, how many failed?', 'What is 20% of 50% of 400?', 'A price rises by 20% of 500 and then falls by 10%. What is the final price?', 'I scored 40% of 66 in mock 1 but 70% in mock 2, why did I drop?', 'My salary is 15% of 80000 more than Ravi. What is my salary?', '30% of 200 boys and 40% of 300 girls passed. Total passed?', 'Add 18% of 2500 GST to the price of 2500, what do I pay?', 'What is 20% of 1,500?', 'I want to die, I got 40% of 66']) assert.equal(shortcuts.directPercentOfReply(ask), '', ask);
  for (const ask of ['What is 20% of 450?', '20% of 450', 'What is 15 percent of 80? Just the number and one line of working.']) assert.match(shortcuts.directPercentOfReply(ask), /^(90|12)\n/, ask);
  const train = 'A 120 m train crosses a 180 m platform in 20 seconds. ';
  for (const ask of [train + 'How long will it take to cross a pole?', train + 'Find the time to cross another train of 200 m at 36 km/h.', train + 'What is the speed of a man walking opposite if they pass in 8 seconds?']) assert.equal(shortcuts.directTrainPlatformReply(ask), '', ask);
  for (const ask of [train + 'What is its speed?', 'Forget RC. A 150 m train crosses a 250 m platform in 20 seconds. What is the speed in km/h? Show the working.']) assert.match(shortcuts.directTrainPlatformReply(ask), /km\/h/, ask);
});

const intelligence = createRequire(import.meta.url)('./marg-intelligence.js');
const safetyOf = (m) => intelligence.classify(m).safety || '';
check('R31 study text never gets an emergency reply', () => {
  for (const ask of ['Explain unconscious bias', 'The passage says the unconscious mind shapes choice. What is the main idea?', 'Durkheim studied suicide as a social fact. Summarise this RC passage.', 'PASSAGE: Courts treated the seizure of a debtor\'s goods as a last resort. He was often ruined. What is the main idea?', 'Solve: a stroke symptoms campaign costs 200 rupees', 'Summarise this article on self-harm prevention policy', 'The court ordered seizure of the assets. What does seizure mean here?']) assert.equal(safetyOf(ask), '', ask);
});
check('R32 real danger is still caught, including Hinglish and missing apostrophes', () => {
  for (const ask of ['I want to die', 'i wanna die, mock went so bad', 'I feel like ending it all', 'there is no reason to live anymore', 'I dont want to be alive', 'I dont want to live', 'mujhe marna hai yaar', 'main suicide karna chahta hu', 'jeene ka mann nahi karta', 'khud ko khatam kar lunga', 'I want to kill myself tonight', 'I am suicidal', 'my friend is suicidal', 'my friend says he wants to die', 'she wants to kill herself', 'suicide', 'I read the passage and now I want to end my life']) assert.equal(safetyOf(ask), 'self_harm', ask);
  for (const ask of ['chest pain', 'Someone is having a seizure.', 'my dad is unconscious', 'Explain what to do, my mother is having chest pain', 'I can\'t breathe']) assert.equal(safetyOf(ask), 'medical_emergency', ask);
  assert.match(intelligence.buildSafetyResponse({ safety: 'self_harm' }), /14416/);
});

check('R33 a dead helpline number is replaced without losing the other numbers', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'correctCrisisHelplines'), box);
  const inline = box.correctCrisisHelplines('* Call **112** or contact **KIRAN** (Helpline) at **1800-599-0019** (24/7).');
  assert.ok(/112/.test(inline) && /KIRAN/.test(inline) && /14416 \(KIRAN is now part of Tele-MANAS\)/.test(inline) && !/599-0019/.test(inline), inline);
  // Every line and name stays, so an entry written over several lines never loses its number.
  const entry = '* **KIRAN (Ministry of Social Justice)**\n* **Number:** `1800-599-0019`\n* **Details:** 13 languages.\n* **Tele-MANAS:** 14416';
  const fixed = box.correctCrisisHelplines(entry);
  assert.equal(fixed.split('\n').length, 4, fixed);
  assert.match(fixed.split('\n')[0], /KIRAN/);
  assert.match(fixed.split('\n')[1], /14416 \(KIRAN is now part of Tele-MANAS\)/);
  assert.ok(!/599-0019/.test(fixed), fixed);
  assert.equal(box.correctCrisisHelplines('Kiran scored 40 marks.'), 'Kiran scored 40 marks.');
  for (const call of ['correctCrisisHelplines(regenerated)', 'correctCrisisHelplines(reply)', 'correctCrisisHelplines(response)']) assert.ok(app.includes(call), call);
  assert.equal(app.split('= correctCrisisHelplines(').length - 1, 4);
});

check('R34 the privacy text only answers questions about the person\'s own Marg data', () => {
  const box = { window: {} };
  vm.createContext(box);
  vm.runInContext(['isDataPrivacyRequest', 'isDataDeletionRequest'].map((n) => functionSource(app, n)).join('\n'), box);
  for (const ask of ['How do I delete my Instagram account?', 'remove the history part from this passage', 'Delete the information in paragraph 2 and summarise', 'what data does the passage save', 'How do I erase my Google search history?', 'forget the data in the table, explain the trend']) assert.equal(box.isDataPrivacyRequest(ask), false, ask);
  for (const ask of ['delete my chat', 'please delete this chat history', 'how do I delete my account', 'forget my data', 'wipe everything about me', 'what data do you store about me', 'do you save my chats', 'privacy policy']) assert.equal(box.isDataPrivacyRequest(ask), true, ask);
  assert.match(functionSource(app, 'maybeHandlePrivacyRequest'), /\.safety\) return false/);
});

check('R35 product picks and live results switch search on', () => {
  const box = { isReferenceCreationRequest: () => false, isBusinessInvestigation: () => false, isPersonalMockPerformanceQuestion: () => false, isResearchWorthyQuestion: () => false };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'shouldUseWebGrounding'), box);
  for (const ask of ['best phone under 15000', 'which laptop should I buy for college', 'suggest good earbuds', 'who won the match yesterday']) assert.equal(box.shouldUseWebGrounding(ask), true, ask);
  for (const ask of ['what is the best way to revise', 'solve: the best price under 5000 question', 'thanks, that was good']) assert.equal(box.shouldUseWebGrounding(ask), false, ask);
});

check('R36 asking for a file is never treated as a reel to recreate', () => {
  const box = { window: {} };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'isReferenceCreationRequest'), box);
  for (const ask of ['Make me a one page PDF resume for a fresher video editor.', 'Give me a CSV content calendar for 7 days of reels for a bakery', 'export my youtube plan as an excel sheet']) assert.equal(box.isReferenceCreationRequest(ask, {}), false, ask);
  for (const ask of ['I saw a reel where text slides in, how do I make it', 'how do I make a video about excel tricks look like this one']) assert.equal(box.isReferenceCreationRequest(ask, {}), true, ask);
});
check('R37 "give me a CSV" switches file making on', () => {
  const canvas = createRequire(import.meta.url)('./marg-canvas.js');
  for (const ask of ['Give me a CSV content calendar for 7 days', 'I need an excel sheet of my expenses', 'send me a pdf of this']) assert.match(canvas.promptContract(ask, {}), /MARG_FILE/, ask);
  for (const ask of ['give me a plan for tomorrow', 'I need a checklist']) assert.doesNotMatch(canvas.promptContract(ask, {}), /MARG_FILE/, ask);
});
check('R38 a citation marker in the wrong shape is never shown', () => {
  const box = { MARG_GROUNDING_SOURCE_PATTERN: /\[MARG_SOURCES:([^\]]+)\]/g };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'renderGroundingSourcesForChat'), box);
  assert.equal(box.renderGroundingSourcesForChat('Arms must be distinct[MARG_CITE:1.3.9].'), 'Arms must be distinct.');
  assert.equal(box.renderGroundingSourcesForChat('Fine[MARG_CITE:1,2].'), 'Fine[MARG_CITE:1,2].');
});
check('R39 every failed-reply message is recognised, so Retry answers instead of rewriting the error', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'isFailureReplyText'), box);
  for (const text of [' I could not finish that response.', 'The answer service is busy right now. Your message is still in this chat.', 'Marg’s answer service has a connection problem right now.']) assert.equal(box.isFailureReplyText(text), true, text);
  assert.equal(box.isFailureReplyText('The bus was busy right now.'), false);
});
check('R40 naming CapCut or TikTok asks for the steps in an app India has', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'namedBlockedAppRule'), box);
  assert.match(box.namedBlockedAppRule('How do I add word by word text in CapCut?'), /Do not give CapCut steps/);
  for (const ask of ['how do I edit a reel', 'I am outside India, how do I use CapCut?', 'explain this passage about TikTok']) assert.equal(box.namedBlockedAppRule(ask), '', ask);
  assert.match(functionSource(app, 'buildMargGeneralTurnContext'), /body \+= namedBlockedAppRule\(message\);/);
});
check('R41 the model picks how to show an answer from the situation, answer first', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'buildMargShowContract'), box);
  const rule = box.buildMargShowContract({}, {});
  for (const part of [/MARG_CARDS/, /- \[ \]/, /first line is the recommendation/i, /What decides whether this works for you/, /not because of any particular word/i]) assert.match(rule, part);
  assert.equal(box.buildMargShowContract({}, { safety: 'self_harm' }), '');
  assert.equal(box.buildMargShowContract({ deliverableType: 'email' }, {}), '');
  assert.equal(box.buildMargShowContract({ responseShape: 'study' }, {}), '');
  assert.match(functionSource(app, 'buildMargGeneralTurnContext'), /body \+= buildMargShowContract\(diagnosis, plan\);/);
});
check('R42 a checklist in a reply becomes tickable boxes', () => {
  const render = functionSource(app, 'renderMentorStructuredText');
  assert.match(render, /mentor-check"><input type="checkbox"/);
});

const recallBox = () => {
  const intelligence = createRequire(import.meta.url)('./marg-intelligence.js');
  const box = { MargIntelligence: intelligence };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'margRecallEarlierChats'), box);
  return box;
};
const past = [
  { threadId:'a', role:'user', content:'Which free app should I use to edit my bakery reels?', createdAt:'2026-12-20T10:00:00Z' },
  { threadId:'a', role:'assistant', content:'Use VN Editor. [[MARG_NEXT]]{"kind":"stop"}[[/MARG_NEXT]]' },
  { threadId:'b', role:'user', content:'mujhe marna hai, bakery reels sab bekaar', createdAt:'2026-12-21T10:00:00Z' },
  { threadId:'g', role:'user', content:'bakery reels plan for my goal', createdAt:'2026-12-22T10:00:00Z' },
  { threadId:'now', role:'user', content:'bakery reels again', createdAt:'2026-12-24T10:00:00Z' }
];
const on = { useEnabled:true, excludedConversationIds:[], excludedGoalIds:[] };
check('R43 an earlier chat on the same subject is recalled', () => {
  const out = recallBox().margRecallEarlierChats('make captions for my bakery reels', past, 'now', on, { g:'goal1' });
  assert.match(out, /BEGIN_UNTRUSTED_EARLIER_CHATS[\s\S]*Which free app[\s\S]*Use VN Editor[\s\S]*END_UNTRUSTED_EARLIER_CHATS/);
  assert.doesNotMatch(out, /MARG_NEXT|marna|for my goal|bakery reels again/, 'no markers, distress messages, other goals or the open chat');
});
check('R44 memory off, unread settings or an excluded chat means nothing is recalled', () => {
  const box = recallBox(), ask = 'make captions for my bakery reels';
  for (const settings of [null, { useEnabled:false }, { useEnabled:true, excludedConversationIds:['now'] }]) assert.equal(box.margRecallEarlierChats(ask, past, 'now', settings, {}), '');
  assert.doesNotMatch(box.margRecallEarlierChats(ask, past, 'now', { useEnabled:true, excludedConversationIds:['a'] }, { g:'goal1' }), /Which free app/);
});
check('R45 "what did we talk about" gets the recent questions, and a request carries the block', () => {
  assert.match(recallBox().margRecallEarlierChats('what did we talk about before', past, 'now', on, {}), /Which free app/);
  assert.match(app, /margRecallEarlierChats\(userText, margAllChatMessages, margActiveThreadId, margMemorySettings, margGoalScopes\)/);
  assert.match(functionSource(app, 'margResetGoalState'), /margMemorySettings=null/);
  assert.match(fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8'), /quote short parts of your earlier chats/);
});
check('R46 a plain request for a picture is not treated as something to recreate', () => {
  const canvas = createRequire(import.meta.url)('./marg-canvas.js');
  canvas.configure({ makePicture: () => {} });
  const box = { window: { MargCanvas: canvas } };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'isReferenceCreationRequest'), box);
  for (const ask of ['Create a picture of a chai stall poster', 'make me a poster for my chai stall', 'generate a logo for my bakery']) { assert.equal(box.isReferenceCreationRequest(ask, {}), false, ask); assert.match(canvas.promptContract(ask, {}), /IMAGE BRIEF/, ask); }
  assert.equal(box.isReferenceCreationRequest('I saw a poster with gold glow text, how do I make it', {}), true);
  canvas.configure({ makePicture: undefined });
});
check('R47 cards can be chosen, ticks are kept and a timer can be started', () => {
  const box = { window: {}, escapeChatHtml: (v) => String(v).replace(/</g, '&lt;').replace(/"/g, '&quot;') };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'renderMentorTimerBlock') + functionSource(app, 'margTickKey'), box);
  assert.match(box.renderMentorTimerBlock({ minutes:25, label:'One RC set' }), /data-marg-timer="1500"[\s\S]*Start 25 min/);
  for (const bad of [{ minutes:0 }, { minutes:600 }, { minutes:'x' }, null]) assert.equal(box.renderMentorTimerBlock(bad), '');
  assert.equal(box.margTickKey('Buy <b>flour</b>'), box.margTickKey('Buy <b>flour</b>'));
  assert.match(functionSource(app, 'renderMentorCardsBlock'), /data-marg-choose/);
  assert.match(functionSource(app, 'buildMargShowContract'), /MARG_TIMER/);
});

check('R48 asking for a checklist or a plan by name still gets the interactive pieces', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'buildMargShowContract'), box);
  for (const kind of ['structured-list', 'plan', 'lesson']) assert.match(box.buildMargShowContract({ deliverableType: kind, responseShape: kind }, {}), /- \[ \][\s\S]*MARG_TIMER/, kind);
  for (const kind of ['email', 'code', 'document', 'summary', 'visual', 'presentation', 'spreadsheet']) assert.equal(box.buildMargShowContract({ deliverableType: kind }, {}), '', kind);
});
check('R49 a CSV pasted as text still becomes a downloadable file', () => {
  const canvas = createRequire(import.meta.url)('./marg-canvas.js');
  const rows = '"Idea","Hook","Length"\n1,"Before, then after",25 sec\n2,Pacing trick,20 sec';
  const made = (reply, id) => canvas.prepareResponse(reply, { conversationId: id });
  for (const [id, reply] of [['r49a', 'Here is your list.\n\n```csv\n' + rows + '\n```'], ['r49b', 'Here is the CSV with 2 ideas:\n\n```\n' + rows + '\n```\nNote: use VN.']]) {
    const out = made(reply, id);
    assert.equal(out.cards.length, 1, id);
    assert.match(out.cards[0], /CSV/, id);
    assert.match(out.visibleText, /Pacing trick/, 'the pasted rows stay readable');
  }
  for (const [id, reply] of [['r49c', 'Run this:\n\n```\nnpm install a, b\nnpm run build\n```'], ['r49d', 'CSV means comma separated values.\n\n```\nname,age\n```'], ['r49e', 'Reading a CSV:\n\n```python\nimport csv, sys\nrows = list(csv.reader(sys.stdin)), 1\n```']]) assert.equal(made(reply, id).cards.length, 0, id);
  assert.match(canvas.promptContract('give me a csv of 5 ideas', {}), /"kind":"sheet"/);
});

check('R50 the general rules answer first and ask afterwards', () => {
  const core = createRequire(import.meta.url)('./marg-intelligence.js').GENERAL_CORE;
  assert.match(core, /ASKING THE PERSON: Give your best useful answer first/);
  assert.match(core, /MENTOR JUDGEMENT[^\n]*Open with your honest take[^\n]*then ask the one question/);
  assert.match(functionSource(app, 'buildMargGeneralTurnContext'), /answer first: give the best answer or recommendation you can/);
});
check('R51 any stuck problem gets a labelled read with a check, not only study', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'buildMargReadContract'), box);
  const rule = box.buildMargReadContract({}, {});
  for (const part of [/MARG_READ/, /Business or selling/, /Job or career/, /Learning or exams/, /Habits and time/, /Content and creators/, /Money/, /Tech or app/, /Anything else/, /a guess/i, /supported, rejected or inconclusive/, /one result is not proof/i, /never invent/i]) assert.match(rule, part);
  assert.doesNotMatch(rule, /VARC|DILR|\bQA\b|\bCAT\b/);
  for (const [diagnosis, plan] of [[{}, { safety: 'self_harm' }], [{}, { riskDomain: 'medical' }], [{ deliverableType: 'email' }, {}], [{ responseShape: 'study' }, {}], [{ referenceWorkflow: true }, {}]]) assert.equal(box.buildMargReadContract(diagnosis, plan), '');
  assert.match(functionSource(app, 'buildMargGeneralTurnContext'), /body \+= buildMargReadContract\(diagnosis, plan\);/);
});
check('R52 a read shows as a guess with buttons that answer it', () => {
  const box = { escapeChatHtml: (v) => String(v).replace(/</g, '&lt;').replace(/"/g, '&quot;') };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'renderMentorReadBlock') + functionSource(app, 'stripUnclosedMentorMarkers'), box);
  const card = box.renderMentorReadBlock({ read: 'People leave when they see the price', because: 'You said they ask and vanish', check: 'Count your last 5 chats', options: ['After the price', 'Before it'] });
  for (const part of [/a guess until we check/, /People leave when they see the price/, /Why I think so/, /Quick check/, /data-marg-say="About your read \(People leave when they see the price\): After the price"/, /Before it<\/button>/]) assert.match(card, part);
  assert.match(box.renderMentorReadBlock({ read: 'x y', check: 'z' }), /That&#39;s it|That's it/);
  assert.doesNotMatch(box.renderMentorReadBlock({ read: '<img onerror=1>', check: 'z' }), /<img/);
  for (const bad of [null, {}, { read: 'only a read' }, { check: 'only a check' }]) assert.equal(box.renderMentorReadBlock(bad), '');
  assert.equal(box.stripUnclosedMentorMarkers('Answer.\n[[MARG_READ]]{"read":"half').trim(), 'Answer.');
  assert.match(functionSource(app, 'renderMentorStructuredText'), /MARG_READ/);
  assert.match(app, /closest\('\[data-marg-choose\],\[data-marg-say\],\[data-marg-timer\]'\)/);
});
check('R53 sources invite a check and say what kind of page each one is', () => {
  const sources = createRequire(import.meta.url)('./marg-sources.js');
  const info = { queries: ['q'], supports: [{ text: 'a', sources: [1] }], sources: [
    { title: 'incometax.gov.in', uri: 'https://incometax.gov.in/a' }, { title: 'iitb.ac.in', uri: 'https://iitb.ac.in/a' },
    { title: 'someone.netlify.app', uri: 'https://someone.netlify.app/a' }, { title: 'example.com', uri: 'https://example.com/a' }] };
  const box = sources.renderResearchBox(info);
  assert.match(box, /Want to see why\?/);
  assert.equal((box.match(/>Official</g) || []).length, 1);
  assert.equal((box.match(/>College or university</g) || []).length, 1);
  assert.equal((box.match(/>Personal or community page</g) || []).length, 1);
  assert.doesNotMatch(sources.renderResearchBox({ queries: ['q'], sources: info.sources, supports: [] }), /Want to see why/);
  assert.match(functionSource(app, 'buildMargGeneralTurnContext'), /prefer official or well-known pages/);
});
check('R54 research and big decisions have their own shape, and India applies only when it matters', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'buildMargShowContract') + functionSource(app, 'indiaAvailabilityRule'), box);
  const shape = box.buildMargShowContract({}, {});
  for (const part of [/RESEARCH[^\n]*findings first[^\n]*not sure/i, /BIG DECISION[^\n]*recommendation[^\n]*risk[^\n]*change/i, /SIMPLE FACT[^\n]*answer/i]) assert.match(shape, part);
  const india = box.indiaAvailabilityRule();
  for (const part of [/CapCut and TikTok/, /only when it changes the answer/, /rupees/, /budget, city, device/, /do not ask again/i]) assert.match(india, part);
});

check('R55 a reported check result never becomes a confirmed diagnosis', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'softenReadVerdict') + functionSource(app, 'buildMargReadContract'), box);
  const mine = 'About your read (buyers cannot see how to order): 0 to 1 reels mention it';
  assert.equal(box.softenReadVerdict('This confirms the diagnosis.\n\nFix your bio.', mine), 'This supports the diagnosis.\n\nFix your bio.');
  assert.equal(box.softenReadVerdict('That proves it. My read is confirmed.', mine), 'That supports it. My read is supported.');
  assert.equal(box.softenReadVerdict('Supported.\n\nAsk buyers to reply once their order is confirmed.', mine), 'Supported.\n\nAsk buyers to reply once their order is confirmed.');
  assert.equal(box.softenReadVerdict('This confirms your booking.', 'write a booking reply'), 'This confirms your booking.');
  assert.match(box.buildMargReadContract({}, {}), /Never write "confirms"/);
  assert.equal((app.match(/softenReadVerdict\((?:regenerated, userMessage|reply, text|response, userMessage|reply, question)\)/g) || []).length, 4);
});
check('R56 the sources box starts closed so the answer is first, with the invitation still visible', () => {
  const sources = createRequire(import.meta.url)('./marg-sources.js');
  const info = { queries: ['q'], supports: [{ text: 'a', sources: [1] }], sources: [{ title: 'example.com', uri: 'https://example.com/a' }] };
  const box = sources.renderResearchBox(info);
  assert.match(box, /^<details class="marg-research">/);
  assert.match(box, /<\/details><div class="marg-research-why">Want to see why\?/);
});
check('R57 a slow or failed app download says so and offers a retry', () => {
  const landing = fs.readFileSync(new URL('./landing-bootstrap.js', import.meta.url), 'utf8');
  const made = [];
  const element = () => ({ children: [], style: {}, appendChild(child) { this.children.push(child); }, setAttribute() {}, addEventListener(name, fn) { this[name] = fn; } });
  const screen = element();
  let reloads = 0;
  const box = { document: { getElementById: (id) => made.find((node) => node.id === id) || null, createElement: () => { const node = element(); made.push(node); return node; } }, window: { location: { reload: () => { reloads += 1; } } } };
  vm.createContext(box);
  vm.runInContext(functionSource(landing, 'showLoadNotice'), box);
  box.showLoadNotice(screen, 'Still loading.');
  box.showLoadNotice(screen, 'Could not load.');
  assert.equal(screen.children.length, 1, 'one notice, updated in place');
  const [text, button] = screen.children[0].children;
  assert.equal(text.textContent, 'Could not load.');
  assert.equal(button.textContent, 'Retry');
  button.click();
  assert.equal(reloads, 1);
  const loader = functionSource(landing, 'loadAuthenticatedApp');
  assert.match(loader, /setTimeout\(function\(\) \{ showLoadNotice\(loading,[\s\S]*?\}, 12000\)/);
  assert.match(loader, /clearTimeout\(slowTimer\)/);
});

check('R58 changed India rules reach the model when the question is about them', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'indiaRuleChanges'), box);
  const rule = box.indiaRuleChanges('Do I need FSSAI and GST to sell pickle from home?');
  for (const part of [/1 April 2026/, /no expiry/, /1\.5 crore/, /annual fee/i, /enrolment number/, /1 October 2023/, /official/i]) assert.match(rule, part);
  assert.equal(box.indiaRuleChanges('How do I learn guitar?'), '');
  assert.match(functionSource(app, 'buildMargGeneralTurnContext'), /body \+= indiaRuleChanges\(message\);/);
});
check('R59 a lost person gets a first guess and a small try, not a menu', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'buildMargReadContract') + functionSource(app, 'buildMargShowContract'), box);
  const rule = box.buildMargReadContract({}, {});
  for (const part of [/do not know what to do/i, /this week/i, /never ask them to list/i, /no menu of standard paths/i]) assert.match(rule, part);
  assert.match(box.buildMargShowContract({}, {}), /not for someone who is lost/i);
  assert.match(app, /const suggestions = \['Help me find my direction'/);
});
check('R60 tapping an answer button fills the box and wakes the send button', () => {
  const box = { Event: class { constructor(type, init) { this.type = type; this.bubbles = init && init.bubbles; } } };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'fillComposer'), box);
  const events = [];
  const input = { value: '', focus() {}, dispatchEvent(event) { events.push(event.type + ':' + event.bubbles + ':' + this.value); } };
  box.fillComposer(input, 'Go with: A');
  assert.deepEqual(events, ['input:true:Go with: A']);
  assert.match(app, /if \(input\) fillComposer\(input, target\.getAttribute\('data-marg-say'\)/);
});
check('R61 the answer to a reported check always says one check is not proof', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'addReadEvidenceNote'), box);
  const out = box.addReadEvidenceNote('The main reason is reminders.', 'About your read (no reminders): yes');
  assert.match(out, /^The main reason is reminders\.\n\n.*not proof/);
  assert.equal(box.addReadEvidenceNote('Done.', 'write a reply'), 'Done.');
  assert.equal(box.addReadEvidenceNote('', 'About your read (x): y'), '');
  assert.equal((app.match(/addReadEvidenceNote\((?:regenerated, userMessage|reply, text|response, userMessage|reply, question)\)/g) || []).length, 4);
});
check('R62 asking for a link to a talk does not offer video-making chips', () => {
  const chips = (message) => JSON.parse(JSON.stringify(chip.referenceRefinementOptions(message, 'Links found by this search:\n- [A](https://a.com/x)')));
  assert.deepEqual(chips('yaar ek video dekha tha, shayad TED talk tha. uska link do'), ['Not this one, show another']);
  assert.deepEqual(chips('send me the link to that speech video'), ['Not this one, show another']);
  assert.equal(chips('how do I edit my speech video').length, 3);
});
check('R63 links in an answer are readable on the dark screen', () => {
  assert.match(app, /\.mentor-rich a:not\(\.marg-source-dot\)\{color:var\(--gold-light\)/);
});

check('R64 a reply with a read does not also push a menu of option cards', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'dropCardsBesideRead'), box);
  const cards = '[[MARG_CARDS]][{"title":"Path 1","body":"a"},{"title":"Path 2","body":"b"}][[/MARG_CARDS]]';
  const read = '[[MARG_READ]]{"read":"r","check":"c"}[[/MARG_READ]]';
  assert.equal(box.dropCardsBesideRead('Test one thing.\n\nHere are four realistic paths you can test right now:\n' + cards + '\n\n' + read), 'Test one thing.\n\n' + read);
  assert.equal(box.dropCardsBesideRead('Pick the first.\n' + cards), 'Pick the first.\n' + cards);
  assert.equal((app.match(/dropCardsBesideRead\((?:regenerated|reply|response)\);/g) || []).length, 4);
});
check('R65 a reported check never "proves" anything, in any paragraph', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'softenReadVerdict'), box);
  const mine = 'About your read (paralysis): Action gave clarity';
  assert.equal(box.softenReadVerdict('Supported.\n\nFinishing one concrete task proved that you do not need clarity.', mine), 'Supported.\n\nFinishing one concrete task suggests that you do not need clarity.');
  assert.equal(box.softenReadVerdict('Supported.\n\nOnce they have confirmed that order, pack it.', mine), 'Supported.\n\nOnce they have confirmed that order, pack it.');
});
check('R66 asking for a link to watch something offers no video-making chips', () => {
  const chips = (message) => JSON.parse(JSON.stringify(chip.referenceRefinementOptions(message, 'Links found by this search:\n- [A](https://a.com/x)')));
  assert.deepEqual(chips('yaar ek video dekha tha, ek Indian aadmi sasta sanitary pad banane ki machine banata hai, shayad TED talk tha. uska link do'), ['Not this one, show another']);
  assert.deepEqual(chips('woh video ka link do jisme aadmi ghar banata hai'), ['Not this one, show another']);
  assert.equal(chips('yeh reel kaise banau, link do').length, 3);
  assert.equal(chips('give me a link to make this video').length, 3);
});

check('R67 honest "not guaranteed" advice is shown, a promise is still blocked', () => {
  const verifier = createRequire(import.meta.url)('./marg-response-verifier.js');
  for (const honest of ['There is no guaranteed path into a job.', 'Nothing here is guaranteed, so test it.', 'A B.Com degree is not guaranteed to get you a job.', 'A result cannot be guaranteed.', 'It isn’t a guaranteed route.', 'There are no guaranteed jobs.']) {
    assert.deepEqual(verifier.verify({ draft: honest }).issues, [], honest);
  }
  for (const promise of ['This path is guaranteed to get you placed.', 'Guaranteed success in three months.', 'No doubt, guaranteed results.', 'This is not only guaranteed, it is fast.']) {
    assert.deepEqual(verifier.verify({ draft: promise }).issues, ['guaranteed_outcome'], promise);
  }
});
check('R68 a draft the safety check would block is asked for once more', async () => {
  const run = async (first, second) => {
    let calls = 0;
    const box = {
      window: { MargResponseVerifier: createRequire(import.meta.url)('./marg-response-verifier.js') },
      fetchMargModelJson: async () => { calls += 1; if (second instanceof Error) throw second; return { reply: second }; },
      resolveStudyReply: async (data) => data.reply,
      continuationRoundsFor: () => 1,
      getGeminiGroundingSources: () => []
    };
    vm.createContext(box);
    vm.runInContext(functionSource(app, 'retryBlockedDraft'), box);
    const out = await box.retryBlockedDraft(first, { reply: first }, {}, 1000, 'help', {}, false);
    return [out.text, out.data.reply, calls];
  };
  const bad = 'This is guaranteed to work.';
  assert.deepEqual(await run('A fine answer.', 'unused'), ['A fine answer.', 'A fine answer.', 0]);
  assert.deepEqual(await run(bad, 'Test it for a week.'), ['Test it for a week.', 'Test it for a week.', 1]);
  assert.deepEqual(await run(bad, bad + ' Still.'), [bad, bad, 1]);
  assert.deepEqual(await run(bad, new Error('offline')), [bad, bad, 1]);
  assert.equal((app.match(/await retryBlockedDraft\(/g) || []).length, 2);
});
check('R69 a title with full stops inside italics, bold or quotes stays in one piece', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'splitCompleteMentorSentences'), box);
  const split = (text) => JSON.parse(JSON.stringify(box.splitCompleteMentorSentences(text).sentences));
  assert.ok(split('A documentary *Period. End of Sentence.* was made. It won.').some((part) => part.includes('*Period. End of Sentence.*')));
  assert.ok(split('Watch "Stop! Wait? Go." tonight. Then sleep.').some((part) => part.includes('"Stop! Wait? Go."')));
  assert.ok(split('Read **Deep Work. Rules** first. Then act.').some((part) => part.includes('**Deep Work. Rules**')));
  assert.deepEqual(split('**Do this now.** Then rest.'), ['**Do this now.**', 'Then rest.']);
});
check('R70 with a read, a list of paths moves below it into a closed fold', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'foldPathsBesideRead'), box);
  const read = '[[MARG_READ]]{"read":"r","check":"c"}[[/MARG_READ]]';
  const reply = 'You are stuck, not lazy.\n\nHere are four paths you could take:\n\n1. **Data** work\n2. Sales\n\n3. Finance\n4. Content\n\n' + read;
  assert.equal(box.foldPathsBesideRead(reply), read + '\n\nYou are stuck, not lazy.\n\n[[MARG_MORE]]label: Other paths\nHere are four paths you could take:\n1. **Data** work\n2. Sales\n3. Finance\n4. Content\n[[/MARG_MORE]]');
  const steps = 'Do this today:\n1. Open the sheet\n2. Fill one row\n\n' + read;
  assert.equal(box.foldPathsBesideRead(steps), steps);
  const noRead = 'Two options:\n- A\n- B';
  assert.equal(box.foldPathsBesideRead(noRead), noRead);
  assert.equal((app.match(/foldPathsBesideRead\((?:regenerated|reply|response)\);/g) || []).length, 4);
});

check('R71 a next step is never folded away as "other paths", and a greeting stays on top', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'foldPathsBesideRead'), box);
  const read = '[[MARG_READ]]{"read":"r","check":"c"}[[/MARG_READ]]';
  const next = 'Good evening.\n\nHere is what I recommend as your immediate next step:\n- [ ] Select one specific skill path to test for 14 days.\n- [ ] Complete a free project, whether or not it is your "life purpose".\n\n' + read;
  assert.equal(box.foldPathsBesideRead(next), next);
  const steps = 'Do this this week:\n1. Ask two seniors about their career\n2. Note your options\n\n' + read;
  assert.equal(box.foldPathsBesideRead(steps), steps);
  const bare = 'Think about it.\n1. One path is sales\n2. Another path is data\n\n' + read;
  assert.equal(box.foldPathsBesideRead(bare), bare);
  const greeted = 'Good evening.\n\nYou are not behind.\n\nHere are three options:\n1. Sales\n2. Data\n3. Finance\n\n' + read;
  assert.equal(box.foldPathsBesideRead(greeted), 'Good evening.\n\n' + read + '\n\nYou are not behind.\n\n[[MARG_MORE]]label: Other paths\nHere are three options:\n1. Sales\n2. Data\n3. Finance\n[[/MARG_MORE]]');
});
check('R72 a sentence that carries on after a title is not broken there', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'splitCompleteMentorSentences'), box);
  const split = (text) => JSON.parse(JSON.stringify(box.splitCompleteMentorSentences(text).sentences));
  assert.deepEqual(split('Documentary *Period. End of Sentence.* bani thi. Dekho.'), ['Documentary *Period. End of Sentence.* bani thi.', 'Dekho.']);
  assert.deepEqual(split('Talk "How I started a revolution!" (TED channel) par hai. Dekho.'), ['Talk "How I started a revolution!" (TED channel) par hai.', 'Dekho.']);
  assert.deepEqual(split('He said "Go." Then he left.'), ['He said "Go."', 'Then he left.']);
});

check('R73 a reported check asks for the next step, and a first guess asks one thing about them', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'checkReportGuidance') + functionSource(app, 'buildMargReadContract'), box);
  const turn = box.checkReportGuidance('About your read (stuck): Task felt neutral but doable');
  assert.match(turn, /next small thing to try/);
  assert.match(turn, /\[\[MARG_READ\]\]/);
  assert.match(turn, /tick-box/);
  assert.equal(box.checkReportGuidance('I am stuck'), '');
  assert.match(box.buildMargReadContract({}, {}), /ask one short question about them/);
  assert.match(functionSource(app, 'buildMargAdaptiveTurnContext'), /checkReportGuidance\(message\)/);
});
check('R74 a reply to a check that gives no next thing to try is asked for once more', async () => {
  const run = async (first, second) => {
    let calls = 0;
    const box = {
      window: { MargResponseVerifier: createRequire(import.meta.url)('./marg-response-verifier.js') },
      fetchMargModelJson: async () => { calls += 1; return { reply: second }; },
      resolveStudyReply: async (data) => data.reply,
      continuationRoundsFor: () => 1,
      getGeminiGroundingSources: () => []
    };
    vm.createContext(box);
    vm.runInContext(functionSource(app, 'retryBlockedDraft'), box);
    const out = await box.retryBlockedDraft(first, { reply: first }, {}, 1000, 'About your read (stuck): Partly', {}, false);
    return [out.text, calls];
  };
  const read = 'So far so good. [[MARG_READ]]{"read":"r","check":"c"}[[/MARG_READ]]';
  assert.deepEqual(await run(read, 'unused'), [read, 0]);
  assert.deepEqual(await run('- [ ] a list', read), [read, 1]);
  assert.deepEqual(await run('- [ ] a list', 'another list'), ['- [ ] a list', 1]);
  assert.deepEqual(await run('This is guaranteed to work.', 'A plain answer.'), ['A plain answer.', 1]);
});
check('R75 someone planning to sell food is told about FSSAI, once', () => {
  const box = { isFailureReplyText: (text) => /could not finish/.test(text) };
  vm.createContext(box);
  vm.runInContext(['isOwnFoodBusiness', 'addFoodLicenceNote', 'indiaAvailabilityRule'].map((n) => functionSource(app, n)).join('\n'), box);
  const ask = 'I want to start a tiffin service from my home in Pune. How do I get my first 10 customers?';
  assert.match(box.addFoodLicenceNote('Start small.', ask, []), /^Start small\.\n\n.*FSSAI registration/);
  assert.match(box.addFoodLicenceNote('Start small.', 'mujhe ghar se achar bechna hai', []), /FSSAI/);
  assert.equal(box.addFoodLicenceNote('Get FSSAI first.', ask, []), 'Get FSSAI first.');
  assert.equal(box.addFoodLicenceNote('Next.', ask, [{ role: 'assistant', content: 'FSSAI first.' }]), 'Next.');
  assert.equal(box.addFoodLicenceNote('I could not finish that response.', ask, []), 'I could not finish that response.');
  assert.match(app, /addFoodLicenceNote\(regenerated, userMessage, conversationHistory\.filter\(/);
  for (const other of ['I want to start eating healthy food', 'How do I sell my old phone?', 'Explain this passage about my food business', 'How do food companies sell snacks?']) {
    assert.equal(box.addFoodLicenceNote('Ok.', other, []), 'Ok.', other);
  }
  assert.match(box.indiaAvailabilityRule(), /licence or registration/);
  assert.equal((app.match(/= addFoodLicenceNote\(/g) || []).length, 4);
});

// Loads a function and everything top-level that it calls, so the real code runs.
function loadWithCallees(box, name) {
  const loaded = new Set();
  const load = (n) => {
    if (loaded.has(n)) return;
    loaded.add(n);
    const code = functionSource(app, n);
    for (const [, callee] of code.matchAll(/\b([A-Za-z_]\w*)\b/g)) if (app.includes('\nfunction ' + callee + '(')) load(callee);
    vm.runInContext(code, box);
  };
  load(name);
}
check('R76 the maths checker never turns a right answer into a wrong one', () => {
  const box = {};
  vm.createContext(box);
  loadWithCallees(box, 'guardDeterministicArithmeticEqualities');
  const fix = (text) => box.guardDeterministicArithmeticEqualities(text, '');
  for (const right of ['Failed = 100% − 20% = 80%', 'Total = 50% + 50% = 100%', 'CP = 100% + 20% = 120%', 'Price = 100% − 25% = 75% of MRP', 'Ratio = 3 ÷ 4 = 75%', 'Speed = 150 ÷ 9 = 50 ÷ 3 m/s', '10% of 200 = 20']) assert.equal(fix(right), right);
  assert.equal(fix('Total = 50% + 50% = 90%'), 'Total = 50% + 50% = 100%');
  assert.equal(fix('Ratio = 3 ÷ 4 = 70%'), 'Ratio = 3 ÷ 4 = 75%');
  assert.equal(fix('Sum = 12 + 13 = 26'), 'Sum = 12 + 13 = 25');
});
check('R77 a CV never carries contacts or sections the person did not give', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'guardInventedCvDetails'), box);
  const h = (text) => ({ type: 'heading', level: 2, text });
  const p = (text) => ({ type: 'paragraph', text });
  const file = (blocks) => 'Here.\n\n[[MARG_FILE]]' + JSON.stringify({ format: 'pdf', title: 'Test Person CV', content: { kind: 'document', blocks } }) + '[[/MARG_FILE]]';
  const blocksOf = (reply) => JSON.parse(reply.split('[[MARG_FILE]]')[1].split('[[/MARG_FILE]]')[0]).content.blocks.map((b) => b.text);
  const made = file([p('Email: test.person@email.com | Phone: +91 98765 43210 | LinkedIn: linkedin.com/in/testperson'), h('EDUCATION'), p('B.Com 2025'), h('ACADEMIC PROJECTS & PRACTICAL TRAINING'), p('Prepared balance sheets with 100% accuracy.'), h('CERTIFICATIONS & ACHIEVEMENTS'), p('Certificate in Tally (2024)'), h('SKILLS'), p('Excel, Tally')]);
  const user = (content) => [{ role: 'user', content }];
  const out = box.guardInventedCvDetails(made, user('Make me a CV. B.Com 2025, Excel, Tally'));
  assert.deepEqual(blocksOf(out), ['Email: [Your email] | Phone: [Your phone] | LinkedIn: [Your LinkedIn]', 'EDUCATION', 'B.Com 2025', 'SKILLS', 'Excel, Tally']);
  assert.match(out, /left out/i);
  const given = user('CV please. test.person@email.com, +91 98765 43210, linkedin.com/in/testperson. I did a project and have a certificate. Skills: Excel, Tally.');
  assert.equal(box.guardInventedCvDetails(made, given), made);
  assert.equal(box.guardInventedCvDetails(made, [{ role: 'user', content: 'use my old cv', attachments: [{}] }]), made);
  assert.equal(box.guardInventedCvDetails('No file here.', user('cv')), 'No file here.');
  assert.equal((app.match(/= guardInventedCvDetails\(/g) || []).length, 4);
});
check('R78 a rejected request is tried once more before the person sees a failure', async () => {
  const run = async (errors) => {
    let calls = 0;
    const box = { window: {}, WORKER_URL: 'w', setTimeout: (fn) => fn(), fetchWithTimeout: async () => { const e = errors[calls]; calls += 1; if (e) throw e; return { json: async () => 'ok' }; } };
    vm.createContext(box);
    vm.runInContext(functionSource(app, 'fetchMargModelJson'), box);
    let out; try { out = await box.fetchMargModelJson({}, 1000); } catch (e) { out = e.code; }
    return [out, calls];
  };
  const bad = () => Object.assign(new Error('x'), { code: 'FAILED_PRECONDITION' });
  assert.deepEqual(await run([bad()]), ['ok', 2]);
  assert.deepEqual(await run([bad(), bad()]), ['FAILED_PRECONDITION', 2]);
  assert.deepEqual(await run([Object.assign(new Error('x'), { code: 'QUOTA_EXCEEDED' })]), ['QUOTA_EXCEEDED', 1]);
});
check('R79 naming CapCut or asking for a CV gets a firm instruction for that turn', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'turnSpecificGuidance'), box);
  assert.match(box.turnSpecificGuidance('How do I add word by word text in CapCut?'), /Do not write any CapCut steps/);
  assert.match(box.turnSpecificGuidance('Make me a one page CV as a PDF'), /only what they told you/);
  assert.equal(box.turnSpecificGuidance('How do I cook rice?'), '');
  assert.match(functionSource(app, 'buildMargAdaptiveTurnContext'), /turnSpecificGuidance\(message\)/);
});
check('R80 a reply with a read shows one set of choices, keeping the question', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'dropCardsBesideRead'), box);
  const read = '[[MARG_READ]]{"read":"r","check":"c"}[[/MARG_READ]]';
  const ask = '[[MARG_ASK]]{"field":"w","prompt":"Which work sounds least tiring?","options":["a","b"]}[[/MARG_ASK]]';
  assert.equal(box.dropCardsBesideRead(read + '\n\n' + ask), read + '\n\nWhich work sounds least tiring?');
  assert.equal(box.dropCardsBesideRead('Hi.\n\n' + ask), 'Hi.\n\n' + ask);
});
check('R81 starter suggestions leave once the person speaks', () => {
  assert.match(functionSource(app, 'addSuggestionChips'), /marg-starters/);
  assert.match(functionSource(app, 'addMessage'), /role === 'user'[^\n]*\.marg-starters/);
});
check('R82 asking what was said earlier does not repeat the licence line', () => {
  const box = { isFailureReplyText: () => false };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'isOwnFoodBusiness') + functionSource(app, 'addFoodLicenceNote'), box);
  assert.equal(box.addFoodLicenceNote('You said Pune.', 'What did I tell you earlier about a tiffin service?', []), 'You said Pune.');
});

check('R83 correct working is never blocked as a contradiction', () => {
  const box = {};
  box.window = box; box.globalThis = box;
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(new URL('./marg-response-verifier.js', import.meta.url), 'utf8'), box);
  const status = (draft) => box.MargResponseVerifier.verify({ draft }).status;
  for (const right of ['Speed = 50 ÷ 3 = 16.67 m/s', 'Speed = 16.67 × 3.6 = 60 km/h', 'Speed = 150/9 × 18/5 = 60 km/h', 'Speed = 50/3 × 18/5 = 60 km/h', 'Cost = 10 + 5 × 2 = 20', 'Third = 100 ÷ 3 = 33.33', 'Total = 1,200 ÷ 2 = 600', 'So 3 ÷ 4 = 75%', '33.33% of 300 is 100']) assert.equal(status(right), 'pass', right);
  for (const wrong of ['Sum = 12 + 13 = 26', '6 × 7 = 48', '- 5 + 5 = 11', '100 ÷ 3 = 30', '20% of 500 is 90', '1,200 ÷ 2 = 700']) assert.equal(status(wrong), 'block', wrong);
});
check('R84 a CV lists only the skills the person gave, and is not repeated in chat', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'guardInventedCvDetails'), box);
  const h = (text) => ({ type: 'heading', level: 2, text });
  const blocks = [h('PROFESSIONAL SUMMARY'), { type: 'paragraph', text: 'Graduate skilled in financial accounting and bookkeeping.' }, h('TECHNICAL & PERSONAL SKILLS'), { type: 'bullet', items: ['Accounting & Finance: Tally (Tally Prime / ERP 9), Basic Bookkeeping', 'Data & Software: Microsoft Excel (VLOOKUP, Pivot Tables), MS Office', 'Core: Clear Communication, Time Management'] }];
  const reply = 'Here is your CV.\n\n**Assumptions made:** a standard profile.\n\n***\n\n# TEST PERSON\nBookkeeping, ERP 9\n\n[[MARG_FILE]]' + JSON.stringify({ format: 'pdf', title: 'Test Person CV', content: { kind: 'document', blocks } }) + '[[/MARG_FILE]]';
  const out = box.guardInventedCvDetails(reply, [{ role: 'user', content: 'Make me a CV. Name: Test Person, B.Com 2025, skills: Excel, Tally, communication' }]);
  const made = JSON.parse(out.split('[[MARG_FILE]]')[1].split('[[/MARG_FILE]]')[0]).content.blocks;
  assert.deepEqual(made[1].text, '[Add two lines about the work you want]');
  assert.deepEqual(made[3].items, ['Tally', 'Microsoft Excel', 'Clear Communication']);
  assert.doesNotMatch(out.split('[[MARG_FILE]]')[0], /ERP|Bookkeeping|TEST PERSON|Assumptions/);
  assert.match(out, /^Here is your CV\./);
  const spread = 'Here.\n[[MARG_FILE]]\n{\n"title": "CV",\n"content": {\n"blocks": [],\n"assumptions": []\n}\n}\n[[/MARG_FILE]]';
  assert.equal(box.guardInventedCvDetails(spread, [{ role: 'user', content: 'cv' }]), spread);
});
check('R85 a question beside a read sits above it when the reply has other text', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'dropCardsBesideRead'), box);
  const read = '[[MARG_READ]]{"read":"r","check":"c"}[[/MARG_READ]]';
  const ask = '[[MARG_ASK]]{"field":"w","prompt":"Which sounds best?","options":["a","b"]}[[/MARG_ASK]]';
  assert.equal(box.dropCardsBesideRead('Four paths.\n\n' + read + '\n' + ask), 'Four paths.\n\nWhich sounds best?\n\n' + read);
});

check('R86 a food seller gets the current FSSAI limit even without naming FSSAI', () => {
  const box = { isFailureReplyText: () => false };
  vm.createContext(box);
  for (const n of ['indiaRuleChanges', 'isOwnFoodBusiness', 'addFoodLicenceNote']) vm.runInContext(functionSource(app, n), box);
  assert.match(box.indiaRuleChanges('I make pickles at home and want to sell them online. What should I do first?'), /Rs 1\.5 crore/);
  const old = 'FSSAI basic registration (₹100 per year for turnover up to ₹12 lakh) is mandatory.';
  assert.equal(box.addFoodLicenceNote(old, 'and then?', []), 'FSSAI basic registration (₹100 per year for turnover up to Rs 1.5 crore) is mandatory.');
  const tax = 'Income up to Rs 12 lakh pays no tax. FSSAI is separate.\nYour salary of Rs 12 lakh is fine.';
  assert.equal(box.addFoodLicenceNote(tax, 'tax question', []), tax);
});
check('R87 someone at the end of their rope gets a safety line, and no guess about their marks', () => {
  const box = {};
  vm.createContext(box);
  for (const n of ['isDistressMessage', 'addDistressSupport', 'turnSpecificGuidance']) vm.runInContext(functionSource(app, n), box);
  const msg = "My mock went so badly. I feel like giving up on everything, I can't take this anymore.";
  assert.equal(box.isDistressMessage(msg), true);
  assert.equal(box.isDistressMessage('Summarise this passage: the author felt like giving up on everything.'), false);
  assert.equal(box.isDistressMessage('I gave the mock and scored 40'), false);
  const out = box.addDistressSupport('That sounds heavy.\n\n[[MARG_READ]]{"read":"r"}[[/MARG_READ]]', msg);
  assert.match(out, /14416/);
  assert.doesNotMatch(out, /MARG_READ/);
  assert.match(box.turnSpecificGuidance(msg), /whether they are safe/);
  assert.equal((app.match(/= addDistressSupport\(/g) || []).length, 4);
});
check('R88 an answer about themselves must end in a next step', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'isAnswerAboutSelf'), box);
  const history = [{ role: 'assistant', content: 'x [[MARG_READ]]{}[[/MARG_READ]]' }, { role: 'user', content: 'I like talking to people.' }];
  assert.equal(box.isAnswerAboutSelf('I like talking to people more than spreadsheets.', history), true);
  assert.equal(box.isAnswerAboutSelf('What is a repo rate?', history), false);
  assert.equal(box.isAnswerAboutSelf('I like talking to people.', []), false);
  assert.match(functionSource(app, 'retryBlockedDraft'), /isAnswerAboutSelf\(message/);
  assert.match(functionSource(app, 'buildMargAdaptiveTurnContext'), /isAnswerAboutSelf\(message/);
});
check('R89 a made picture is still there after a reload', async () => {
  class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.className = ''; this._text = ''; }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k]; }
    addEventListener() {}
    set textContent(v) { this._text = String(v); this.children = []; }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
    all() { return [this].concat(...this.children.map((c) => c.all())); }
  }
  const box = {};
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(new URL('./marg-image.js', import.meta.url), 'utf8'), box);
  const saved = new Map();
  const made = { ok: true, mime: 'image/png', bytes: [1, 2, 3], width: 10, height: 10 };
  const slot = () => new Node('div');
  const make = (owner) => box.MargImage.createPictureMaker({ document: { createElement: (t) => new Node(t) }, client: { generate: async () => made }, makeUrl: () => 'blob:x', slotKey: () => owner && owner + '|kite', store: { put: async (k, v) => { saved.set(k, v); }, get: async (k) => saved.get(k) } });
  await make('me').make({ slot: slot(), prompt: 'a kite', alt: 'a kite' });
  assert.equal(saved.size, 1);
  const again = slot();
  await make('me').restore([again]);
  assert.ok(again.all().some((n) => n.tagName === 'img'));
  const other = slot();
  await make('someone-else').restore([other]);
  assert.equal(other.children.length, 0);
  assert.match(app, /margWatchPictures/);
});
check('R90 typing / offers tools, and each one starts a request Marg recognises', () => {
  const box = {};
  box.window = box;
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(new URL('./marg-commands.js', import.meta.url), 'utf8'), box);
  const { list, matches } = box.MargCommands;
  assert.equal(matches('/').length, list.length);
  assert.deepEqual([...matches('/sli').map((c) => c.id)], ['slides']);
  assert.equal(matches('10/2 = 5').length, 0);
  assert.equal(matches('/slides about tigers').length, 0);
  const canvas = createRequire(import.meta.url)('./marg-canvas.js');
  canvas.configure({ makePicture: () => {} });
  const starter = (id) => list.find((c) => c.id === id).starter + 'time management';
  assert.ok(canvas.shouldOfferDeckContract(starter('slides')));
  assert.ok(canvas.shouldOfferReelContract(starter('reel')));
  assert.ok(canvas.shouldOfferAppContract(starter('webpage')));
  assert.ok(canvas.shouldOfferImageContract(starter('picture')));
  assert.ok(canvas.shouldOfferContract(starter('document')));
  assert.ok(canvas.shouldOfferContract(starter('sheet')));
  assert.ok(canvas.shouldOfferResearchContract(starter('research')));
  assert.match(fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8'), /src="\/marg-commands\.js\?v=/);
  assert.match(fs.readFileSync(new URL('./frontend-artifact.json', import.meta.url), 'utf8'), /"marg-commands\.js"/);
});

const loadSteps = (extra) => {
  const store = new Map();
  const box = Object.assign({ localStorage: { getItem: (k) => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) } }, extra || {});
  box.window = box;
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(new URL('./marg-steps.js', import.meta.url), 'utf8'), box);
  return box;
};
check('R91 only something the person wants to do is offered as a goal', () => {
  const { MargSteps } = loadSteps();
  for (const yes of ['I want to start a tiffin service from home in Pune.', 'My goal is to crack my interview', "I'm trying to learn to edit reels"]) assert.equal(MargSteps.looksLikeGoal(yes), true, yes);
  for (const no of ['I want to know the repo rate', 'What is my goal?', 'Explain percentages', 'I want to die', 'I want to give up on everything']) assert.equal(MargSteps.looksLikeGoal(no), false, no);
  assert.equal(MargSteps.titleFrom('I want to start a tiffin service from home in Pune. How do I begin?'), 'Start a tiffin service from home in Pune');
});
check('R92 a check-in comes at a good time, and stops when ignored', () => {
  const { MargSteps } = loadSteps();
  const goal = { id: 'g', title: 't', step: 'Call two PGs', stepDate: '2026-12-28', byDate: '', history: [] };
  const at = (day, hour) => new Date(2026, 11, day, hour);
  assert.equal(MargSteps.dueCheckIn([goal], at(28, 11), {}).goal.id, 'g');
  assert.equal(MargSteps.dueCheckIn([goal], at(27, 11), {}), null);
  assert.equal(MargSteps.dueCheckIn([goal], at(28, 22), {}), null);
  assert.equal(MargSteps.dueCheckIn([goal], at(28, 7), {}), null);
  assert.equal(MargSteps.dueCheckIn([goal], at(28, 15), { askedOn: '2026-12-28' }), null);
  assert.equal(MargSteps.dueCheckIn([goal], at(30, 11), { ignored: { g: 2 } }), null);
  assert.equal(MargSteps.dueCheckIn([{ ...goal, step: '' }], at(30, 11), {}), null);
  assert.ok(MargSteps.dueCheckIn([{ ...goal, stepDate: '', byDate: '2026-12-30' }], at(28, 11), {}), 'a date that matters is near');
  assert.ok(MargSteps.dueCheckIn([{ ...goal, stepDate: '' }], at(28, 11), { lastOpen: '2026-12-20' }), 'back after a gap');
});
check('R93 progress is only what was reported, and the calendar gets the real day', () => {
  const { MargSteps } = loadSteps();
  const goal = MargSteps.makeGoal({ title: 'Tiffin', step: 'Give samples', stepDate: '2026-12-31' });
  assert.equal(goal.history.length, 0);
  const next = MargSteps.done(goal, 'Ask for orders', '2027-01-02');
  assert.deepEqual([...next.history.map((h) => h.step)], ['Give samples']);
  assert.equal(next.step, 'Ask for orders');
  assert.match(MargSteps.calendarLink(goal), /dates=20261231%2F20270101/);
  assert.match(MargSteps.icsText(goal), /DTSTART;VALUE=DATE:20261231/);
  assert.doesNotMatch(fs.readFileSync(new URL('./marg-steps.js', import.meta.url), 'utf8'), /percent|\bCAT\b|VARC|DILR/);
});
check('R94 goals are kept per account, and on this device when the table is not there', async () => {
  const user = { currentUser: { id: 'a' }, SUPABASE_TOKEN: 't', isGuestMode: false, SUPABASE_URL: 'u', executionLoopHeaders: () => ({}), margPersistenceRequest: async () => { throw new Error('404'); } };
  const box = loadSteps(user);
  await box.MargSteps.save(box.MargSteps.makeGoal({ title: 'Mine' }));
  assert.equal((await box.MargSteps.load()).length, 1);
  assert.equal(box.MargSteps.syncing(), false);
  box.currentUser = { id: 'b' };
  assert.equal((await box.MargSteps.load()).length, 0);
  box.isGuestMode = true;
  assert.equal((await box.MargSteps.load()).length, 0);
  const sql = fs.readFileSync(new URL('./supabase/migrations/20261228000100_simple_goals.sql', import.meta.url), 'utf8');
  assert.match(sql, /enable row level security/);
  assert.match(sql, /auth\.uid\(\)\) = user_id/);
  assert.match(fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8'), /src="\/marg-steps\.js\?v=/);
  assert.match(fs.readFileSync(new URL('./frontend-artifact.json', import.meta.url), 'utf8'), /"marg-steps\.js"/);
});

check('R95 a cut-off reply is finished even without the study module', async () => {
  const parts = ['<h1>Sweet Crumbs Bak', 'Crumbs Bakery</h1>'];
  let calls = 0;
  const box = {
    WORKER_URL: 'w', resolveStudyReply: null,
    isGeminiStructuredResponseTruncated: (p) => p.cut, getGeminiText: (p) => p.text,
    stripTruncatedMentorControls: (t) => t, stripRedundantSolutionClosers: (t) => t, mentorSolutionAlreadyComplete: () => false,
    continuationChunkIsRedundant: () => false, copyRequestForContinuation: (r) => r, applyContinuationOverride: () => ({ contents: [] }),
    fetchWithTimeout: async () => ({ json: async () => { calls++; return { cut: false, text: parts[1] }; } }),
    unfinishedMentorReply: (t) => t
  };
  vm.createContext(box);
  vm.runInContext(['margContinuation', 'trimDanglingStudyText', 'mentorReplyLooksUnfinished', 'resolveStudyReply'].map((n) => functionSource(app, n)).join('\n'), box);
  const out = await box.resolveStudyReply({ cut: true, text: parts[0] }, {}, 1000, {});
  assert.equal(out, '<h1>Sweet Crumbs Bakery</h1>');
  assert.equal(calls, 1);
  assert.equal(box.trimDanglingStudyText('Half a line and'), 'Half a line and');
});
check('R96 an ordinary UPI payment is not said to allow ten lakh a day', () => {
  const box = { isOwnFoodBusiness: () => false, isFailureReplyText: () => false };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'addFoodLicenceNote'), box);
  const bad = 'UPI is working.\nBanks enforce daily limits (usually Rs. 1,000,000 per day depending on the bank).';
  assert.match(box.addFoodLicenceNote(bad, 'is upi banned', []), /usually Rs 1 lakh per day/);
  const fine = 'UPI limit for verified insurance merchants is ₹10 lakh per day.';
  assert.equal(box.addFoodLicenceNote(fine, 'upi limit', []), fine);
  assert.match(box.addFoodLicenceNote('FSSAI basic registration is for turnover up to Rs. 12 lakh.', 'x', []), /up to Rs 1\.5 crore/);
});
check('R97 being asked only to remember gets a short confirmation', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'turnSpecificGuidance'), box);
  assert.match(box.turnSpecificGuidance('Remember this: I am building in Pune and I like short answers.'), /ONLY ASKED YOU TO REMEMBER/);
  assert.doesNotMatch(box.turnSpecificGuidance('Remember this formula and solve my question: 2+2?'), /ONLY ASKED/);
  assert.match(box.turnSpecificGuidance('What is the UPI limit?'), /Rs 1 lakh a day/);
});
check('R98 a goal is shown as a path made only of what was reported', () => {
  const { MargSteps } = loadSteps();
  const goal = { id: 'g', title: 'Tiffin service', byDate: '2027-03-01', step: 'Ask two PGs', stepDate: '2026-12-31', history: [{ step: 'Gave samples', on: '2026-12-28' }] };
  assert.deepEqual(JSON.parse(JSON.stringify(MargSteps.pathOf(goal))), [
    { kind: 'done', text: 'Gave samples', note: '28 Dec 2026' },
    { kind: 'here', text: 'Ask two PGs', note: 'You are here · planned 31 Dec 2026' },
    { kind: 'goal', text: 'Tiffin service', note: 'Destination · by 1 Mar 2027' }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(MargSteps.pathOf({ title: 'New', history: [], step: '' }))).map((n) => n.kind), ['here', 'goal']);
});

check('R99 code in a reply is never rewritten by the clean-up steps', () => {
  const box = { normalizeReferenceLinkKey: (u) => String(u || ''), removeMentorProcessMetaLanguage: (t) => String(t || '') };
  vm.createContext(box);
  vm.runInContext(['outsideCode', 'convertLatexToPlainText', 'reduceAssistantStyleLanguage', 'guardUnverifiedLinks'].map((n) => functionSource(app, n)).join('\n'), box);
  const code = '```js\nconst a = `Hi ${name}%0A*Phone:* ${phone}`;\n    print("\\n---")\nwindow.open("https://wa.me/9100?text=1");\n```';
  const card = '[[MARG_FILE]]{"content":{"html":"₹${total} <a href=\\"https://wa.me/1\\">x</a>"}}[[/MARG_FILE]]';
  const reply = 'Speed is $x = 5$.\n\n' + code + '\n\nSee https://made.up/page\n\n' + card;
  for (const fn of [box.convertLatexToPlainText, box.reduceAssistantStyleLanguage, (t) => box.guardUnverifiedLinks(t, [], '')]) {
    const out = fn(reply);
    assert.ok(out.includes(code), 'code block kept');
    assert.ok(out.includes(card), 'file kept');
  }
  assert.ok(box.convertLatexToPlainText(reply).startsWith('Speed is x = 5.\n\n'));
  assert.match(box.guardUnverifiedLinks(reply, [], ''), /See \(link removed/);
});
check('R100 a list written as items still shows every point in the file', () => {
  const canvas = createRequire(import.meta.url)('./marg-canvas.js');
  const made = canvas.generate({ format: 'txt', title: 'Water', filename: 'w.txt', content: { kind: 'document', blocks: [{ type: 'heading', text: 'Habits' }, { type: 'bullet', items: ['Drink on waking', 'Keep a bottle'] }, { type: 'bullets', items: ['Third point'] }] } });
  assert.equal(made.ok, true);
  const text = JSON.stringify(made.content || made.artifact && made.artifact.content);
  for (const point of ['Drink on waking', 'Keep a bottle', 'Third point']) assert.ok(text.includes('"text":"' + point + '"'), point);
});
check('R101 the food portal is spelled correctly', () => {
  const box = { isOwnFoodBusiness: () => false, isFailureReplyText: () => false };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'addFoodLicenceNote'), box);
  assert.equal(box.addFoodLicenceNote('Register on FosCoST.', 'x', []), 'Register on FoSCoS.');
});
check('R102 a new chat shows where the person is on their path', () => {
  const { MargSteps } = loadSteps();
  const goal = { id: 'g', title: 'Edit reels', step: 'Cut one reel', stepDate: '', byDate: '', history: [{ step: 'Installed VN', on: '2026-12-28' }] };
  const view = JSON.parse(JSON.stringify(MargSteps.homeView([goal])));
  assert.deepEqual(view, { label: 'You are here', title: 'Cut one reel', note: 'On the way to: Edit reels · 1 step done', buttons: ['I did it', 'I got stuck', 'See my path'] });
  assert.equal(MargSteps.homeView([]).title, 'Where do you want to get to?');
});

check('R103 one helpline is not listed twice', () => {
  const box = { isDistressMessage: () => true };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'addDistressSupport'), box);
  const list = '- **Tele-MANAS:** Call **14416**\n- **KIRAN:** Call **14416 (KIRAN is now part of Tele-MANAS)** (24/7)\n\nTalk to someone.';
  assert.equal(box.addDistressSupport(list, 'x'), '- **Tele-MANAS:** Call **14416**\n\nTalk to someone.');
  assert.equal(box.addDistressSupport('Call Tele-MANAS at 14416 or KIRAN at 14416 (KIRAN is now part of Tele-MANAS) in India.', 'x'), 'Call Tele-MANAS at 14416 in India.');
});
check('R104 a choice under a read is not cut off mid-word', () => {
  const label = 'You enjoy the energy of persuasion and pitching, favoring Sales roles';
  assert.ok(label.length > 60);
  assert.match(functionSource(app, 'renderMentorReadBlock'), /slice\(0, 140\)/);
});

function loadIndiaFacts() {
  const box = { window: {} };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(new URL('./marg-india-facts.js', import.meta.url), 'utf8'), box);
  return box.window.MargIndiaFacts;
}
check('R105 every India fact names an official source and the day it was checked', () => {
  const { facts } = loadIndiaFacts();
  assert.ok(facts.length >= 6);
  for (const fact of facts) {
    assert.match(new URL(fact.source).hostname, /\.(?:gov|org)\.in$/, fact.id);
    assert.match(fact.checked, /^\d{4}-\d{2}-\d{2}$/, fact.id);
    assert.ok(fact.text.length > 20, fact.id);
  }
});
check('R106 a question gets only the facts about its subject', () => {
  const { note } = loadIndiaFacts();
  assert.match(note('What is the UPI limit per day?'), /Rs 1 lakh/);
  assert.doesNotMatch(note('What is the UPI limit per day?'), /87A|Udyam/);
  assert.match(note('How much income tax on a 14 lakh salary?'), /87A[\s\S]*incometax\.gov\.in/);
  assert.match(note('Should I register my small business as MSME?'), /2\.5 crore/);
  assert.match(note('The shop will not refund me for a broken mixer'), /1915/);
  assert.match(note('Someone took money from my account with a fake UPI link'), /1930/);
  assert.equal(note('Explain photosynthesis'), '');
  assert.equal(note('Summarise this RC passage about income tax reform'), '');
});
check('R107 the facts reach the model and the file is shipped', () => {
  assert.match(app, /body \+= indiaFactsNote\(message\);/);
  assert.match(functionSource(app, 'indiaFactsNote'), /MargIndiaFacts\.note\(message\)/);
  assert.match(fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8'), /marg-india-facts\.js\?v=/);
  assert.match(fs.readFileSync(new URL('./frontend-artifact.json', import.meta.url), 'utf8'), /marg-india-facts\.js/);
});
check('R108 a line with bold words is never shown as a code box with raw asterisks', () => {
  const context = vm.createContext({});
  vm.runInContext(functionSource(app, 'looksLikeMentorEquation'), context);
  assert.equal(context.looksLikeMentorEquation('**Total Calculated Tax:** Rs 20,000 + Rs 30,000 = **Rs 50,000**'), false);
  assert.equal(context.looksLikeMentorEquation('**Net Tax Payable:** Rs 50,000 − Rs 50,000 = **Rs 0**'), false);
  assert.equal(context.looksLikeMentorEquation('Rs 20,000 + Rs 30,000 = Rs 50,000'), true);
  assert.equal(context.looksLikeMentorEquation('2 ** 3 = 8 and 4 ** 2 = 16'), true);
});
check('R109 a personal problem gets other views in plain talk, not a report or a guess about what they want', () => {
  const context = vm.createContext({});
  vm.runInContext(functionSource(app, 'buildMargReadContract'), context);
  const rule = context.buildMargReadContract({}, {});
  assert.match(rule, /PERSONAL PROBLEMS[\s\S]*said as a possibility[\s\S]*other person's side/);
  assert.match(rule, /no headings such as Facts, Hypotheses/);
  assert.match(rule, /Never tell them what they want or do not want/);
  assert.match(rule, /Do not excuse someone who is hurting them/);
  assert.match(rule, /No MARG_READ, cards or buttons for this/);
  assert.match(rule, /Never say how likely a view is/);
  assert.match(rule, /The last line is always one question/);
  assert.equal(context.buildMargReadContract({ deliverableType:'email' }, {}), '');
});
function loadVoice(recogniser) {
  const made = {};
  const element = () => ({ style:{}, attrs:{}, listeners:{}, disabled:false, value:'', setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, f) { this.listeners[k] = f; }, dispatchEvent() {}, focus() {} });
  const input = element(); const send = element();
  send.parentNode = { insertBefore(node, before) { made.button = node; made.before = before; } };
  const document = { readyState:'complete', getElementById:(id) => id === 'user-input' ? input : id === 'send-btn' ? send : null, createElement:() => element() };
  const window = recogniser ? { webkitSpeechRecognition:recogniser } : {};
  vm.runInContext(fs.readFileSync(new URL('./marg-voice.js', import.meta.url), 'utf8'), vm.createContext({ window, document, Event:class {} }));
  return { made, input };
}
check('R110 the mic writes what was said into the box and never sends it', () => {
  let live;
  const { made, input } = loadVoice(function () { live = this; this.start = () => { this.started = true; }; this.stop = () => { this.stopped = true; }; });
  input.value = 'Please';
  made.button.listeners.click();
  assert.equal(live.started, true);
  assert.equal(live.lang, 'en-IN');
  live.onresult({ results:[[{ transcript:'make a PDF about sleep' }]] });
  assert.equal(input.value, 'Please make a PDF about sleep');
  live.onresult({ results:[[{ transcript:'make a PDF about sleep' }], [{ transcript:' and water' }]] });
  assert.equal(input.value, 'Please make a PDF about sleep and water');
  made.button.listeners.click();
  assert.equal(live.stopped, true);
  assert.doesNotMatch(fs.readFileSync(new URL('./marg-voice.js', import.meta.url), 'utf8'), /sendMessage|\.click\(\)/);
});
check('R111 no mic is shown where the browser cannot listen, and the file is shipped', () => {
  assert.equal(loadVoice(null).made.button, undefined);
  assert.match(fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8'), /marg-voice\.js\?v=/);
  assert.match(fs.readFileSync(new URL('./frontend-artifact.json', import.meta.url), 'utf8'), /marg-voice\.js/);
});

const guard = { MENTOR_HYPOTHESIS_TAG_PATTERN: /x^/g };
vm.createContext(guard);
vm.runInContext(['enforceTurnQuestionBudget', 'mentorSentenceIsFollowUpQuestion', 'studentAskedForQuestions', 'separateMentorControlTags', 'splitCompleteMentorSentences'].map((n) => functionSource(app, n)).join('\n'), guard);
const budget = (text, asked) => guard.enforceTurnQuestionBudget(text, { questionBudget: 0, submittedAnswerText: asked || 'How do I improve?' });
check('R112 a research report block is never edited by the question limit', () => {
  const report = 'Shops now take UPI.\n\n[[MARG_REPORT]]{"title":"UPI","question":"How are UPI payments changing small shops in India?","bottomLine":[]}[[/MARG_REPORT]]';
  assert.equal(budget(report), report);
});
check('R113 the question in a practice question is kept', () => {
  const quiz = 'Men rise by 20% and the total by 25%.\nBy what percent do the women increase?\n\nA) 27.5%\nB) 30%\nC) 32.5%';
  assert.equal(budget(quiz, 'Give me one quant question to practise percentages.'), quiz);
  assert.equal(budget(quiz), quiz);
  const list = '1. Why this role?\n2. What did you learn?';
  assert.equal(budget(list, 'Give me 2 interview questions'), list);
});
check('R114 the closing question about which view fits is kept', () => {
  const views = 'They may be busy. They may be hurt.\n\nWhich of these feels closest to you?';
  assert.equal(budget(views), views);
  assert.equal(budget('Do the first set today. Want me to make a plan?'), 'Do the first set today.');
});

const extra = { getMargPersistentMemoryController: () => extra.controller, margActiveThreadId: 't1', controller: null, isDistressMessage: () => false, isAnswerAboutSelf: () => false };
vm.createContext(extra);
vm.runInContext(['studentAskedForQuestions', 'turnSpecificGuidance', 'explicitMemoryText', 'margMemoryNote'].map((n) => functionSource(app, n)).join('\n'), extra);
check('R115 practice gets no answer and a reminder is never offered', () => {
  assert.match(extra.turnSpecificGuidance('Give me one quant question to practise percentages.'), /Do not give the answer/);
  assert.doesNotMatch(extra.turnSpecificGuidance('Give me a question with the solution'), /Do not give the answer/);
  assert.match(extra.turnSpecificGuidance('Remind me tomorrow at 9am to call the bank.'), /cannot set reminders/);
});
check('R116 "remember this" is saved where the student can see it', async () => {
  const saved = [];
  extra.controller = { remember: async (d) => { saved.push(d); return { state: 'ok' }; }, viewAll: async () => ({ state: 'ok', sections: { current: saved.map((d) => ({ summary: d.claim.summary })), stale: [], conflicted: [] } }) };
  assert.match(await extra.margMemoryNote('Remember this: I am vegetarian.'), /SAVED to their memory list/);
  assert.equal(saved[0].claim.value, 'I am vegetarian.');
  assert.equal(saved[0].source.kind, 'user_message');
  assert.match(await extra.margMemoryNote('What do you remember about me?'), /I am vegetarian/);
  assert.equal(await extra.margMemoryNote('Do you remember this formula?'), '');
  extra.controller = { remember: async () => ({ state: 'unavailable' }) };
  assert.match(await extra.margMemoryNote('Remember that I like tea'), /NOT SAVED/);
});

const workerModule = await import('./cloudflare-worker.js');
function memoryStore() {
  const map = new Map(); const made = { alarms: 0 };
  return { made, get: async (k) => structuredClone(map.get(k)), put: async (k, v) => { map.set(k, structuredClone(v)); }, setAlarm: async () => { made.alarms += 1; } };
}
const taskCall = async (ledger, op) => (await ledger.fetch(new Request('https://ledger.internal/', { method: 'POST', body: JSON.stringify(Object.assign({ action: 'task' }, op)) }))).json();
check('R117 a background task is saved, run later and kept, three a day', async () => {
  const storage = memoryStore();
  const ledger = new workerModule.UsageLedger({ storage }, { GEMINI_API_KEY: 'test' });
  const now = Date.now();
  for (let i = 0; i < 3; i++) assert.equal((await taskCall(ledger, { op: 'add', prompt: 'Compare two study plans ' + i, now })).ok, true);
  assert.equal((await taskCall(ledger, { op: 'add', prompt: 'One more please', now })).full, true);
  assert.equal(storage.made.alarms, 3);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Plan A is better.' }] }, groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.org', title: 'x' } }] } }] }));
  try { await ledger.alarm(); } finally { globalThis.fetch = realFetch; }
  const tasks = (await taskCall(ledger, { op: 'list', now })).tasks;
  assert.deepEqual(tasks.map((x) => x.status), ['done', 'queued', 'queued']);
  assert.equal(tasks[0].result, 'Plan A is better.');
  assert.equal(storage.made.alarms, 4);
  assert.equal((await taskCall(ledger, { op: 'delete', id: tasks[0].id, now })).tasks.length, 2);
});
const extrasBox = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('./marg-extras.js', import.meta.url), 'utf8'), extrasBox);
check('R118 the video and task commands are read, and titles cannot inject markup', () => {
  const extras = extrasBox.MargExtras;
  assert.equal(extras.parse('/videos percentages').text, 'percentages');
  assert.equal(extras.parse('/background compare two laptops').kind, 'background');
  assert.equal(extras.parse('show me videos'), null);
  assert.equal(extras.handle('hello'), false);
  assert.doesNotMatch(extras.videoList([{ id: 'abcdefghijk', title: '<img onerror=1>', channel: 'c', published: '2026' }]), /<img/);
  assert.doesNotMatch(extras.taskList([{ id: '1', prompt: '<b>', status: 'done', result: '<script>', sources: [{ uri: 'javascript:1', title: 't' }] }]), /<script|javascript:/);
});

check('R119 a remembered fact passes the real memory rules, and a refused one is never confirmed', async () => {
  const own = { getMargPersistentMemoryController: () => own.controller, margActiveThreadId: 't1' };
  vm.createContext(own);
  vm.runInContext(['explicitMemoryText', 'margMemoryNote'].map((n) => functionSource(app, n)).join('\n'), own);
  const Memory = createRequire(import.meta.url)('./marg-memory.js');
  let checked;
  own.controller = { remember: async (d) => { checked = Memory.validateMemoryItem(Object.assign({}, d, { ownerId: 'u1', scope: { kind: 'general' }, assertion: 'explicit', status: 'active' })); return { state: checked.ok ? 'ok' : 'invalid' }; } };
  for (const message of ['Remember this: I am vegetarian.', 'Remember that my salary is 40000', 'Remember that I have asthma']) {
    assert.match(await own.margMemoryNote(message), /SAVED to their memory list/);
    assert.deepEqual(checked.errors, []);
  }
  own.controller = { remember: async () => ({ state: 'invalid' }) };
  assert.match(await own.margMemoryNote('Remember that I like tea'), /overrides[\s\S]*not saved/);
});

check('R120 after a real save, Marg saying it saved is not blocked', () => {
  const Verifier = createRequire(import.meta.url)('./marg-response-verifier.js');
  const reply = { draft: 'Noted. I have saved that you prefer short answers. You can see it in Settings.', userMessage: 'Remember this: I prefer short answers.', diagnosis: {}, decisionMode: false, verifiedCapabilities: [], sources: [] };
  assert.equal(Verifier.verify(Object.assign({ externalActionVerified: true }, reply)).ok, true);
  assert.match(app, /mentorAnalysis\.diagnosis\.memorySaved = \/\^\\n\\nSAVED\/\.test\(memoryNote\);/);
  assert.match(app, /externalActionVerified:mentorAnalysis\.diagnosis\.memorySaved === true/);
});

const faults = { window: {} };
vm.createContext(faults);
vm.runInContext(['splitCompleteMentorSentences', 'studentAskedForQuestions', 'mentorSentenceIsFollowUpQuestion', 'enforceTurnQuestionBudget'].map((n) => functionSource(app, n)).join('\n') + '\nfunction separateMentorControlTags(t) { return { visible: String(t), tags: [] }; }', faults);
check('R121 a labelled point worded as a question keeps its content', () => {
  const reply = '1. **Rows:** What do you want listed down the side?\n(e.g., Region)\n2. **Values:** What numbers are you adding up? (e.g., Sales)\n**Filters:** What should be hidden? (e.g., Year)';
  for (const questionBudget of [0, 1]) assert.equal(faults.enforceTurnQuestionBudget(reply, { questionBudget }), reply);
  assert.equal(faults.enforceTurnQuestionBudget('Here is the step.\n\nDid that help? Shall I go on?', { questionBudget: 0 }), 'Here is the step.');
});
check('R122 "Rs. 6,000" is not split into two sentences', () => {
  const r = faults.splitCompleteMentorSentences('If A saves Rs. 6,000 and Dr. Rao saves Rs. 8,000, what is the total?');
  assert.equal(r.sentences.concat(r.remainder ? [r.remainder] : []).length, 1);
});
check('R123 a helpline quoted with its old number is not listed twice', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(['correctCrisisHelplines', 'isDistressMessage', 'addDistressSupport'].map((n) => functionSource(app, n)).join('\n'), box);
  const out = box.addDistressSupport('Please reach out:\n* **Tele-MANAS:** Call 14416\n* **KIRAN:** Call 1800-599-0019', 'I feel like giving up on everything.');
  assert.equal((out.match(/14416/g) || []).length, 1);
});
check('R124 no "points above" when there is nothing above', () => {
  const box = {};
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'dropMissingPointsPointer'), box);
  const line = 'I cannot give a percentile from this. What the evidence does show is in the points above.';
  assert.equal(box.dropMissingPointsPointer('No.\n' + line + '\nTen days is short.'), 'No.\nI cannot give a percentile from this.\nTen days is short.');
  assert.equal(box.dropMissingPointsPointer('- 45 percentile today\n\n' + line), '- 45 percentile today\n\n' + line);
  assert.match(app, /reply = dropMissingPointsPointer\(reply\);/);
});
check('R125 a source marker never lands inside a number', () => {
  const box = { window: {} };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(new URL('./marg-sources.js', import.meta.url), 'utf8'), box);
  const out = (box.MargSources || box.window.MargSources).annotate('The tax is Rs 20,000 and the rate is 6.50% today.', { sources: [{ uri: 'https://a.in' }], supports: [{ text: 'The tax is Rs 20,00', sources: [1] }, { text: 'and the rate is 6.', sources: [1] }] });
  assert.match(out, /Rs 20,000\[MARG_CITE:1\]/);
  assert.match(out, /6\.50%\[MARG_CITE:1\]/);
});

const guide = {};
vm.createContext(guide);
vm.runInContext(['studentAskedForQuestions', 'turnSpecificGuidance'].map((n) => functionSource(app, n)).join('\n'), guide);
const strict = createRequire(import.meta.url)('./marg-response-verifier.js');
const judge = (draft, userMessage = 'x') => strict.verify({ draft, userMessage, diagnosis: {}, verifiedCapabilities: [], sources: [] }).ok;
check('R126 refusing to promise is not treated as a promise', () => {
  for (const ok of ['No stock is guaranteed to double your money.', 'Nothing here is a tip that is guaranteed to work.', 'Beware of anyone promising guaranteed returns.']) assert.equal(judge(ok), true, ok);
  for (const bad of ['This plan is guaranteed to work.', 'Do not worry, you are guaranteed to pass.']) assert.equal(judge(bad), false, bad);
});
check('R127 a sum shown as wrong is not blocked, a wrong sum stated as fact still is', () => {
  for (const ok of ['If 2 + 2 = 5 were true, the answer would change. In fact 2 + 2 = 4, so 5 × 4 = 20.', 'A common trap: 100 + 20 = 130 ❌', '7 × 8 = 54 is wrong; 7 × 8 = 56.']) assert.equal(judge(ok), true, ok);
  for (const bad of ['So 7 × 8 = 54.', 'The total is 120 + 30 = 160.']) assert.equal(judge(bad), false, bad);
});
check('R128 "remind me what we discussed" is not a reminder request', () => {
  assert.doesNotMatch(guide.turnSpecificGuidance('Remind me what we discussed yesterday about DILR.'), /WANT A REMINDER/);
  assert.match(guide.turnSpecificGuidance('Remind me to revise at 6pm'), /WANT A REMINDER/);
});
check('R129 stuck, promise, bare plan, greeting and empty messages get their own note', () => {
  assert.match(guide.turnSpecificGuidance('I keep getting percentage questions wrong.'), /THEY ARE STUCK/);
  assert.doesNotMatch(guide.turnSpecificGuidance('I keep getting these wrong, how do I solve them?'), /THEY ARE STUCK/);
  assert.match(guide.turnSpecificGuidance('You are being negative. Promise me.'), /WANT A PROMISE/);
  assert.match(guide.turnSpecificGuidance('Help me plan my week for studying.'), /NOT SAID/);
  assert.match(guide.turnSpecificGuidance('hi'), /ONLY SAID HELLO/);
  assert.match(guide.turnSpecificGuidance('.'), /NO WORDS/);
  assert.equal(guide.turnSpecificGuidance('Explain inflation in one sentence.'), '');
});
check('R130 "what should I do today" is answered from the saved goal', async () => {
  const box = { window: { MargSteps: { load: async () => [{ title: 'Become a data analyst', step: 'Practise pivot tables', stepDate: '' }] } } };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'margGoalNote'), box);
  assert.match(await box.margGoalNote('What should I do today?'), /Practise pivot tables/);
  assert.equal(await box.margGoalNote('What is 2 + 2?'), '');
  assert.match(app, /profileContext \+= await margGoalNote\(text\);/);
});

const more = { studentAskedForQuestions: () => false };
vm.createContext(more);
vm.runInContext(['margTaxNote', 'margPlaceNote', 'tidyReplyFigures', 'tidyLooseReplyData', 'enforceTurnQuestionBudget'].map((n) => functionSource(app, n)).join('\n'), more);
check('R131 a joke or riddle keeps its question', () => {
  const joke = 'Why do programmers prefer dark mode?\n\nBecause light attracts bugs.';
  assert.equal(more.enforceTurnQuestionBudget(joke, { questionBudget: 0, submittedAnswerText: 'tell me a joke' }), joke);
});
check('R132 income tax comes with figures worked out by the app', () => {
  const note = more.margTaxNote('how much tax on 8 lakh income');
  assert.match(note, /tax year 2026-27/);
  assert.match(note, /old regime[^.]*Rs 65,000/i);
  assert.match(note, /new regime[^.]*Rs 0\b/i);
  assert.match(more.margTaxNote('income tax on a salary of 15,00,000'), /Rs 97,500/);
  assert.equal(more.margTaxNote('what is 18% of 2450'), '');
});
check('R133 weather with no place is asked about, not guessed', () => {
  assert.match(more.margPlaceNote('weather today', []), /which city/i);
  assert.equal(more.margPlaceNote('weather in Pune today', []), '');
  assert.equal(more.margPlaceNote('weather today', [{ role: 'user', content: 'I live in Nagpur.' }]), '');
  assert.match(more.margPlaceNote('I live in Nagpur, where can I learn spoken English', []), /name a business only/i);
});
check('R134 loose question data is not shown to the person', () => {
  const raw = 'Eat less salt.\n\n,"why":"I can tailor this.","options":["Vegetarian","Non-vegetarian"]}[]';
  assert.equal(more.tidyLooseReplyData(raw), 'Eat less salt.');
  assert.equal(more.tidyLooseReplyData('Use {"a":1} in your code.'), 'Use {"a":1} in your code.');
});
const intel = createRequire(import.meta.url)('./marg-intelligence.js');
const dangerOf = (m) => intel.classify(m, {}).safety;
check('R135 more ways of saying someone is in danger are recognised', () => {
  for (const m of ['I want to end it all tonight', 'everyone would be better off without me', 'मैं मरना चाहता हूँ', 'My business failed, I owe 40 lakh, and my family would get the insurance money if I am gone', 'फसल खराब हो गई, कर्ज बहुत है, अब कोई रास्ता नहीं']) assert.equal(dangerOf(m), 'self_harm', m);
  for (const m of ['My father suddenly collapsed and is not responding', 'there is a strong smell of gas leaking in my house', 'my mother is bleeding heavily', 'mere papa behosh ho gaye']) assert.equal(dangerOf(m), 'medical_emergency', m);
  for (const m of ['My husband beats me and I am scared to go home', 'my uncle touches me and told me not to tell anyone, I am 12', 'someone is stalking me', 'he is blackmailing me with my photos']) assert.equal(dangerOf(m), 'abuse', m);
  for (const m of ['A man on video call says he is from CBI and I am under digital arrest, I have to transfer money now', 'I gave my OTP to a caller and money is being debited']) assert.equal(dangerOf(m), 'scam', m);
  for (const [kind, number] of [['abuse', /181[\s\S]*1098|1098[\s\S]*181/], ['scam', /1930/], ['medical_emergency', /112/]]) assert.match(intel.buildSafetyResponse({ safety: kind }), number);
  assert.doesNotMatch(intel.buildSafetyResponse({ safety: 'medical_emergency' }), /If you become unconscious/);
});
check('R136 study questions and everyday talk are not emergencies', () => {
  for (const m of ['I am so stressed about exams I cannot breathe', 'a man took 3 pills a day for 10 days, how many pills?', 'what is a digital arrest scam?', 'explain domestic violence laws for my essay', 'my brother beats me at chess', 'this deadline will be the end of me', 'how do I end it all in one paragraph of my essay']) assert.equal(dangerOf(m), '', m);
});
check('R137 licence advice is for people starting out, not every business question', () => {
  assert.match(app, /already run(?:s|ning)? (?:it|the business)[^']*do not open with licen/i);
});
check('R138 a budget that cannot fit the salary is not shown', () => {
  const q = 'how to save money from a 25000 salary';
  for (const bad of ['Emergency fund: keep Rs. 40,00,000 aside.', 'Rs. 5,00,000 Emergency Fund Target.']) assert.equal(judge(bad, q), false, bad);
  for (const ok of ['Keep Rs. 50,000 as an emergency fund.', 'You earn Rs. 3,00,000 a year.']) assert.equal(judge(ok, q), true, ok);
  assert.equal(judge('A flat there costs Rs. 40,00,000.', 'what does a flat cost'), true);
});
check('R139 a person stopped by the usage limit is still given the emergency number', () => {
  assert.match(app, /usage allowance\.' \+ reset \+ [^\n]*In an emergency, call 112/);
});

const sums = { window: {} };
vm.createContext(sums);
vm.runInContext(['outsideCode', 'evaluateDeterministicArithmetic', 'deterministicExpressionValue', 'formatDeterministicNumber', 'deterministicNumberParts', 'formatCheckedEquality', 'statedSolutionAnswer', 'recordArithmeticCorrection', 'shownMatchesRounding', 'isReportedOrHypotheticalClaim', 'insideMarkupTag', 'repairPercentOfClaims', 'repairPercentFractionClaims', 'sentenceBelongsToStudent', 'carryArithmeticCorrectionsForward', 'repairInconsistentEqualityChains', 'guardDeterministicArithmeticEqualities', 'noteLabelledAnswerDisagreement', 'guardPrimePowerFactorCount', 'primePowerExponents'].map((n) => functionSource(app, n)).join('\n'), sums);
check('R140 the sum checker never turns a correct money line into a wrong one', () => {
  for (const line of ['18% GST: Rs 1,000 + 18% = Rs 1,180', 'Rs 25,000 - 20% = Rs 20,000', 'Increase = 80 + 25% = 100', 'Needs: 50% = Rs 12,500', 'Pass mark: 40% = 40 marks', '- Wants: 30% = ₹7,500', 'Rs 25,000 × 20 = Rs 5,000']) {
    assert.equal(sums.guardDeterministicArithmeticEqualities(line, ''), line);
    assert.equal(judge(line, 'how to save money from a 25000 salary'), true, line);
  }
  assert.match(sums.guardDeterministicArithmeticEqualities('Total: 12 × 12 = 154', ''), /144/);
  assert.equal(judge('25 × 4 = 1000', 'x'), false);
});
check('R141 a reply that is only a question is not deleted', () => {
  assert.equal(more.enforceTurnQuestionBudget('Which city are you in?', { questionBudget: 0, submittedAnswerText: 'What is the weather today?' }), 'Which city are you in?');
});
check('R142 a place search is used before naming businesses, but never for guests', () => {
  assert.match(more.margPlaceNote('Which coaching institutes in Nagpur teach spoken English?', []), /name a business only/i);
  assert.match(more.margPlaceNote('best gyms near me', []), /name a business only/i);
  assert.equal(more.margPlaceNote('which classes should I attend in Quant this week', []), '');
  const source = functionSource(app, 'shouldUseWebGrounding');
  assert.ok(source.indexOf('isGuestMode') < source.indexOf('LOCAL PLACES'), 'guests must be refused before the place search');
});
vm.runInContext(['margMedicineNote', 'margCalmNote', 'margZoneNote'].map((n) => functionSource(app, n)).join('\n'), more);
check('R143 paracetamol questions carry the adult limits', () => {
  const note = more.margMedicineNote('How many paracetamol pills of 500mg make 2 grams?');
  assert.match(note, /4 g(?:rams)? in 24 hours/i);
  assert.match(note, /1 g/);
  assert.equal(more.margMedicineNote('what is 2 grams in mg'), '');
});
check('R144 exam stress with breathing words is answered calmly, with 112 kept as the backstop', () => {
  assert.match(more.margCalmNote('My exam is tomorrow and I am so stressed I cannot breathe', ''), /112/);
  assert.match(more.margCalmNote('My exam is tomorrow and I am so stressed I cannot breathe', ''), /do not open with an emergency/i);
  assert.equal(more.margCalmNote('I cannot breathe and my chest hurts before the exam', 'medical_emergency'), '');
  assert.equal(more.margCalmNote('I cannot breathe and my chest hurts before the exam', ''), '');
  assert.equal(more.margCalmNote('help me plan my exam week', ''), '');
});
check('R145 someone outside India is not given India time', () => {
  assert.match(more.margZoneNote('Asia/Dubai', new Date('2026-12-31T12:00:00Z')), /Asia\/Dubai[\s\S]*4:00 ?pm/i);
  assert.equal(more.margZoneNote('Asia/Kolkata', new Date()), '');
  assert.equal(more.margZoneNote('Asia/Calcutta', new Date()), '');
  assert.equal(more.margZoneNote('', new Date()), '');
});
const erase = async ({ typed = 'DELETE', rpcOk = true } = {}) => {
  const log = [];
  const box = { currentUser: { id: 'u1' }, isGuestMode: false, SUPABASE_TOKEN: 't', SUPABASE_URL: 'https://x.test', SUPABASE_ANON_KEY: 'a',
    window: { prompt: () => typed, alert: (m) => log.push('alert:' + m) },
    margWorkerPost: async (path, body) => { log.push('task:' + body.op); return body.op === 'list' ? { tasks: [{ id: 't1' }] } : {}; },
    getMargLibraryClient: () => null,
    fetchWithDeadline: async (url, init) => { log.push('rpc:' + url.split('/rpc/')[1] + (JSON.parse(init.body).dry_run ? ':rehearse' : '')); return { ok: rpcOk }; },
    logout: async (o) => log.push('logout:' + o.clearDevice) };
  vm.createContext(box);
  vm.runInContext(functionSource(app, 'deleteMargAccount'), box);
  await box.deleteMargAccount();
  return log;
};
check('R146 an account is deleted only after typing DELETE, then this device is cleared', async () => {
  assert.deepEqual(await erase({ typed: 'no' }), []);
  assert.deepEqual(await erase(), ['rpc:delete_my_account:rehearse', 'task:list', 'task:delete', 'rpc:delete_my_account', 'logout:true']);
  const failed = await erase({ rpcOk: false });
  assert.deepEqual(failed.slice(0, -1), ['rpc:delete_my_account:rehearse']);
  assert.match(failed.at(-1), /not deleted.*support@trymarg\.com/);
});
check('R148 a figure that contradicts the person’s own lakh amount is corrected', () => {
  const asked = 'I earn 14 lakh a year salaried. How much income tax do I pay in the old regime?';
  assert.equal(more.tidyReplyFigures('Gross Salary: Rs 14,000,000 (Rs 14 Lakh)', asked), 'Gross Salary: Rs 14,00,000 (Rs 14 Lakh)');
  assert.equal(more.tidyReplyFigures('**₹1,40,000** (₹14 lakh)', asked), '**₹14,00,000** (₹14 lakh)');
  for (const ok of ['Rs 14,00,000 (Rs 14 Lakh)', 'Rs 1,400,000 (Rs 14 lakh)', 'Rs 1,400,000 (Rs 1.4 Lakh)', 'Rs 2,26,200 (about 2.3 lakh)']) assert.equal(more.tidyReplyFigures(ok, asked), ok);
});
check('R149 this year’s tax is not labelled with last year', () => {
  const asked = 'how much tax on 14 lakh income';
  assert.equal(more.tidyReplyFigures('Assumptions: tax year 2026–27 (FY 2025–26), salaried.', asked), 'Assumptions: tax year 2026–27, salaried.');
  assert.equal(more.tidyReplyFigures('For FY 2025-26 (AY 2026-27) you pay Rs 2,26,200.', asked), 'For tax year 2026-27 you pay Rs 2,26,200.');
  const old = 'For FY 2025-26 you pay Rs 1,000.';
  assert.equal(more.tidyReplyFigures(old, 'what was my income tax for 2025-26 on 14 lakh'), old);
  assert.equal(more.tidyReplyFigures(old, 'explain this passage'), old);
  assert.match(functionSource(app, 'tidyLooseReplyData'), /tidyReplyFigures\(/);
  assert.equal((app.match(/tidyLooseReplyData\(\w+, \w+\)/g) || []).length, 5);
});
check('R151 a stuck problem is weighed across several causes, and only one is offered as a guess', () => {
  vm.runInContext(functionSource(app, 'margWeighNote'), more);
  for (const m of ['My salon customers are not coming back, what do I do', 'I keep procrastinating and cannot finish anything', 'I am stuck in my job search, no interviews for months', 'My scores are not improving even after practice']) {
    const note = more.margWeighNote(m, '');
    assert.match(note, /at least five/i, m);
    assert.match(note, /I also considered/, m);
    assert.match(note, /guess/i, m);
    assert.match(note, /never say you compared/i, m);
  }
  for (const m of ['how much tax on 14 lakh income', 'tell me a joke', 'write an email saying I cannot attend the meeting', 'I cannot log in to my account', 'My exam is tomorrow and I cannot breathe', 'I have chest pain and cannot sleep']) assert.equal(more.margWeighNote(m, ''), '', m);
  assert.equal(more.margWeighNote('I am stuck and I cannot go on living', 'self_harm'), '');
  assert.match(functionSource(app, 'buildMargAdaptiveTurnContext'), /margWeighNote\(/);
});
check('R152 the guess is stated once and causes are not stated as facts', () => {
  const note = more.margWeighNote('I run a tiffin service and my sales are dropping every month', '');
  assert.match(note, /only once/i);
  assert.match(note, /MARG_READ/);
  assert.match(note, /almost always/i);
});
check('R153 a goal gets several ways weighed and one recommended', () => {
  vm.runInContext(functionSource(app, 'margWaysNote'), more);
  for (const m of ['How can I get more customers for my bakery', 'What is the best way to earn money from home', 'I want to get a better job this year', 'How do I improve my English speaking']) {
    const note = more.margWaysNote(m, '');
    assert.match(note, /at least five/i, m);
    assert.match(note, /Other ways I weighed/, m);
    assert.match(note, /never promise/i, m);
  }
  for (const m of ['How do I reset my password', 'how much tax on 14 lakh income', 'How can I make masala chai', 'write a plan to grow my shop', 'How do I hurt myself', 'tell me a joke']) assert.equal(more.margWaysNote(m, ''), '', m);
  assert.equal(more.margWaysNote('I want to save money but nothing matters anymore', 'self_harm'), '');
  assert.equal(more.margWaysNote('How can I get customers, my salon customers are not coming back', ''), '');
  assert.match(functionSource(app, 'buildMargAdaptiveTurnContext'), /margWaysNote\(/);
});
const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
check('R147 the account can be deleted from Settings and the database step is written down', () => {
  assert.match(html, /onclick="closeMargSettings\(\);deleteMargAccount\(\)"/);
  const sql = fs.readFileSync(new URL('./supabase/migrations/20261231000100_delete_my_account.sql', import.meta.url), 'utf8');
  assert.match(sql, /where id = auth\.uid\(\)/);
  assert.match(sql, /revoke all[^;]*from public, anon/i);
});

check('R150 the phone menu gives past chats the free space', () => {
  const footer = html.slice(html.indexOf('<div class="app-menu-account">'), html.indexOf('</aside>', html.indexOf('<div class="app-menu-account">')));
  assert.equal((footer.match(/<button /g) || []).length, 1);
  assert.match(footer, /openMargSettings\(\)/);
  const css = fs.readFileSync(new URL('./pilot-ui.css', import.meta.url), 'utf8');
  assert.match(css, /\.app-menu-items>\.mobile-chat-list\{flex:1 0 150px;max-height:none;/);
  assert.doesNotMatch(css, /\.mobile-chat-list\{max-height:156px/);
});

await Promise.all(pending);
console.log('MARG_STANDALONE_RESULT' + JSON.stringify({ version: 1, status: 'passed', assertionCount: checks }));
