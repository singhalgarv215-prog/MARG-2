import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
function extract(name) {
  const start = source.search(new RegExp('\\nfunction ' + name + '\\('));
  assert.ok(start >= 0, 'missing ' + name);
  let i = source.indexOf('{', start), depth = 0;
  for (; i < source.length; i += 1) {
    const c = source[i];
    if (c === '{') depth += 1;
    if (c === '}') { depth -= 1; if (depth === 0) break; }
  }
  return source.slice(start + 1, i + 1);
}
const ctx = vm.createContext({});
['separateMentorControlTags', 'splitCompleteMentorSentences', 'mentorSentenceWordCount', 'mentorReplyHasLayout', 'enforceMentorShapeLength']
  .forEach((name) => vm.runInContext(extract(name), ctx));
const enforce = (text, shape = 'normal') => ctx.enforceMentorShapeLength(text, { responseShape: shape, questionBudget: 1 });

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }

const roadmap = [
  'Yes, I can certainly help you build a business.',
  '',
  'To give you the most relevant guidance, I will make a reasonable assumption and need a structured roadmap to move from an idea to execution.',
  '',
  'Here is a 5-step framework to get started:',
  '',
  '---',
  '',
  '### Step 1: Define Your Idea (Before Investing Money)',
  '',
  '* Speak directly to potential customers to confirm they expect to pay for this.',
  '* Write one sentence that says who the product is for and what it fixes.',
  '',
  '### Step 2: Test Cheaply',
  '',
  '* Sell a simple version before you build anything large.',
  '* Track how many people say yes and why the others say no.',
  '',
  '### Step 3: Set Up The Basics',
  '',
  '* Pick a name, a bank account and a simple way to take payments.',
  '',
  '### Step 4: Find Your First Ten Customers',
  '',
  '* Ask friends of friends and post where your customers already talk.',
  '',
  '### Step 5: Review And Improve Every Week',
  '',
  '* Keep a short list of what worked and what did not, then change one thing.'
].join('\n');

check('RC1 the recorded business-roadmap reply (headings, bullets, 5 steps) is returned whole, line breaks intact', () => {
  assert.ok(roadmap.split(/\s+/).length > 150, 'fixture is long enough to trip the old 90-word ceiling');
  assert.equal(enforce(roadmap), roadmap);
});

check('RC2 a multi-paragraph answer over 90 words is never cut', () => {
  const text = ['First paragraph with a full idea and its reason. It keeps going for a while so it is long enough.', 'Second paragraph adds the example and the exact steps to try today. ' + 'More words follow. '.repeat(12), 'Third paragraph ends the answer with the one thing to do next.'].join('\n\n');
  assert.equal(enforce(text), text);
});

check('RC3 a short-shape reply that has a list is not cut to three sentences', () => {
  const text = 'Do these in order.\n\n1. Read the passage once. Mark the claim.\n2. Read the question. Find the line.\n3. Pick the option that matches the line.\n4. Move on if it takes over two minutes.';
  assert.equal(enforce(text, 'short'), text);
});

check('RC4 text with no layout at all keeps the old rule: an oversized single run-on paragraph is reduced at a sentence boundary', () => {
  const sentence = (n, w) => Array(n).fill(w).join(' ') + '.';
  const flat = [sentence(30, 'alpha'), sentence(30, 'beta'), sentence(30, 'gamma'), sentence(30, 'delta')].join(' ');
  const out = enforce(flat);
  assert.ok(out.includes('gamma') && !out.includes('delta') && /[.!?]$/.test(out));
});

check('RC5 the layout test sees headings, bullets, numbered steps, tables, code, quotes and paragraph breaks, and ignores a plain sentence', () => {
  for (const t of ['a\n\nb', '### Title', 'x\n* item', 'x\n1. item', '| a | b |', '```\ncode\n```', 'x\n> quote']) assert.equal(ctx.mentorReplyHasLayout(t), true, t);
  assert.equal(ctx.mentorReplyHasLayout('One plain sentence. Another one.'), false);
});

console.log('RESULT ' + checks + ' reply-not-cut checks passed (extracted functions in a VM; no live model)');
