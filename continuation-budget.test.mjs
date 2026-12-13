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
    return { json:async () => responses.shift() };
  },
  statedSolutionAnswer:() => null,
  expandMentorAskTags:value => String(value || ''),
  isGenericConversationalOptionSet:() => false,
  MargStudy:{
    looksCutOff:value => !/[.!?]\s*$/.test(String(value || '').trim()),
    buildContinuationPrompt:() => 'Continue exactly.',
    stitchContinuation:(a, b) => String(a).replace(/\s+$/, '') + ' ' + String(b).trim()
  }
});
[
  'continuationRoundsFor', 'splitCompleteMentorSentences', 'hasUnclosedMentorMarker',
  'getGeminiText', 'isGeminiStructuredResponseTruncated', 'mentorReplyLooksUnfinished',
  'copyRequestForContinuation', 'applyContinuationOverride', 'stripTruncatedMentorControls', 'preservedMentorPieces',
  'redundantSolutionCloserLine', 'closerLinesNearlySame', 'stripRepeatedSolutionBlocks',
  'stripRedundantSolutionClosers', 'mentorSolutionAlreadyComplete', 'continuationChunkIsRedundant',
  'unfinishedMentorReply', 'resolveStudyReply'
].forEach(name => vm.runInContext(extract(name), ctx));

const payload = (text, truncated = true) => ({
  candidates:[{ finishReason:truncated ? 'MAX_TOKENS' : 'STOP', content:{ parts:[{ text }] } }],
  margRequest:{ truncated }
});
const request = { contents:[{ role:'user', parts:[{ text:'Explain it.' }] }], generationConfig:{ maxOutputTokens:16384 } };
let checks = 0;
async function check(name, fn) { await fn(); checks += 1; console.log('PASS ' + name); }

await check('CB1 a study reply can use two continuation rounds and finish without a cutoff notice', async () => {
  calls = 0;
  responses = [payload('continues through the second part'), payload('and finishes the full set.', false)];
  const rounds = ctx.continuationRoundsFor({ responseShape:'study', studyTurnType:'generate_questions' });
  const out = await ctx.resolveStudyReply(payload('The full set starts here'), request, 1000, { maxContinuationRounds:rounds });
  assert.equal(rounds, 4);
  assert.equal(calls, 2);
  assert.equal(out, 'The full set starts here continues through the second part and finishes the full set.');
  assert.equal(ctx.resolveStudyReply.unfinished, false);
  assert.doesNotMatch(out, /This reply was cut short|\[CONTEXT: cut_short_reply\]/);
  [
    { studyTurnType:'continue' },
    { bookQuestionList:true },
    { comprehensivePlanning:true },
    { responseShape:'plan' },
    { intent:'planning' },
    { intent:'answer_review' }
  ].forEach(diagnosis => assert.equal(ctx.continuationRoundsFor(diagnosis), 4));
});

await check('CB2 a study reply still unfinished after four rounds keeps the cutoff notice and Continue action', async () => {
  calls = 0;
  responses = [payload('part two continues'), payload('part three continues'), payload('part four continues'), payload('part five continues')];
  const rounds = ctx.continuationRoundsFor({ responseShape:'study', studyTurnType:'continue' });
  const out = await ctx.resolveStudyReply(payload('The long lesson begins'), request, 1000, { maxContinuationRounds:rounds });
  assert.equal(rounds, 4);
  assert.equal(calls, 4);
  assert.equal(ctx.resolveStudyReply.unfinished, true);
  assert.match(out, /This reply was cut short\./);
  assert.match(out, /\[OPTIONS: Continue\]\[CONTEXT: cut_short_reply\]/);
});

await check('CB3 a short conversational reply receives one continuation and then the cutoff control', async () => {
  calls = 0;
  responses = [payload('the first continuation still trails')];
  const rounds = ctx.continuationRoundsFor({ responseShape:'normal', intent:'general_mentor' });
  const out = await ctx.resolveStudyReply(payload('The short answer starts'), request, 1000, { maxContinuationRounds:rounds });
  assert.equal(rounds, 1);
  assert.equal(calls, 1);
  assert.equal(ctx.resolveStudyReply.unfinished, true);
  assert.match(out, /This reply was cut short\./);
  assert.match(out, /\[OPTIONS: Continue\]\[CONTEXT: cut_short_reply\]/);
});

console.log('MARG_STANDALONE_RESULT ' + JSON.stringify({ status:'passed', assertionCount:checks, failedAssertions:0, skippedAssertions:0 }));
