import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
let passed = 0;
function check(name, fn) { try { fn(); passed += 1; console.log('PASS ' + name); } catch (e) { console.log('FAIL ' + name); console.log(e && e.stack || e); process.exitCode = 1; } }
function extract(name) {
  const start = app.search(new RegExp('\\n(?:async )?function ' + name + '\\('));
  assert.ok(start >= 0, 'missing ' + name);
  let i = app.indexOf('{', start), depth = 0;
  for (; i < app.length; i += 1) { if (app[i] === '{') depth += 1; if (app[i] === '}') { depth -= 1; if (depth === 0) break; } }
  return app.slice(start + 1, i + 1);
}

check('AD1 a hopeless sentence is no longer answered by a fixed local reply; the model writes it', () => {
  const ctx = vm.createContext({ replies: [], maybeHandleVisionTurn: () => false, directCatScoreReply: () => '', directPercentOfReply: () => '', directTrainPlatformReply: () => '', directCutoffLimitReply: () => '', finishLocalFactReply(r) { ctx.replies.push(r); return true; } });
  vm.runInContext(extract('directDiscouragementReply') + extract('maybeHandleDirectTask'), ctx);
  assert.equal(ctx.maybeHandleDirectTask('I think I will never clear CAT, everyone is ahead of me'), false);
  assert.equal(ctx.replies.length, 0);
});

check('AD2 the model is told how to answer it: acknowledge, no guessed cause or section, ask for one real thing', () => {
  const ctx = vm.createContext({});
  vm.runInContext(extract('directDiscouragementReply') + extract('discouragementGuidance'), ctx);
  const g = ctx.discouragementGuidance('I think I will never clear CAT, everyone is ahead of me');
  assert.match(g, /acknowledge/i);
  assert.match(g, /do not guess|not guess/i);
  assert.match(g, /one (?:concrete|real)/i);
  assert.equal(ctx.discouragementGuidance('Explain compound interest'), '');
  assert.equal(ctx.discouragementGuidance('What is the CAT exam pattern?'), '');
});

check('AD3 the guidance is attached to the turn context the model receives', () => {
  assert.match(extract('buildMargAdaptiveTurnContext'), /discouragementGuidance\(/);
});

check('AD4 plausible one-word topics are guided to the model while the local guard stays narrow', () => {
  assert.match(extract('buildMargAdaptiveTurnContext'), /oneWordTopicGuidance\(/);
  const shortGuard = extract('ambiguousShortInputClarification');
  assert.match(shortGuard, /noVowel \|\| repeatedKey/);
  assert.doesNotMatch(shortGuard, /return 'I may be reading[\s\S]*What did you mean\?';\s*\n}\s*$/);
});

check('AD5 current CAT duration questions are no longer answered by the pre-model fixed handler', () => {
  const send = extract('sendMessage');
  assert.doesNotMatch(send, /maybeHandleDirectTask\(text\) \|\| maybeHandleCatDurationQuestion\(text\)/);
  assert.match(send, /maybeHandleStopSummary\(text\) \|\| maybeHandleDirectTask\(text\)/);
});

check('AD6 active length instructions adapt to the task without a hard sentence or word target', () => {
  assert.doesNotMatch(app, /Your replies run one to three sentences by default/);
  const turnContract = app.slice(app.indexOf('function describeTurnResponseContract'), app.indexOf('function removeMentorProcessMetaLanguage'));
  assert.doesNotMatch(turnContract, /about 40-90 words/);
  assert.match(turnContract, /Match the response length to the work required/);
});

check('AD7 a valid model ending is parsed before fallback selection', () => {
  const apply = extract('applyConversationClose');
  assert.match(apply, /parseModelConversationClose\(text\)/);
  assert.match(apply, /if \(modelClose\)/);
  assert.match(extract('conversationCloseInstruction'), /write the fitting ending yourself/);
});

console.log('RESULT ' + passed + ' adaptive-chat checks passed (extracted functions; no live model)');
