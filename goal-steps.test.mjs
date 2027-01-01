import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Goal steps, progress and Pause, from the real marg-steps.js (rules only, no screen or storage).
let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }
let n = 0;
const sandbox = { crypto: { randomUUID: () => 'id' + (++n) }, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL('./marg-steps.js', import.meta.url), 'utf8'), sandbox);
const S = sandbox.MargSteps;
const plain = (value) => JSON.parse(JSON.stringify(value));
const goal = (extra) => Object.assign(S.makeGoal({ title: 'Start a podcast' }), extra);

check('G1 no steps means no progress bar, never an invented 0%', () => {
  assert.equal(S.progress(goal()), null);
});
check('G2 adding steps keeps the one already planned and counts only ticked steps', () => {
  let g = goal({ step: 'Pick a name' });
  g = S.addStep(g, 'Record a test episode');
  assert.deepEqual(plain(g.steps), [{ t: 'Pick a name', d: false }, { t: 'Record a test episode', d: false }]);
  assert.equal(g.step, 'Pick a name');
  assert.deepEqual(plain(S.progress(g)), { done: 0, total: 2, pct: 0 });
});
check('G3 ticking a step moves the next step on and records it; unticking takes it back', () => {
  let g = S.addStep(S.addStep(goal(), 'A'), 'B');
  g = S.toggleStep(g, 0);
  assert.equal(g.step, 'B');
  assert.deepEqual(plain(S.progress(g)), { done: 1, total: 2, pct: 50 });
  assert.deepEqual(Array.from(g.history, (h) => h.step), ['A']);
  g = S.toggleStep(g, 0);
  assert.equal(g.step, 'A');
  assert.equal(g.history.length, 0);
});
check('G4 "I did it" also ticks that step in the list', () => {
  let g = S.addStep(S.addStep(goal(), 'A'), 'B');
  g = S.done(g, '', '');
  assert.equal(g.steps[0].d, true);
  assert.equal(g.step, 'B');
  g = S.done(g, 'C', '');
  assert.deepEqual(Array.from(g.steps, (s) => [s.t, s.d]), [['A', true], ['B', true], ['C', false]]);
  assert.equal(g.step, 'C');
});
check('G5 a blank step is ignored and the list stops at 30', () => {
  assert.equal((S.addStep(goal(), '   ').steps || []).length, 0);
  let g = goal();
  for (let i = 0; i < 40; i++) g = S.addStep(g, 'step ' + i);
  assert.equal(g.steps.length, 30);
});
check('G6 a paused goal is not asked about and is not put on the home card', () => {
  const now = new Date(2027, 0, 5, 12);
  const a = goal({ step: 'A', stepDate: '2027-01-05', paused: true });
  assert.equal(S.dueCheckIn([a], now, {}), null);
  const b = goal({ title: 'Other goal', step: 'B' });
  assert.match(S.homeView([a, b]).note, /Other goal/);
  assert.equal(S.homeView([a]).title, 'Your goals are paused');
});
console.log('PASS all checks (' + checks + ')');
