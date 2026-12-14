import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const W = require('./marg-work-progress.js');

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }
const read = (file) => fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8');

check('WK1 steps start pending; begin() marks earlier steps done and the named step active', () => {
  let t = 1000;
  const tracker = W.createTracker({ steps: W.buildSteps({}), now: () => t });
  assert.deepEqual(tracker.snapshot().steps.map((s) => s.state), ['pending', 'pending', 'pending', 'pending']);
  tracker.begin('understand');
  t = 1500; tracker.begin('write');
  const snap = tracker.snapshot();
  assert.deepEqual(snap.steps.map((s) => s.state), ['done', 'done', 'active', 'pending']);
  assert.equal(snap.active.id, 'write');
});

check('WK2 a step can never move backwards or be restarted by a late call', () => {
  const tracker = W.createTracker({ steps: W.buildSteps({}), now: () => 0 });
  tracker.begin('write');
  tracker.begin('understand');
  tracker.begin('does-not-exist');
  assert.equal(tracker.snapshot().active.id, 'write');
  assert.equal(tracker.snapshot().steps[0].state, 'done');
});

check('WK3 finish() marks everything done and leaves no active step', () => {
  const tracker = W.createTracker({ steps: W.buildSteps({}), now: () => 0 });
  tracker.begin('context');
  tracker.finish();
  const snap = tracker.snapshot();
  assert.ok(snap.steps.every((s) => s.state === 'done'));
  assert.equal(snap.active, null);
});

check('WK4 elapsed time is real: whole-run and current-step seconds come from the clock, not a script', () => {
  let t = 10000;
  const tracker = W.createTracker({ steps: W.buildSteps({}), now: () => t });
  tracker.begin('understand');
  t = 12000; tracker.begin('write');
  t = 19500;
  const snap = tracker.snapshot();
  assert.equal(snap.elapsedMs, 9500);
  assert.equal(snap.stepElapsedMs, 7500);
});

check('WK5 formatElapsed gives 6s, 1m 5s and never negative or NaN', () => {
  assert.equal(W.formatElapsed(0), '0s');
  assert.equal(W.formatElapsed(6400), '6s');
  assert.equal(W.formatElapsed(65000), '1m 5s');
  assert.equal(W.formatElapsed(-5), '0s');
  assert.equal(W.formatElapsed(NaN), '0s');
});

check('WK6 step labels say what is really happening and name no exam, section or goal', () => {
  const plain = W.buildSteps({});
  assert.deepEqual(plain.map((s) => s.id), ['understand', 'context', 'write', 'check']);
  const image = W.buildSteps({ hasImage: true });
  assert.match(image[0].label, /photo|image/i);
  const web = W.buildSteps({ webGrounded: true });
  assert.match(web[2].label, /source/i);
  const all = plain.concat(image, web).map((s) => s.label).join(' ');
  assert.doesNotMatch(all, /\bCAT\b|VARC|DILR|\bQA\b|mock|goal/i);
  assert.match(plain[3].label, /check/i);
});

check('WK7 the single-step form is available for flows that cannot report real stages', () => {
  const steps = W.buildSteps({ single: true });
  assert.equal(steps.length, 1);
  assert.equal(steps[0].id, 'write');
});

check('WK8 reveal: short replies are not animated; long ones take a bounded time', () => {
  assert.equal(W.revealDurationMs(10), 0);
  assert.equal(W.revealDurationMs(59), 0);
  const medium = W.revealDurationMs(600);
  assert.ok(medium >= 250 && medium <= 2200, String(medium));
  assert.equal(W.revealDurationMs(500000), 2200, 'a very long reply must never take longer than the cap');
  assert.ok(W.revealDurationMs(2000) >= W.revealDurationMs(600));
});

check('WK9 reveal progress is monotonic, starts at 0 and lands exactly on the full length', () => {
  const total = 900, duration = W.revealDurationMs(total);
  assert.equal(W.charsVisibleAt(0, total, duration), 0);
  let last = -1;
  for (let ms = 0; ms <= duration + 500; ms += 37) {
    const n = W.charsVisibleAt(ms, total, duration);
    assert.ok(n >= last && n <= total);
    last = n;
  }
  assert.equal(W.charsVisibleAt(duration, total, duration), total);
  assert.equal(W.charsVisibleAt(duration + 10000, total, duration), total);
  assert.equal(W.charsVisibleAt(5, 0, 0), 0);
});

check('WK10 the module is general: no exam vocabulary', () => {
  assert.doesNotMatch(read('marg-work-progress.js'), /\bCAT\b|\bVARC\b|\bDILR\b|\bQA\b/);
});

check('WK11 wiring: the page loads the module, and the old timer-rotated canned stage text is gone', () => {
  const html = read('index.html'), app = read('marg-app.js');
  assert.match(html, /<script[^>]+src="\/marg-work-progress\.js/);
  assert.ok(JSON.parse(read('frontend-artifact.json')).files.includes('marg-work-progress.js'));
  assert.doesNotMatch(app, /Understanding what you mean|Connecting it to your context|Preparing the most useful response|Reading the exact CAT problem/);
  assert.doesNotMatch(app, /stageIndex\s*=\s*Math\.min\(stageIndex \+ 1/);
});

check('WK12 wiring: the main reply path reports real stages in order and reveals only after the answer is checked', () => {
  const app = read('marg-app.js');
  const start = app.indexOf("showTyping(userMessage, mentorAnalysis.diagnosis, useWebGrounding);");
  assert.ok(start > 0, 'main conversational path not found');
  const end = app.indexOf('async function sendPatternGuess', start);
  const body = app.slice(start, end);
  const at = (needle) => { const i = body.indexOf(needle); assert.ok(i >= 0, needle + ' missing'); return i; };
  const context = at("margWorkStage('context')");
  const refresh = at('await refreshMargPersistentContextForTurn(');
  const write = at("margWorkStage('write')");
  const fetchAt = at('await fetchMargModelJson(');
  const check = at("margWorkStage('check')");
  const verify = at('verifyMargFinalResponse(response');
  const hide = at('hideTyping();');
  const reveal = at('margRevealMessage(');
  assert.ok(context < refresh && refresh < write && write < fetchAt && fetchAt < check && check <= verify && verify < hide && hide < reveal, 'stages out of order');
  const helperStart = app.indexOf('async function fetchMargModelJson(');
  const helperEnd = app.indexOf('\nfunction showTyping(', helperStart);
  const helper = app.slice(helperStart, helperEnd);
  assert.match(helper, /options\.webGrounded && window\.MargLiveFeed/, 'only grounded turns opt into live streaming');
  assert.match(helper, /MargLiveFeed\.request\(/, 'grounded turns use the SSE reader');
  assert.match(helper, /await fetchWithTimeout\(WORKER_URL/, 'the unchanged authenticated JSON path remains the fallback');
});

check('WK13 the reveal respects reduced motion, completes on touch, and never runs for restored history', () => {
  const app = read('marg-app.js');
  const i = app.indexOf('function margRevealMessage(');
  assert.ok(i > 0);
  const fn = app.slice(i, app.indexOf('\nfunction ', i + 20));
  assert.match(fn, /prefers-reduced-motion/);
  assert.match(fn, /pointerdown|click/);
  assert.match(fn, /isRestoringConversation/);
  assert.match(fn, /createTreeWalker/);
});

console.log('RESULT ' + checks + ' work-progress checks passed (pure logic and source wiring; no real browser)');
