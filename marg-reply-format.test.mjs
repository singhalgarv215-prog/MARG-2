import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const F = require('./marg-reply-format.js');

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }
const read = (file) => fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8');

check('RF1 a rule and a heading run into one line are split onto their own lines', () => {
  const out = F.normalize('Here is a 5-step framework to get started: --- ### Step 1: Define Your Idea (Before Investing Money)');
  assert.deepEqual(out.split('\n').map((l) => l.trim()).filter(Boolean), ['Here is a 5-step framework to get started:', '---', '### Step 1: Define Your Idea (Before Investing Money)']);
});

check('RF2 headings that follow a sentence on the same line start a new line', () => {
  const out = F.normalize('Plan below. ## Week 1 Read two passages. ## Week 2 Review errors.');
  assert.match(out, /\n## Week 1 Read two passages\./);
  assert.match(out, /\n## Week 2 Review errors\./);
});

check('RF3 run-together bullets are split only when there are at least two of them', () => {
  const out = F.normalize('Start here: * **Talk to customers:** ask five people. * **Test cheaply:** sell before you build.');
  assert.equal(out.split('\n').filter((l) => /^\* /.test(l.trim())).length, 2);
  assert.equal(F.normalize('Compute 5 * 3 first.'), 'Compute 5 * 3 first.', 'one multiplication sign is not a bullet');
  assert.equal(F.normalize('Use a * b = c here.'), 'Use a * b = c here.');
});

check('RF4 table rows, code fences and ordinary text are never rewritten', () => {
  const table = '| Month | Plan |\n| --- | --- |\n| 1 | Read |';
  assert.equal(F.normalize(table), table);
  const fence = '```\nx = 1 --- not a rule ### not a heading\n```';
  assert.equal(F.normalize(fence), fence);
  const plain = 'C# is a language. Issue #3 is open. Prices: Rs. 50 - 60.';
  assert.equal(F.normalize(plain), plain);
});

check('RF5 text that is already well formed comes back unchanged and normalizing twice changes nothing', () => {
  const good = 'Intro line.\n\n### Step 1\n\n* one\n* two\n\n---\n\nDone.';
  assert.equal(F.normalize(good), good);
  const messy = 'A: --- ### B * x * y';
  assert.equal(F.normalize(F.normalize(messy)), F.normalize(messy));
});

check('RF6 empty and non-string input is safe', () => {
  assert.equal(F.normalize(''), '');
  assert.equal(F.normalize(null), '');
  assert.equal(F.normalize(undefined), '');
});

check('RF7 the renderer applies the normalizer, understands fenced code, quotes and level-4 headings, and the script is loaded and allowlisted', () => {
  const app = read('marg-app.js');
  assert.match(app, /MargReplyFormat\.normalize\(/, 'renderMentorStructuredText must call the normalizer');
  assert.match(app, /mentor-code/, 'fenced code gets its own block');
  assert.match(app, /mentor-quote/, 'quotes get their own block');
  assert.match(app, /\^#\{1,4\}\\s\+/, 'headings up to level 4');
  assert.match(read('index.html'), /<script defer src="\/marg-reply-format\.js\?v=[^"]+"><\/script>/);
  const artifact = JSON.parse(read('frontend-artifact.json'));
  assert.ok(JSON.stringify(artifact).includes('marg-reply-format.js'));
});

console.log('RESULT ' + checks + ' reply-format checks passed (pure text logic and source wiring; no live model)');
