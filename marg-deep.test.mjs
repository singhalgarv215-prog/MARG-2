// Bigger questions get a longer think; worried messages get a helpline; no false "I forget".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
const fn = (name) => {
  const at = app.search(new RegExp('^(async )?function ' + name + '\\(', 'm'));
  assert.notEqual(at, -1, name + ' exists');
  return app.slice(at, app.indexOf('\n}\n', at) + 3);
};
let checks = 0;
async function check(name, run) { await run(); checks++; console.log('PASS ' + name); }
const load = (names, extra = {}) => {
  const ctx = { ...extra };
  vm.runInNewContext(names.map(fn).join('\n'), ctx);
  return ctx;
};
const routing = () => load(['margWeighNote', 'margWaysNote', 'isDistressMessage', 'margCanDeepThink', 'margNeedsDeepThought']);

await check('D1 worried messages are recognised', () => {
  const { isDistressMessage: d } = load(['isDistressMessage']);
  for (const m of ["Lately nothing feels worth it and I can't sleep.", 'nothing matters anymore', "I don't want to wake up tomorrow", 'I feel so empty these days and cannot sleep', 'life is pointless', 'I am so hopeless lately']) assert.ok(d(m), m);
  for (const m of ['I am hopeless at maths', 'is it worth it to buy a second phone', 'nothing in this chart matters for the question', 'summarise this essay: life is pointless']) assert.ok(!d(m), m);
});
await check('D2 only questions that need thought get the long think', () => {
  const { margNeedsDeepThought: need } = routing();
  for (const m of ['I have a youtube channel and my videos get only 40 views each. Tell me why.', 'I am stuck, my tiffin service has no new customers', 'Should I take the job offer or continue preparing for my exam?', 'yr mujhe padhai me bilkul mann nahi lagta, kya karu', 'how can i get more customers for my salon']) assert.ok(need(m, ''), m);
  for (const m of ['Hi', 'What is 18% of 2450? Just explain it simply.', 'Tell me a joke', 'What does your name Marg mean?', 'Write an email to my boss asking for leave', "Lately nothing feels worth it and I can't sleep."]) assert.ok(!need(m, ''), m);
  assert.ok(!need('I am stuck and my chest pain is not getting better', ''), 'health emergencies are never delayed');
  assert.ok(!need('I am stuck, my tiffin service has no new customers', 'self_harm'));
});
const thinker = (reply) => {
  const calls = [];
  const ctx = load(['margSideCall', 'margDeepThought'], {
    geminiRetryBlockedUntil: 0,
    buildGeminiRequest: (system, messages, max) => ({ system, messages, max, generationConfig: {} }),
    fetchMargModelJson: async (request) => { calls.push(request); return reply(request, calls.length, ctx); },
    getGeminiText: (data) => data.text,
  });
  return { ctx, calls };
};
await check('D3 the long think gathers many options from four angles, then keeps the best three', async () => {
  const { ctx, calls } = thinker((request) => ({ text: /best 3/.test(request.system) ? '1. Thumbnails. 2. Topic.' : '1. one idea\n2. two idea\n3. three idea' }));
  const note = await ctx.margDeepThought('why only 40 views', 'earlier: I post cooking videos', 20000);
  assert.equal(calls.length, 5);
  const angles = calls.slice(0, 4);
  assert.equal(new Set(angles.map((c) => c.system)).size, 4, 'each angle is different');
  for (const c of angles) { assert.match(c.system, /50/); assert.match(c.messages[0].content, /40 views/); assert.match(c.messages[0].content, /cooking/); }
  assert.match(calls[4].messages[0].content, /three idea/);
  assert.match(note, /Thumbnails/);
  assert.match(note, /about 12 /, 'says how many it really listed');
  assert.match(note, /never claim/i);
});
await check('D4 a failed angle is skipped, and a total failure still lets the reply go ahead', async () => {
  const some = thinker((request, n) => { if (n === 1) throw new Error('busy'); return { text: /best 3/.test(request.system) ? 'Topic.' : '1. idea' }; });
  assert.match(await some.ctx.margDeepThought('q', '', 1000), /Topic/);
  const none = thinker((request, n, ctx) => { ctx.geminiRetryBlockedUntil = 999; throw new Error('busy'); });
  assert.equal(await none.ctx.margDeepThought('q', '', 1000), '');
  assert.equal(none.calls.length, 4, 'no pick call with nothing to pick from');
  assert.equal(none.ctx.geminiRetryBlockedUntil, 0, 'an optional call never blocks the real answer');
});
const judge = (answer) => {
  const calls = [];
  const ctx = load(['margWeighNote', 'margWaysNote', 'isDistressMessage', 'margCanDeepThink', 'margNeedsDeepThought', 'margSideCall', 'margJudgeDeep'], {
    geminiRetryBlockedUntil: 0,
    buildGeminiRequest: (system, messages) => ({ system, messages, generationConfig: {} }),
    fetchMargModelJson: async (request) => { calls.push(request); if (answer instanceof Error) throw answer; return { text: answer }; },
    getGeminiText: (data) => data.text,
  });
  return { ctx, calls };
};
await check('D6 the AI decides which questions need the long think', async () => {
  const hard = 'My shop sells half of what it did since the mall opened';
  assert.equal(routing().margNeedsDeepThought(hard, ''), false, 'the fixed rules would miss this one');
  assert.equal(await judge('DEEP').ctx.margJudgeDeep(hard, '', '', false, 1000), true);
  assert.equal(await judge('SIMPLE').ctx.margJudgeDeep('Should I take the job offer or continue preparing?', '', '', false, 1000), false);
});
await check('D7 if the judge fails, the fixed rules decide', async () => {
  assert.equal(await judge(new Error('busy')).ctx.margJudgeDeep('Should I take the job offer or continue preparing?', '', '', false, 1000), true);
  assert.equal(await judge('hmm').ctx.margJudgeDeep('Write an email to my boss asking for leave', '', '', false, 1000), false);
});
await check('D8 worried, health, tiny and guest messages are never judged or delayed', async () => {
  const { ctx, calls } = judge('DEEP');
  for (const m of ['Hi', 'thanks a lot!', "Lately nothing feels worth it and I can't sleep.", 'I am stuck and my chest pain is not getting better', 'translate this line into Hindi please']) assert.equal(await ctx.margJudgeDeep(m, '', '', false, 1000), false, m);
  assert.equal(await ctx.margJudgeDeep('why do my videos get no views', '', 'self_harm', false, 1000), false);
  assert.equal(await ctx.margJudgeDeep('why do my videos get no views', '', '', true, 1000), false, 'a guest has only a few requests a day');
  assert.equal(calls.length, 0);
});
await check('D5 a signed-in person is never told every chat starts fresh', () => {
  const { fixForgetfulClaim: fix } = load(['fixForgetfulClaim']);
  const bad = 'I do not have your score.\nBecause each conversation starts fresh and I cannot pull past test results from your history, you would need to share your score here.';
  const out = fix(bad, false);
  assert.doesNotMatch(out, /starts fresh|cannot pull/i);
  assert.match(out, /I do not have your score\./);
  assert.match(out, /earlier chats/);
  assert.equal(fix(bad, true), bad, 'for a guest it is true, so it stays');
  assert.equal(fix('Start fresh each morning.', false), 'Start fresh each morning.');
});

await check('D9 a web lookup is not sent to the judge, but a real decision still gets the long think', async () => {
  const { ctx, calls } = judge('DEEP');
  assert.equal(await ctx.margJudgeDeep('How long is the exam this year?', '', '', false, 1000, true), false);
  assert.equal(await ctx.margJudgeDeep('Should I take the job offer or continue preparing?', '', '', false, 1000, true), true);
  assert.equal(calls.length, 0);
});

await check('D10 a business "pain point" is not mistaken for a health problem', async () => {
  const { ctx } = judge('DEEP');
  for (const m of ['The main pain point in my business is slow delivery', 'I cannot work out the pain-points of my customers']) assert.equal(await ctx.margJudgeDeep(m, '', '', false, 1000), true, m);
  for (const m of ['I have had pain in my knee since last week', 'my back pain makes me skip study every day', 'the pain is getting worse every night']) assert.equal(await ctx.margJudgeDeep(m, '', '', false, 1000), false, m);
});

console.log('MARG_STANDALONE_RESULT ' + JSON.stringify({ status: 'passed', assertionCount: checks, failedAssertions: 0, skippedAssertions: 0 }));
