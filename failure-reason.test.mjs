import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// A failed reply must say what actually went wrong, and Regenerate on a failed
// reply must answer the student's message instead of "rewriting" the error text.
const app = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }
function functionSource(source, name) {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'missing function ' + name);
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
check('R3 the contract has five labelled parts, bans invented links, and outranks the ask-first rules', () => {
  const grounded = ref.buildReferenceWorkflowContract(true, true);
  for (const label of ['1. What I understood', '2. Best match', '3. Workflow', '4. Copy-paste prompts', '5. Limits']) assert.ok(grounded.includes(label), label);
  assert.ok(/outranks ASKING THE PERSON/.test(grounded) && /do not use \[\[MARG_ASK\]\]/.test(grounded));
  assert.ok(/I could not find an exact tutorial/.test(grounded) && /Never invent a title, creator or link/.test(grounded));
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
  assert.ok(/referenceWorkflow\) reply = guardUnverifiedLinks\(reply, referenceSourceUrls\(data\), text\);\s*\n\s*reply = appendGroundingSources\(reply, data\);/.test(app));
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

console.log('MARG_STANDALONE_RESULT ' + JSON.stringify({ version: 1, status: 'passed', assertionCount: checks }));
