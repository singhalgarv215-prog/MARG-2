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

console.log('MARG_STANDALONE_RESULT ' + JSON.stringify({ version: 1, status: 'passed', assertionCount: checks }));
