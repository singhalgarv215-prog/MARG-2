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

console.log('RESULT ' + passed + ' adaptive-chat checks passed (extracted functions; no live model)');
