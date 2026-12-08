import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Decision = require('./marg-decision-engine.js');
const Verifier = require('./marg-response-verifier.js');
const Controls = require('./marg-user-controls.js');
const Follow = require('./marg-follow-through.js');
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log('PASS ' + name); }

const mustTrigger = [
  'I have ₹25,000. What can I do with it?',
  "I'm 28 and want to switch careers, what are my options?",
  'I have three evenings a week. Which side project should I choose?',
  'With a budget of 5000 rupees, what are my launch options?',
  'I know Python and design. What could I build?',
  'I have six months before I move. What paths should I consider?',
  'Which course should I choose if I can study five hours weekly?',
  'I have a small team and two weeks. What can we realistically ship?',
  'Given my savings and low risk tolerance, what could I do next?',
  'I can spend one hour daily. Which skill should I learn?',
  'What are my options if I need a remote career within a year?',
  'I have sales experience but no coding skills. What can I do?'
];
const mustNotTrigger = [
  'What is the capital of Japan?',
  'Rewrite this sentence to sound formal.',
  'What is 15% of 240?',
  'Define opportunity cost.',
  'Translate this into Hindi.',
  'Summarise this paragraph.',
  'Fix the grammar in this email.',
  'How many minutes are in three hours?',
  'Who wrote The Trial?',
  'Convert 5 kilometres to metres.',
  'Draft a thank-you note.',
  'Is water wet?'
];

check('WP1 trigger includes all 12 open-ended constrained decisions', () => {
  mustTrigger.forEach((text) => assert.equal(Decision.shouldUseDecisionEngine(text), true, text));
});
check('WP1 trigger excludes all 12 factual, rewrite and calculation requests', () => {
  mustNotTrigger.forEach((text) => assert.equal(Decision.shouldUseDecisionEngine(text), false, text));
});

const structure = Decision.buildDecisionStructure({
  objective:'Use ₹25,000 without risking all of it',
  constraints:['Budget ₹25,000', 'Prefer low downside'],
  covered:['service business', 'skill building', 'small product test'],
  notCovered:['regulated investments', 'location-specific franchises'],
  options:[
    {id:'trading', label:'Commission trading', verdict:'High dependency risk', benefit:'Can start quickly', dependency:'Reliable counterparties', validations:['Real margins'], risk:'Counterparty dependence', reversibility:'medium'},
    {id:'brand', label:'Test a small own brand', verdict:'Best low-commitment fit', benefit:'Builds an owned asset', dependency:'Small demand test', validations:['Demand', 'unit economics'], risk:'Inventory', reversibility:'high'},
    {id:'course', label:'Build a marketable skill', verdict:'Lowest financial downside', benefit:'Improves earning capacity', dependency:'Consistent study time', validations:['Course quality'], risk:'Slow payoff', reversibility:'high'}
  ],
  lowRiskPreference:true,
  excitedOptionId:'trading'
});

check('WP1 structure contains the complete decision contract', () => {
  assert.equal(structure.objective, 'Use ₹25,000 without risking all of it');
  assert.deepEqual(structure.categoriesCovered, ['service business', 'skill building', 'small product test']);
  assert.deepEqual(structure.categoriesNotCovered, ['regulated investments', 'location-specific franchises']);
  assert.match(structure.coverageLine, /Covered:/);
  assert.match(structure.coverageLine, /Not covered:/);
  assert.ok(structure.options.every((option) => option.verdict && option.benefit && option.dependency && option.whatStillNeedsValidation.length));
  assert.ok(structure.recommendation.optionId);
  assert.ok(structure.recommendation.remainingRisks.length);
});
check('WP1 low-risk ranking preserves the wide set and does not reward excitement', () => {
  assert.equal(structure.options.length, 3);
  assert.notEqual(structure.options[0].id, 'trading');
  assert.ok(structure.options.slice(1).every((option) => option.whyRankedLower));
  assert.match(structure.options.find((option) => option.id === 'trading').risk, /Counterparty/i);
});
check('WP1 illustrative comparison is explicitly labelled', () => {
  assert.equal(structure.illustrativeLabel, 'Illustrative comparison only: not verified market research and not a guaranteed outcome');
});
check('WP1 verifier blocks exhaustive and guaranteed decision claims', () => {
  for (const draft of ['I covered every possible option.', 'This is the complete list.', 'This is guaranteed to work.', 'I have checked all the possible options for you.', 'We considered every single option.', 'No other options exist.', 'This covers the exhaustive list.']) {
    const result = Verifier.verify({draft, decisionMode:true});
    assert.equal(result.ok, false, draft);
  }
});
check('WP1 verifier leaves honest coverage statements and ordinary option talk alone', () => {
  for (const draft of ['Covered: service and product ideas. Not covered: franchising and property.', 'You have two options: wait or start now.', 'I did not check every option, so treat this as a starting set.', 'Other options may exist that I did not cover.']) {
    const result = Verifier.verify({draft, decisionMode:true});
    assert.equal(result.ok, true, draft + ' ' + JSON.stringify(result.issues));
  }
});
check('WP1 verifier blocks unsupported numeric market claims in decision mode', () => {
  const blocked = Verifier.verify({draft:'The market for this is growing 40% a year.', decisionMode:true, sources:[]});
  assert.equal(blocked.ok, false);
  assert.ok(blocked.issues.includes('unverified_numeric_market_claim'));
  const sourced = Verifier.verify({draft:'The supplied report says the market grew 40% in 2025.', decisionMode:true, sources:[{title:'User report'}]});
  assert.equal(sourced.ok, true);
});
check('WP1 clarifying questions appear only for material missing facts', () => {
  const missing = Decision.buildDecisionStructure({objective:'Choose a business', materialUnknowns:['Maximum affordable loss'], options:[]});
  assert.deepEqual(missing.clarifyingQuestions, ['Maximum affordable loss']);
  const ready = Decision.buildDecisionStructure({objective:'Choose a business', materialUnknowns:[], options:[]});
  assert.deepEqual(ready.clarifyingQuestions, []);
});

const initial = Decision.createDecisionState({ownerId:'user-a', scope:{kind:'goal', goalId:'11111111-1111-4111-8111-111111111111'}, threadId:'thread-a', objective:'Choose a route', constraints:['Budget ₹25,000', 'No commission trading'], recommended:'brand', rejected:['trading']});
const proposed = Decision.proposeDirection(initial, {direction:'own brand', reason:'I want my own brand'});
check('WP2 rejecting a recommendation retains constraints and waits for confirmation', () => {
  assert.equal(proposed.chosenDirection, null);
  assert.equal(proposed.pendingDirection, 'own brand');
  assert.deepEqual(proposed.constraints, initial.constraints);
  assert.ok(proposed.risksStatedOnce);
});
const confirmed = Decision.confirmDirection(proposed, {ownerId:'user-a', scope:{kind:'goal', goalId:'11111111-1111-4111-8111-111111111111'}, threadId:'thread-a', expectedRevision:proposed.revision});
check('WP2 confirmation updates direction only for the same owner, scope, thread and revision', () => {
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.state.chosenDirection, 'own brand');
  assert.equal(confirmed.state.confirmed, true);
  assert.deepEqual(confirmed.state.constraints, initial.constraints);
});
check('WP2 stale-tab and cross-account confirmations fail closed', () => {
  assert.equal(Decision.confirmDirection(proposed, {ownerId:'user-b', scope:proposed.scope, threadId:'thread-a', expectedRevision:proposed.revision}).ok, false);
  assert.equal(Decision.confirmDirection(proposed, {ownerId:'user-a', scope:{kind:'general'}, threadId:'thread-a', expectedRevision:proposed.revision}).ok, false);
  assert.equal(Decision.confirmDirection(proposed, {ownerId:'user-a', scope:proposed.scope, threadId:'thread-a', expectedRevision:0}).ok, false);
});
check('WP2 double confirmation is idempotent rather than creating a second decision', () => {
  const again = Decision.confirmDirection(confirmed.state, {ownerId:'user-a', scope:confirmed.state.scope, threadId:'thread-a', expectedRevision:confirmed.state.revision});
  assert.equal(again.ok, true);
  assert.equal(again.idempotent, true);
  assert.equal(again.state.revision, confirmed.state.revision);
});
check('WP2 confirmed decision uses the existing personal-memory record contract', () => {
  const draft = Decision.decisionMemoryDraft(confirmed.state, {id:'decision-1', sourceRef:'thread-a', now:'2026-12-06T10:00:00.000Z'});
  assert.equal(draft.category, 'decision');
  assert.equal(draft.source.kind, 'user_message');
  assert.equal(draft.claim.value, 'own brand');
  assert.deepEqual(draft.metadata.constraints, initial.constraints);
});
check('WP2 shortcut controls are optional ordinary messages and fit the 390px layout contract', () => {
  const html = Decision.renderShortcuts();
  assert.match(html, /Proceed with this recommendation/);
  assert.match(html, /Explore another direction/);
  assert.match(html, /Compare the options again/);
  assert.match(html, /I have a different idea/);
  assert.doesNotMatch(html, /required|mandatory/i);
  assert.equal(Decision.shortcutMessage('proceed'), 'Proceed with this recommendation');
  assert.equal(Decision.shortcutLayout().maxViewport, 390);
  assert.equal(Decision.shortcutLayout().columns, 1);
});

const memoryItems = [
  {id:'b1',category:'personal_fact',summary:'I work in product design',assertion:'explicit',source:{kind:'user_message'},sensitivity:'ordinary',status:'current',scope:{kind:'general'}},
  {id:'g1',category:'objective',summary:'Build a small business',assertion:'inferred',source:{kind:'model_inference'},sensitivity:'ordinary',status:'current',scope:{kind:'general'}},
  {id:'p1',category:'preference',summary:'I prefer low-risk tests',assertion:'explicit',source:{kind:'user_correction'},sensitivity:'ordinary',status:'current',scope:{kind:'general'}},
  {id:'c1',category:'constraint',summary:'Budget is ₹25,000',assertion:'explicit',source:{kind:'user_message'},sensitivity:'financial',consent:'granted',status:'current',scope:{kind:'general'}},
  {id:'x1',category:'constraint',summary:'Excluded fact',assertion:'explicit',source:{kind:'user_message'},sensitivity:'ordinary',status:'excluded',scope:{kind:'general'}}
];
check('WP3 Profile understanding labels confirmed, inferred and assumption states honestly', () => {
  const model = Decision.profileUnderstanding(memoryItems, {useEnabled:true}, {kind:'general'});
  assert.equal(model.sections.background[0].evidenceLabel, 'confirmed by you');
  assert.equal(model.sections.goals[0].evidenceLabel, 'inferred');
  assert.equal(model.sections.preferences[0].evidenceLabel, 'confirmed by you');
  assert.equal(model.sections.constraints[0].evidenceLabel, 'confirmed by you');
  assert.ok(!JSON.stringify(model).includes('Excluded fact'));
  assert.ok(!JSON.stringify(model).match(/CAT|VARC|DILR|QA/));
});
check('WP3 correction wins over an inferred value', () => {
  const model = Decision.profileUnderstanding([
    {id:'old',category:'preference',summary:'Prefers speed',assertion:'inferred',source:{kind:'model_inference'},status:'superseded',scope:{kind:'general'}},
    {id:'new',category:'preference',summary:'Prefers accuracy',assertion:'explicit',source:{kind:'user_correction'},status:'current',scope:{kind:'general'},supersedesId:'old'}
  ], {useEnabled:true}, {kind:'general'});
  assert.equal(model.sections.preferences.length, 1);
  assert.equal(model.sections.preferences[0].text, 'Prefers accuracy');
});
check('WP3 empty and memory-off states are honest', () => {
  assert.equal(Decision.profileUnderstanding([], {useEnabled:true}, {kind:'general'}).emptyText, 'Nothing saved yet');
  assert.equal(Decision.profileUnderstanding(memoryItems, {useEnabled:false}, {kind:'general'}).sections.background.length, 0);
  assert.match(Decision.profileUnderstanding(memoryItems, {useEnabled:false}, {kind:'general'}).emptyText, /turned off/);
});
check('WP3 existing Profile controls render understanding sections and edit controls', () => {
  const model = Controls.memoryModel({current:memoryItems,stale:[],conflicted:[]});
  const html = Controls.render(model, {useEnabled:true});
  assert.match(html, /Background/);
  assert.match(html, /Goals/);
  assert.match(html, /Preferences/);
  assert.match(html, /Constraints/);
  assert.match(html, /Correct/);
  assert.match(html, /Delete/);
});

const continuity = Decision.whereThisStands({
  ownerId:'user-a',
  scope:{kind:'goal', goalId:'11111111-1111-4111-8111-111111111111'},
  decisions:[confirmed.state],
  tasks:[{id:'task-1',user_id:'user-a',goal_id:'11111111-1111-4111-8111-111111111111',status:'blocked',title:'Interview five buyers',action_payload:{followThrough:{action:'Interview five buyers'}}}],
  now:'2026-12-07T10:00:00.000Z'
});
check('WP4 where-this-stands uses only stored decision and task state', () => {
  assert.equal(continuity.lastAgreedStep, 'Interview five buyers');
  assert.equal(continuity.status, 'blocked');
  assert.equal(continuity.chosenDirection, 'own brand');
  assert.ok(continuity.nextStep);
  assert.doesNotMatch(JSON.stringify(continuity), /invented|tomorrow/i);
});
check('WP4 reload, new chat and next-day summaries are deterministic from stored state', () => {
  const again = Decision.whereThisStands({ownerId:'user-a',scope:continuity.scope,decisions:[confirmed.state],tasks:[{id:'task-1',user_id:'user-a',goal_id:continuity.scope.goalId,status:'blocked',title:'Interview five buyers'}],now:'2026-12-08T10:00:00.000Z'});
  assert.deepEqual(again, continuity);
});
check('WP4 deleted goals, excluded state and other accounts never resume', () => {
  assert.equal(Decision.whereThisStands({ownerId:'user-a',scope:continuity.scope,decisions:[confirmed.state],tasks:[],deletedGoalIds:[continuity.scope.goalId]}), null);
  assert.equal(Decision.whereThisStands({ownerId:'user-a',scope:continuity.scope,decisions:[confirmed.state],tasks:[],excluded:true}), null);
  assert.equal(Decision.whereThisStands({ownerId:'user-b',scope:continuity.scope,decisions:[confirmed.state],tasks:[]}), null);
});
check('WP4 observability metadata contains counts and enums but no free text', () => {
  const metadata = Decision.contextSelectionMetadata(continuity);
  assert.deepEqual(metadata, {continuityCount:1, continuityState:'blocked'});
  assert.doesNotMatch(JSON.stringify(metadata), /own brand|Interview/i);
});

check('Review-fix: a cut-off decision block never reaches the student as visible text', () => {
  const cut = Decision.inspectModelResponse('Great plan.\n[MARG_DECISION]{"objective":"x","recommendedDirection":"y"');
  assert.equal(cut.proposal, null);
  assert.doesNotMatch(cut.visibleText, /MARG_DECISION|objective|recommendedDirection/);
  assert.match(cut.visibleText, /Great plan\./);
  const mixed = Decision.inspectModelResponse('A [MARG_DECISION]{"objective":"x","recommendedDirection":"y"}[/MARG_DECISION] B [MARG_DECISION]{"obj');
  assert.doesNotMatch(mixed.visibleText, /MARG_DECISION|objective/);
});
check('Review-fix: trigger skips improvement questions and still catches savings decisions', () => {
  assert.equal(Decision.shouldUseDecisionEngine('What can I do about my low score? I have 3 hours daily.'), false);
  assert.equal(Decision.shouldUseDecisionEngine('What can I do to improve my accuracy? I have 2 hours daily.'), false);
  assert.equal(Decision.shouldUseDecisionEngine('What can I do to convert my savings into income? I have 1 lakh budget.'), true);
  assert.equal(Decision.shouldUseDecisionEngine('Convert 5 km to miles. What can I do with 3 days?'), false);
  assert.equal(Decision.shouldUseDecisionEngine('I have 50000 rupees and no coding skills. What can I do to start earning?'), true);
});
check('Review-fix: a rejected recommendation is recorded and survives into the memory draft', () => {
  const s0 = Decision.createDecisionState({ownerId:'u1', scope:{kind:'general'}, threadId:'t1', objective:'o', constraints:['c1'], recommended:'Option A'});
  const s1 = Decision.proposeDirection(s0, {direction:'Option B', reason:'user prefers B'});
  assert.deepEqual(s1.rejectedOptions, ['Option A']);
  assert.deepEqual(s1.constraints, ['c1']);
  const s2 = Decision.proposeDirection(s1, {direction:'Option C', reason:'again'});
  assert.deepEqual(s2.rejectedOptions, ['Option A', 'Option B']);
  const same = Decision.proposeDirection(s0, {direction:'option a'});
  assert.deepEqual(same.rejectedOptions, []);
  const ok = Decision.confirmDirection(s1, {ownerId:'u1', scope:{kind:'general'}, threadId:'t1', expectedRevision:s1.revision});
  assert.deepEqual(Decision.decisionMemoryDraft(ok.state, {id:'d1', now:'2026-12-06T10:00:00.000Z'}).metadata.rejectedOptions, ['Option A']);
});

check('Typed confirmation: only short plain agreements count, never questions, conditions or rejections', () => {
  ['yes', 'Yes, go ahead.', 'yeah go with it', 'ok proceed', 'Sure, let\'s do it', 'go with your recommendation', 'sounds good', 'I agree'].forEach((m) => assert.equal(Decision.isTypedConfirmation(m), true, m));
  ['yes but what about the risk', 'no', 'not yet', 'yes?', 'I would rather try the other option', 'ok but only if it costs less than 5000', 'maybe', 'yes and also compare the second option again', 'Proceed with the other plan instead', ''].forEach((m) => assert.equal(Decision.isTypedConfirmation(m), false, m));
  assert.equal(Decision.isTypedConfirmation('yes '.repeat(40)), false);
});

check('Stall reasons: negation applies only inside its own clause', () => {
  const cases = [
    ["I wasn't overwhelmed, just busy", 'busy'],
    ['not that it was too big, I had no time', 'busy'],
    ["It wasn't too much, I had exams", 'busy'],
    ['I was not busy, it felt too big', 'too_big'],
    ['not overwhelmed but very busy this week', 'busy'],
    ['The task was not too big, I just forgot', 'unknown'],
    ['I did not have exams, I was lazy', 'unknown'],
    ['it felt too big for me', 'too_big'],
    ['no time', 'busy'],
    ['I do not know', 'unknown']
  ];
  cases.forEach(([phrase, expected]) => assert.equal(Follow.classifyStallReason(phrase), expected, phrase));
});

check('Decision summary shows exactly what Proceed will save, escaped, with no invented content', () => {
  const state = Decision.createDecisionState({ownerId:'u1', scope:{kind:'general'}, threadId:'t1', objective:'Use <b>25000</b> rupees', constraints:['budget 25000','no coding'], recommended:'Test a small service first', remainingRisks:['Demand is unproven']});
  const html = Decision.renderDecisionSummary(state);
  assert.match(html, /What Proceed will save/);
  assert.match(html, /Test a small service first/);
  assert.match(html, /budget 25000/);
  assert.match(html, /Demand is unproven/);
  assert.match(html, /delete it/i);
  assert.match(html, /if memory is on/i);
  assert.doesNotMatch(html, /<b>/);
  assert.equal(Decision.renderDecisionSummary(null), '');
  assert.equal(Decision.renderDecisionSummary(Decision.createDecisionState({ownerId:'u1', scope:{kind:'general'}, threadId:'t1'})), '');
});

check('Review round 2: prose that ends in a question never counts as the Proceed question', () => {
  assert.equal(Decision.proseEndsWithQuestion('<p>I recommend A. Want more detail on the risks?</p>'), true);
  assert.equal(Decision.proseEndsWithQuestion('<p>I recommend A because it is reversible.</p>'), false);
  assert.equal(Decision.proseEndsWithQuestion('<p>Which of these matters more? I recommend A.</p>'), false);
});
check('Review round 2: summary lists ruled-out routes and tells guests nothing is saved', () => {
  const s0 = Decision.createDecisionState({ownerId:'u1', scope:{kind:'general'}, threadId:'t1', objective:'o', recommended:'Option A'});
  const s1 = Decision.proposeDirection(s0, {direction:'Option B'});
  assert.match(Decision.renderDecisionSummary(s1), /Option A/);
  assert.match(Decision.renderDecisionSummary(s1), /ruled out/i);
  const guest = Decision.renderDecisionSummary(s1, {persists:false});
  assert.doesNotMatch(guest, /delete it/i);
  assert.match(guest, /not saved|sign in/i);
});
check('Review round 2: stall reasons survive bare yes/no answers, "nothing" and phrased no-time', () => {
  const cases = [
    ['no it was too big', 'too_big'], ['no, I was overwhelmed', 'too_big'], ['yes it felt too much', 'too_big'],
    ['nothing was too big, I was lazy', 'unknown'], ["didn't have time", 'busy'], ['not enough time', 'busy'],
    ["I don't have time this week", 'busy'], ['no time', 'busy'], ["no, I wasn't overwhelmed", 'unknown'],
    ['too big, not busy', 'too_big'], ['not too big, but I was busy', 'busy']
  ];
  cases.forEach(([phrase, expected]) => assert.equal(Follow.classifyStallReason(phrase), expected, phrase));
});
check('Round 3: rejected routes and constraints carry into the next proposal even when the model omits them', () => {
  const ctx = {ownerId:'u1', scope:{kind:'general'}, threadId:'t1'};
  const prev = Decision.createDecisionState(Object.assign({objective:'o', constraints:['budget 15000'], recommended:'Route A', rejected:['Route Z']}, ctx));
  const merged = Decision.mergeProposalWithPrevious(prev, {objective:'o', constraints:['no coding'], rejectedOptions:[], recommendedDirection:'Route B', remainingRisks:[]}, ctx);
  assert.deepEqual(merged.constraints, ['budget 15000', 'no coding']);
  assert.deepEqual(merged.rejectedOptions, ['Route Z', 'Route A']);
  const same = Decision.mergeProposalWithPrevious(prev, {objective:'o', constraints:[], rejectedOptions:[], recommendedDirection:'route a', remainingRisks:[]}, ctx);
  assert.deepEqual(same.rejectedOptions, ['Route Z']);
  const other = Decision.mergeProposalWithPrevious(prev, {objective:'o', constraints:['x'], rejectedOptions:[], recommendedDirection:'Route B', remainingRisks:[]}, {ownerId:'u2', scope:{kind:'general'}, threadId:'t1'});
  assert.deepEqual(other.constraints, ['x']); assert.deepEqual(other.rejectedOptions, []);
  const otherThread = Decision.mergeProposalWithPrevious(prev, {objective:'o', constraints:[], rejectedOptions:[], recommendedDirection:'B', remainingRisks:[]}, {ownerId:'u1', scope:{kind:'general'}, threadId:'t2'});
  assert.deepEqual(otherThread.rejectedOptions, []);
});
check('Round 3: a question followed by quotes, emphasis or an emoji still ends in a question', () => {
  ['<p>Ready? \ud83d\ude42</p>', '<p><strong>Ready?</strong></p>', '<p>Ready?\u201d</p>', '<p>Ready? *</p>', '<p>Want more? &nbsp;</p>'].forEach((h) => assert.equal(Decision.proseEndsWithQuestion(h), true, h));
  assert.equal(Decision.proseEndsWithQuestion('<p>Go with A.</p>'), false);
});
check('Round 3: stall reasons keep "no exams" and "exams are over" out of busy, and recognise real busy phrasings', () => {
  const cases = [
    ['no exams', 'unknown'], ['no exam this week', 'unknown'], ['exams are over', 'unknown'], ['exams were done last week', 'unknown'],
    ['time was short', 'busy'], ['short on time', 'busy'], ['too little time', 'busy'], ['lack of time', 'busy'],
    ['time nahi tha', 'busy'], ['samay nahi mila', 'busy'], ['bahut kaam tha', 'busy'], ['busy nahi tha', 'unknown'],
    ['bahut zyada tha', 'too_big'], ['no, I had exams', 'busy'], ['no it was too big', 'too_big']
  ];
  cases.forEach(([phrase, expected]) => assert.equal(Follow.classifyStallReason(phrase), expected, phrase));
});
check('Round 3: repeated stalls end in a pause for every reason, not an endless reschedule or shrink', () => {
  ['busy', 'too_big', 'unknown'].forEach((reason) => assert.equal(Follow.stalledStep({promptCount:3, reason}).kind, 'pause', reason));
  assert.equal(Follow.stalledStep({promptCount:1, reason:'busy'}).kind, 'reschedule');
  assert.equal(Follow.stalledStep({promptCount:2, reason:'too_big'}).kind, 'smaller_action');
});
check('Round 3: every list item in the summary card is escaped (constraints, ruled-out routes, risks)', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const s0 = Decision.createDecisionState({ownerId:'u1', scope:{kind:'general'}, threadId:'t1', objective:'o', constraints:[evil], recommended:evil + 'A', remainingRisks:[evil]});
  const s1 = Decision.proposeDirection(s0, {direction:'B'});
  const html = Decision.renderDecisionSummary(s1);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

console.log(`RESULT ${passed} blueprint v1.2 Slice 1 checks passed`);
