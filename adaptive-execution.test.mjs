import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Follow = require('./marg-follow-through.js');
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log('PASS ' + name); }

// IST = UTC+5:30. 16:00Z is 21:30 IST (evening); 04:00Z is 09:30 IST (morning).
function task(id, owner, state, extra = {}) {
  return {
    id, user_id: owner, status: state === 'done' ? 'completed' : 'ready',
    action_payload: { followThrough: Object.assign({ version: 1, action: 'Practise one set', checkInAt: '2026-12-01T16:00:00.000Z', stalledReason: state === 'done' ? '' : (extra.reason || ''), lifecycleStatus: state === 'done' ? 'completed' : 'blocked' }, extra.action || {}) }
  };
}

check('with no history the personal line is absent and nothing is invented', () => {
  const step = Follow.personalStalledStep({ tasks: [], ownerId: 'u1', reason: 'busy', promptCount: 1 });
  assert.equal(step.kind, 'reschedule');
  assert.equal(step.personal, null);
  assert.equal(step.suggestedSlot, null);
});

check('busy: suggests the slot where this person actually completed steps, labelled as a hint with counts', () => {
  const tasks = [
    task('a', 'u1', 'done', { action: { checkInAt: '2026-12-01T04:00:00.000Z' } }),
    task('b', 'u1', 'done', { action: { checkInAt: '2026-12-02T04:00:00.000Z' } }),
    task('c', 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-03T16:00:00.000Z' } }),
    task('d', 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-04T16:00:00.000Z' } }),
    task('e', 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-05T16:00:00.000Z' } })
  ];
  const step = Follow.personalStalledStep({ tasks, ownerId: 'u1', reason: 'busy', promptCount: 1, currentTaskId: 'e' });
  assert.equal(step.suggestedSlot, 'morning');
  assert.ok(step.personal, 'a personal hint is expected here');
  assert.match(step.personal.text, /morning/i);
  assert.match(step.personal.text, /2 of 2/);
  assert.match(step.personal.text, /hint|not proof/i);
  assert.equal(step.personal.evidenceLevel, 'hint');
  assert.doesNotMatch(step.personal.text, /you always|you never|proven/i);
});

check('too_big: repeated too-big stalls change the advice instead of repeating it', () => {
  const tasks = [
    task('a', 'u1', 'stalled', { reason: 'too_big' }), task('b', 'u1', 'stalled', { reason: 'too_big' }), task('c', 'u1', 'stalled', { reason: 'too_big' })
  ];
  const step = Follow.personalStalledStep({ tasks, ownerId: 'u1', reason: 'too_big', promptCount: 1, currentTaskId: 'c' });
  assert.equal(step.kind, 'smaller_action');
  assert.ok(step.personal, 'a personal hint is expected after repeated too-big stalls');
  assert.match(step.personal.text, /2 earlier|two earlier/i);
  assert.match(step.personal.text, /starter|five minutes|5 minutes|split/i);
});

check('too few samples give no personal claim', () => {
  const tasks = [task('a', 'u1', 'done', { action: { checkInAt: '2026-12-01T04:00:00.000Z' } }), task('c', 'u1', 'stalled', { reason: 'busy' })];
  const step = Follow.personalStalledStep({ tasks, ownerId: 'u1', reason: 'busy', promptCount: 1, currentTaskId: 'c' });
  assert.equal(step.personal, null);
  assert.equal(step.suggestedSlot, null);
});

check("another person's tasks never influence the advice", () => {
  const tasks = [
    task('a', 'u2', 'done', { action: { checkInAt: '2026-12-01T04:00:00.000Z' } }), task('b', 'u2', 'done', { action: { checkInAt: '2026-12-02T04:00:00.000Z' } }),
    task('c', 'u2', 'stalled', { reason: 'busy' }), task('d', 'u2', 'stalled', { reason: 'busy' }), task('e', 'u2', 'stalled', { reason: 'busy' })
  ];
  const step = Follow.personalStalledStep({ tasks, ownerId: 'u1', reason: 'busy', promptCount: 1 });
  assert.equal(step.personal, null);
});

check('a slot that always stalled is named as one to avoid, again only as a hint', () => {
  const tasks = [
    task('a', 'u1', 'done', { action: { checkInAt: '2026-12-01T04:00:00.000Z' } }), task('b', 'u1', 'done', { action: { checkInAt: '2026-12-02T04:00:00.000Z' } }),
    task('c', 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-03T16:00:00.000Z' } }), task('d', 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-04T16:00:00.000Z' } })
  ];
  const step = Follow.personalStalledStep({ tasks, ownerId: 'u1', reason: 'busy', promptCount: 1 });
  assert.ok(step.personal, 'a personal hint is expected here');
  assert.match(step.personal.text, /evening/i);
  assert.match(step.personal.text, /0 of 2|stalled 2 of 2/i);
});

check('repeated stalls still end in a pause and the pause carries no personal pressure', () => {
  const step = Follow.personalStalledStep({ tasks: [task('a', 'u1', 'stalled', { reason: 'busy' })], ownerId: 'u1', reason: 'busy', promptCount: 3 });
  assert.equal(step.kind, 'pause');
  assert.equal(step.personal, null);
});

check('unknown reason keeps the generic ask and adds no personal line', () => {
  const step = Follow.personalStalledStep({ tasks: [], ownerId: 'u1', reason: 'unknown', promptCount: 1 });
  assert.equal(step.kind, 'ask_once');
  assert.equal(step.personal, null);
});

check('the time zone comes from the caller: offset 0 is UTC, not IST, and the sentence uses the right article', () => {
  // 04:00Z is morning in IST (09:30) but night in UTC-6 (22:00 the day before).
  const morning = (id, day) => task(id, 'u1', 'done', { action: { checkInAt: '2026-12-0' + day + 'T04:00:00.000Z' } });
  const tasks = [morning('a', 1), morning('b', 2), task('c', 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-03T16:00:00.000Z' } }), task('d', 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-04T16:00:00.000Z' } })];
  const ist = Follow.personalStalledStep({ tasks, ownerId: 'u1', reason: 'busy', promptCount: 1, offsetMinutes: 330 });
  assert.match(ist.personal.text, /morning check-in, 2 of 2/);
  const utc = Follow.personalStalledStep({ tasks, ownerId: 'u1', reason: 'busy', promptCount: 1, offsetMinutes: 0 });
  assert.match(utc.personal.text, /night check-in, 2 of 2/);
  const west = Follow.personalStalledStep({ tasks, ownerId: 'u1', reason: 'busy', promptCount: 1, offsetMinutes: -360 });
  assert.match(west.personal.text, /night check-in, 2 of 2/);
  const afternoon = [1, 2].map((d) => task('p' + d, 'u1', 'done', { action: { checkInAt: '2026-12-0' + d + 'T09:00:00.000Z' } })).concat([task('x', 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-03T16:00:00.000Z' } }), task('y', 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-04T16:00:00.000Z' } })]);
  const sentence = Follow.personalStalledStep({ tasks: afternoon, ownerId: 'u1', reason: 'busy', promptCount: 1, offsetMinutes: 330 }).personal.text;
  assert.doesNotMatch(sentence, /\ba (afternoon|evening)/);
  assert.match(sentence, /an afternoon check-in|an evening check-in/);
});

check('cancelled steps are not counted as stalled', () => {
  const cancelled = (id, day) => Object.assign(task(id, 'u1', 'stalled', { reason: 'busy', action: { checkInAt: '2026-12-0' + day + 'T16:00:00.000Z', status: 'cancelled' } }), { status: 'cancelled' });
  const tasks = [task('a', 'u1', 'done', { action: { checkInAt: '2026-12-01T04:00:00.000Z' } }), task('b', 'u1', 'done', { action: { checkInAt: '2026-12-02T04:00:00.000Z' } }), cancelled('c', 3), cancelled('d', 4), cancelled('e', 5)];
  const step = Follow.personalStalledStep({ tasks, ownerId: 'u1', reason: 'busy', promptCount: 1, offsetMinutes: 330 });
  assert.ok(step.personal);
  assert.doesNotMatch(step.personal.text, /0 of|evening/);
});

console.log(`RESULT ${passed} adaptive execution checks passed`);
