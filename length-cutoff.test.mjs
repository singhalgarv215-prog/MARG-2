import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
function extract(name) {
  const start = source.search(new RegExp('\\n(?:async )?function ' + name + '\\('));
  assert.ok(start >= 0, 'missing ' + name);
  let i = source.indexOf('{', start), depth = 0;
  for (; i < source.length; i += 1) {
    const c = source[i];
    if (c === '{') depth += 1;
    if (c === '}') { depth -= 1; if (depth === 0) break; }
  }
  return source.slice(start + 1, i + 1);
}

let responses = [];
let calls = 0;
const ctx = vm.createContext({
  console:{ info(){}, error(){}, warn(){} },
  WORKER_URL:'https://worker.invalid',
  fetchWithTimeout:async () => {
    calls += 1;
    const payload = responses.shift();
    return { json:async () => payload };
  },
  parseGeneratedJson:value => JSON.parse(String(value).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '')),
  statedSolutionAnswer:() => null,
  expandMentorAskTags:value => String(value || ''),
  isGenericConversationalOptionSet:() => false,
  MargStudy:{
    looksCutOff:value => !/[.!?]\s*$/.test(String(value || '').trim()) || /```[^`]*$/.test(String(value || '')),
    buildContinuationPrompt:() => 'Continue exactly.',
    stitchContinuation:(a, b) => String(a).replace(/\s+$/, '') + ' ' + String(b).trim()
  }
});
[
  'splitCompleteMentorSentences', 'hasUnclosedMentorMarker',
  'getGeminiText', 'isGeminiStructuredResponseTruncated', 'mentorReplyLooksUnfinished',
  'copyRequestForContinuation', 'applyContinuationOverride', 'stripTruncatedMentorControls', 'preservedMentorPieces',
  'redundantSolutionCloserLine', 'closerLinesNearlySame', 'stripRepeatedSolutionBlocks',
  'stripRedundantSolutionClosers', 'mentorSolutionAlreadyComplete',
  'continuationChunkIsRedundant', 'unfinishedMentorReply', 'normalizeConversationalOptionLabel',
  'pendingOptionsFromAssistantText', 'stripMentorDisplayControlTags', 'resolveStudyReply'
].forEach(name => vm.runInContext(extract(name), ctx));

const payload = (text, truncated = true) => ({
  candidates:[{ finishReason:truncated ? 'MAX_TOKENS' : 'STOP', content:{ parts:[{ text }] } }],
  margRequest:{ truncated }
});
const request = { contents:[{ role:'user', parts:[{ text:'Explain it.' }] }], generationConfig:{ maxOutputTokens:2048 } };
let checks = 0;
async function check(name, fn) { await fn(); checks += 1; console.log('PASS ' + name); }

await check('LC1 normal text continues once and joins without overlap', async () => {
  calls = 0; responses = [payload('continues and finishes.', false)];
  const out = await ctx.resolveStudyReply(payload('The answer starts but'), request, 1000, { maxContinuationRounds:1 });
  assert.equal(calls, 1);
  assert.equal(out, 'The answer starts but continues and finishes.');
  assert.equal(ctx.resolveStudyReply.unfinished, false);
});

await check('LC2 a second truncation shows a plain cutoff note and executable Continue control', async () => {
  calls = 0; responses = [payload('still trails into')];
  const out = await ctx.resolveStudyReply(payload('A complete first sentence. Then it trails into'), request, 1000, { maxContinuationRounds:1 });
  const visible = ctx.stripMentorDisplayControlTags(out);
  assert.equal(calls, 1);
  assert.match(visible, /This reply was cut short\./);
  assert.match(out, /\[OPTIONS: Continue\]\[CONTEXT: cut_short_reply\]/);
  assert.doesNotMatch(visible, /MARG_CUTOFF_POINT|It stopped here|Then it trails into|still trails into/);
});

await check('LC3 open fence, incomplete list item and incomplete table row are not presented', async () => {
  const cases = [
    'Useful answer.\n\n```js\nconst unfinished =',
    'Useful answer.\n\n- complete point.\n- unfinished',
    'Useful answer.\n\n| A | B |\n|---|---|\n| done | row |\n| broken'
  ];
  for (const value of cases) {
    const out = ctx.unfinishedMentorReply(value);
    const visible = ctx.stripMentorDisplayControlTags(out);
    assert.match(visible, /^Useful answer\./);
    assert.doesNotMatch(visible, /```|unfinished|broken/);
  }
});

await check('LC4 partial citation and source markers are removed and not duplicated', async () => {
  const out = ctx.unfinishedMentorReply('Supported fact.[MARG_CITE:1]\n\n[MARG_SOURCES:%7Bbad');
  assert.match(out, /^Supported fact\./);
  assert.doesNotMatch(out, /MARG_CITE|MARG_SOURCES/);
  assert.equal((out.match(/This reply was cut short\./g) || []).length, 1);
});

await check('LC5 streamed final truncation flag follows the same one-continuation path', async () => {
  calls = 0; responses = [payload('Additional finish.', false)];
  const streamedFinal = { candidates:[{ finishReason:'STOP', content:{ parts:[{ text:'Streamed first sentence.' }] } }], margRequest:{ truncated:true } };
  const out = await ctx.resolveStudyReply(streamedFinal, request, 1000, { maxContinuationRounds:1 });
  assert.equal(calls, 1);
  assert.equal(out, 'Streamed first sentence. Additional finish.');
});

await check('LC6 truncated JSON fails closed rather than returning a fragment', async () => {
  calls = 0; responses = [payload('{"items":[', true), payload('{"items":[', true), payload('{"items":[', true), payload('{"items":[', true)];
  await assert.rejects(() => ctx.resolveStudyReply(payload('{"items":[', true), request, 1000, { json:true }), /Generated JSON stopped/);
});

await check('LC7 the saved value itself contains the durable note and Continue marker', async () => {
  const saved = ctx.unfinishedMentorReply('One complete sentence. A dangling');
  const reloaded = String(saved);
  assert.match(reloaded, /This reply was cut short\./);
  assert.match(reloaded, /\[OPTIONS: Continue\]\[CONTEXT: cut_short_reply\]/);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.pendingOptionsFromAssistantText(reloaded))), { options:['Continue'], context:'cut_short_reply', config:null });
  assert.match(source, /await sendConversationalMessage\(answer, context\);/);
  assert.match(source, /saveChatMessage\('assistant', reply\)/);
});

console.log('MARG_STANDALONE_RESULT ' + JSON.stringify({ status:'passed', assertionCount:checks, failedAssertions:0, skippedAssertions:0 }));
