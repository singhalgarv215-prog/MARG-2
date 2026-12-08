import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Client = require('./marg-memory-client.js');
const USER = 'user-a';
const OTHER = 'user-b';
const GOAL = '11111111-1111-4111-8111-111111111111';
const NOW = Date.parse('2026-11-20T10:00:00.000Z');

function item(overrides = {}) {
  const base = {
    id:'memory-1', ownerId:USER, scope:{ kind:'general' }, category:'preference',
    claim:{ subject:'user', predicate:'writing_style', value:'concise', summary:'The user prefers concise writing.' },
    assertion:'explicit', confidence:1, sensitivity:'ordinary', consent:'not_required', status:'active',
    source:{ kind:'user_message', ref:'message-1', observedAt:'2026-11-19T10:00:00.000Z' },
    createdAt:'2026-11-19T10:00:00.000Z', lastConfirmedAt:'2026-11-19T10:00:00.000Z',
    appliesTo:{ domains:['writing'], tasks:['drafting'], riskContexts:[] }, userDeletable:true
  };
  return { ...base, ...overrides, claim:{ ...base.claim, ...(overrides.claim || {}) }, source:{ ...base.source, ...(overrides.source || {}) }, appliesTo:{ ...base.appliesTo, ...(overrides.appliesTo || {}) } };
}

function setup(overrides = {}) {
  const calls = [];
  const deps = {
    getUserId:() => USER, getScope:() => ({ kind:'general' }), now:() => NOW,
    loadAccountStage:async () => 'established',
    loadItems:async () => [item()],
    insertItem:async (...args) => { calls.push(['remember', ...args]); return { ok:true, item:args[0] }; },
    correctItem:async (...args) => { calls.push(['correct', ...args]); return { ok:true }; },
    deleteItem:async (...args) => { calls.push(['delete', ...args]); return { ok:true }; },
    clearItems:async (...args) => { calls.push(['clear', ...args]); return { ok:true, removedCount:2 }; },
    ...overrides
  };
  return { client:Client.createController(deps), calls };
}

test('remember requires an explicit user assertion and preserves authenticated scope', async () => {
  const { client, calls } = setup();
  const result = await client.remember(item({ id:'memory-new' }));
  assert.equal(result.state, 'ok');
  assert.equal(calls[0][0], 'remember');
  assert.equal(calls[0][1].ownerId, USER);
  assert.deepEqual(calls[0][1].scope, { kind:'general', goalId:null });
});

test('remember rejects sensitive data without explicit consent and model inference sources', async () => {
  const { client, calls } = setup();
  const sensitive = await client.remember(item({ id:'sensitive-new', sensitivity:'health', consent:'pending' }));
  const inferred = await client.remember(item({ id:'inferred-new', source:{ kind:'model_inference', ref:'model' } }));
  assert.equal(sensitive.state, 'invalid');
  assert.equal(inferred.state, 'invalid');
  assert.deepEqual(calls, []);
});

test('view exposes user-facing source and freshness fields', async () => {
  const { client } = setup();
  const result = await client.view();
  assert.equal(result.state, 'ok');
  assert.equal(result.sections.current[0].summary, 'The user prefers concise writing.');
  assert.equal(result.sections.current[0].source.ref, 'message-1');
  assert.equal(result.sections.current[0].lastConfirmedAt, '2026-11-19T10:00:00.000Z');
});

test('view quarantines foreign and malformed adapter rows', async () => {
  const { client } = setup({ loadItems:async () => [item(), item({ id:'foreign', ownerId:OTHER }), { id:'broken' }] });
  const result = await client.view();
  assert.equal(result.sections.current.length, 1);
  assert.equal(result.invalidCount, 2);
});

test('request preparation injects authenticated owner and open scope', async () => {
  const { client } = setup({ getScope:() => ({ kind:'goal', goalId:GOAL }), loadItems:async () => [item({ scope:{ kind:'goal', goalId:GOAL } })] });
  const result = await client.prepareRequest({ domains:['writing'], tasks:['drafting'], text:'Draft this.' });
  assert.equal(result.state, 'ok');
  assert.deepEqual(result.selected.map(x => x.id), ['memory-1']);
  assert.match(result.prompt, /scope=goal:/);
});

test('first-use stage comes from authenticated storage and cannot be promoted by the caller', async () => {
  const firstUse = setup({ loadAccountStage:async () => 'first_use', loadItems:async () => [item({ allowOnFirstUse:false })] }).client;
  const result = await firstUse.prepareRequest({ domains:['writing'], tasks:['drafting'], text:'Draft this.', accountStage:'established' });
  assert.equal(result.selected.length, 0);
  assert.equal(result.excluded.find(row => row.id === 'memory-1').reason, 'first_use');
});

test('established stage permits an otherwise relevant owned memory', async () => {
  const established = setup({ loadAccountStage:async () => 'established' }).client;
  const result = await established.prepareRequest({ domains:['writing'], tasks:['drafting'], text:'Draft this.' });
  assert.deepEqual(result.selected.map(row => row.id), ['memory-1']);
});

test('account-stage RPC failure fails closed to first use', async () => {
  const { client } = setup({
    loadAccountStage:async () => { throw new Error('stage unavailable'); },
    loadItems:async () => [item({ allowOnFirstUse:false })]
  });
  const result = await client.prepareRequest({ domains:['writing'], tasks:['drafting'], text:'Draft this.', accountStage:'established' });
  assert.equal(result.selected.length, 0);
  assert.equal(result.excluded.find(row => row.id === 'memory-1').reason, 'first_use');
});

test('general-to-goal sharing uses adapter grants and ignores a caller bypass flag', async () => {
  const general = item({ id:'general-memory', scope:{ kind:'general' } });
  const denied = setup({ getScope:() => ({ kind:'goal', goalId:GOAL }), loadItems:async () => [general] }).client;
  const deniedResult = await denied.prepareRequest({ domains:['writing'], tasks:['drafting'], allowGeneralInGoal:true, sharedGeneralMemoryIds:['general-memory'] });
  assert.equal(deniedResult.selected.length, 0);
  const allowed = setup({
    getScope:() => ({ kind:'goal', goalId:GOAL }), loadItems:async () => [general],
    loadShareGrants:async scope => scope.goalId === GOAL ? ['general-memory'] : []
  }).client;
  const allowedResult = await allowed.prepareRequest({ domains:['writing'], tasks:['drafting'] });
  assert.deepEqual(allowedResult.selected.map(x => x.id), ['general-memory']);
});

test('request preparation fails closed when signed out', async () => {
  const { client } = setup({ getUserId:() => '' });
  const result = await client.prepareRequest({ domains:['writing'], tasks:['drafting'] });
  assert.equal(result.state, 'signed_out');
  assert.equal(result.prompt, '');
});

test('correction derives owner, scope and semantic slot from the stored item', async () => {
  const { client, calls } = setup();
  const result = await client.correct('memory-1', {
    id:'correction-1', value:'detailed', summary:'The user now prefers detailed writing.',
    source:{ ref:'message-2', observedAt:'2026-11-20T09:00:00.000Z' }, createdAt:'2026-11-20T09:00:00.000Z'
  });
  assert.equal(result.state, 'ok');
  assert.equal(calls[0][0], 'correct');
  assert.deepEqual(calls[0][1], ['memory-1']);
  assert.equal(calls[0][2].ownerId, USER);
  assert.equal(calls[0][2].claim.predicate, 'writing_style');
  assert.equal(calls[0][2].supersedesId, 'memory-1');
  assert.equal(calls[0][2].category, 'preference');
});

test('correction passes every conflicting semantic-slot row to the atomic adapter operation', async () => {
  const original = item({ id:'memory-1' });
  const conflicting = item({
    id:'memory-2', claim:{ value:'detailed', summary:'The user prefers detailed writing.' },
    source:{ ref:'message-conflict' }
  });
  const { client, calls } = setup({ loadItems:async () => [original, conflicting] });
  const result = await client.correct('memory-1', {
    id:'correction-complete', value:'balanced', summary:'The user now prefers balanced writing.',
    source:{ ref:'message-correction', observedAt:'2026-11-20T09:00:00.000Z' }, createdAt:'2026-11-20T09:00:00.000Z'
  });
  assert.equal(result.state, 'ok');
  assert.deepEqual(new Set(calls[0][1]), new Set(['memory-1','memory-2']));
  assert.deepEqual(new Set(result.supersededIds), new Set(['memory-1','memory-2']));
  assert.equal(calls[0][2].id, 'correction-complete');
});

test('correction ID collision fails before the adapter and leaves loaded rows unchanged', async () => {
  const original = item({ id:'memory-1' });
  const sibling = item({ id:'memory-2', claim:{ value:'detailed', summary:'The user prefers detailed writing.' }, source:{ ref:'message-sibling' } });
  const rows = [original, sibling];
  const before = structuredClone(rows);
  const { client, calls } = setup({ loadItems:async () => rows });
  const result = await client.correct('memory-1', {
    id:'memory-2', value:'balanced', summary:'The user now prefers balanced writing.',
    source:{ ref:'message-correction', observedAt:'2026-11-20T09:00:00.000Z' }, createdAt:'2026-11-20T09:00:00.000Z'
  });
  assert.equal(result.state, 'invalid');
  assert.deepEqual(result.errors, ['correction_id_collision']);
  assert.deepEqual(calls, []);
  assert.deepEqual(rows, before);
});

test('controller resolves stored conflicts through one complete adapter operation', async () => {
  const first = item({ id:'memory-1', status:'conflicted' });
  const second = item({
    id:'memory-2', status:'conflicted', claim:{ value:'detailed', summary:'The user may prefer detailed writing.' },
    source:{ ref:'message-conflict' }
  });
  const { client, calls } = setup({ loadItems:async () => [first, second] });
  const result = await client.correct('memory-1', {
    id:'memory-resolution', value:'balanced', summary:'The user confirms a balanced writing preference.',
    source:{ ref:'message-resolution', observedAt:'2026-11-20T09:00:00.000Z' }, createdAt:'2026-11-20T09:00:00.000Z'
  });
  assert.equal(result.state, 'ok');
  assert.deepEqual(new Set(calls[0][1]), new Set(['memory-1','memory-2']));
  assert.equal(calls[0][2].claim.value, 'balanced');
  assert.equal(calls[0][2].status, 'active');
});

test('client-supplied correction time is metadata and never owns the lifecycle timestamp', async () => {
  const { client, calls } = setup();
  const result = await client.correct('memory-1', {
    id:'future-correction', value:'detailed', summary:'The user now prefers detailed writing.',
    source:{ ref:'future-message', observedAt:'2026-11-21T09:00:00.000Z' }, createdAt:'2026-11-21T09:00:00.000Z'
  });
  assert.equal(result.state, 'ok');
  assert.equal(calls[0][2].createdAt, new Date(NOW).toISOString());
  assert.equal(calls[0][2].lastConfirmedAt, new Date(NOW).toISOString());
  assert.equal(calls[0][2].source.observedAt, new Date(NOW).toISOString());
  assert.equal(calls[0][2].metadata.reportedCorrectionObservedAt, '2026-11-21T09:00:00.000Z');
});

test('a device clock behind the database does not reject an otherwise valid correction', async () => {
  const serverTime = '2026-11-20T12:00:00.000Z';
  const stored = item({
    createdAt:serverTime, lastConfirmedAt:serverTime,
    source:{ observedAt:serverTime }
  });
  const { client, calls } = setup({ loadItems:async () => [stored] });
  const result = await client.correct('memory-1', {
    id:'behind-clock-correction', value:'detailed', summary:'The user now prefers detailed writing.',
    source:{ ref:'behind-clock-message', observedAt:'2026-11-20T09:00:00.000Z' },
    createdAt:'2026-11-20T09:00:00.000Z'
  });
  assert.equal(result.state, 'ok');
  assert.equal(calls[0][2].createdAt, serverTime);
  assert.equal(calls[0][2].metadata.reportedCorrectionObservedAt, '2026-11-20T09:00:00.000Z');
});

test('allergy correction retains constraint category when passed to storage', async () => {
  const sensitive = item({
    category:'constraint', sensitivity:'health', consent:'granted', freshnessDays:30,
    claim:{ subject:'user', predicate:'allergy', value:'peanuts', summary:'The user is allergic to peanuts.' },
    appliesTo:{ domains:['food'], tasks:['recommendation'], riskContexts:['allergy'] },
    metadata:{ safetyConflictKey:'food-allergy' }
  });
  const { client, calls } = setup({ loadItems:async () => [sensitive] });
  const result = await client.correct('memory-1', {
    id:'correction-allergy', value:'tree nuts', summary:'The user is allergic to tree nuts, not peanuts.', consent:'granted',
    source:{ ref:'message-allergy', observedAt:'2026-11-20T09:00:00.000Z' }, createdAt:'2026-11-20T09:00:00.000Z'
  });
  assert.equal(result.state, 'ok');
  assert.equal(calls[0][2].category, 'constraint');
  assert.equal(calls[0][2].source.kind, 'user_correction');
  assert.equal(calls[0][2].supersedesId, 'memory-1');
  assert.equal(calls[0][2].metadata.safetyConflictKey, 'food-allergy');
});

test('sensitive correction is rejected without renewed consent', async () => {
  const sensitive = item({ category:'constraint', sensitivity:'health', consent:'granted' });
  const { client, calls } = setup({ loadItems:async () => [sensitive] });
  const result = await client.correct('memory-1', {
    id:'correction-2', value:'none', summary:'The user reports no current allergy.',
    source:{ ref:'message-3', observedAt:'2026-11-20T09:00:00.000Z' }, createdAt:'2026-11-20T09:00:00.000Z'
  });
  assert.equal(result.state, 'invalid');
  assert.match(result.errors.join(','), /consent_required/);
  assert.equal(calls.length, 0);
});

test('delete calls adapter by memory id only, never a client owner id', async () => {
  const { client, calls } = setup();
  const result = await client.remove('memory-1');
  assert.equal(result.state, 'ok');
  assert.deepEqual(calls, [['delete','memory-1']]);
});

test('clear is explicitly scoped and reports count', async () => {
  const { client, calls } = setup();
  const result = await client.clear({ kind:'general' });
  assert.equal(result.state, 'ok');
  assert.equal(result.removedCount, 2);
  assert.deepEqual(calls, [['clear',{ kind:'general' }]]);
});

test('settings, sensitive consent and goal grants use explicit adapter contracts', async () => {
  const sensitive = item({ id:'health-memory', category:'constraint', sensitivity:'health', consent:'granted' });
  const { client, calls } = setup({
    loadItems:async () => [sensitive],
    configure:async value => { calls.push(['configure', value]); return { ok:true, settings:value }; },
    setConsent:async (id, value) => { calls.push(['consent', id, value]); return { ok:true, item:sensitive }; },
    setGrant:async (id, goalId, enabled) => { calls.push(['grant', id, goalId, enabled]); return { ok:true }; }
  });
  assert.equal((await client.configure({ captureMode:'off', useEnabled:false })).state, 'ok');
  assert.equal((await client.setConsent('health-memory', 'denied')).state, 'ok');
  const ordinary = setup({
    loadItems:async () => [item()],
    setGrant:async (id, goalId, enabled) => ({ ok:id === 'memory-1' && goalId === GOAL && enabled })
  }).client;
  assert.equal((await ordinary.setGoalGrant('memory-1', GOAL, true)).state, 'ok');
  assert.deepEqual(calls.slice(0,2), [
    ['configure',{ captureMode:'off', useEnabled:false }],
    ['consent','health-memory','denied']
  ]);
});

test('model-inferred memory can receive required consent even when sensitivity is ordinary', async () => {
  const inferred = item({
    id:'inferred-memory', assertion:'inferred', confidence:0.7, consent:'pending',
    source:{ kind:'model_inference', ref:'model-proposal' }
  });
  const calls = [];
  const { client } = setup({
    loadItems:async () => [inferred],
    setConsent:async (id, consent) => { calls.push([id, consent]); return { ok:true, item:{ ...inferred, consent } }; }
  });
  const result = await client.setConsent('inferred-memory', 'granted');
  assert.equal(result.state, 'ok');
  assert.deepEqual(calls, [['inferred-memory','granted']]);
});

test('denied sensitive memory stays manageable but never enters model context', async () => {
  const denied = item({
    id:'denied-health', category:'constraint', sensitivity:'health', consent:'denied',
    claim:{ subject:'user', predicate:'allergy', value:'peanuts', summary:'The user may be allergic to peanuts.' },
    appliesTo:{ domains:['food'], tasks:['recommendation'], riskContexts:['allergy'] }
  });
  const calls = [];
  const client = Client.createController({
    getUserId:() => USER, getScope:() => ({ kind:'general' }), now:() => NOW,
    loadAccountStage:async () => 'established', loadItems:async () => [denied],
    setConsent:async (id, consent) => { calls.push([id, consent]); return { ok:true, item:{ ...denied, consent } }; }
  });
  const view = await client.view();
  const prepared = await client.prepareRequest({ domains:['food'], tasks:['recommendation'], riskContexts:['allergy'] });
  const changed = await client.setConsent('denied-health', 'granted');
  assert.equal(view.sections.current[0].consent, 'denied');
  assert.equal(prepared.selected.length, 0);
  assert.equal(prepared.excluded.find(row => row.id === 'denied-health').reason, 'consent');
  assert.equal(changed.state, 'ok');
  assert.deepEqual(calls, [['denied-health','granted']]);
});

test('export contains valid owned memory only', async () => {
  const { client } = setup({ loadItems:async () => [item(), item({ id:'other', ownerId:OTHER })] });
  const result = await client.exportOwned();
  assert.equal(result.state, 'ok');
  assert.deepEqual(result.payload.memories.map(x => x.id), ['memory-1']);
  assert.match(result.json, /"schemaVersion": 1/);
});

test('why-used returns deterministic explanation or not_used', async () => {
  const { client } = setup();
  const used = await client.whyUsed('memory-1', { domains:['writing'], tasks:['drafting'] });
  assert.equal(used.state, 'ok');
  assert.match(used.explanation.why, /task|subject/);
  const notUsed = await client.whyUsed('memory-1', { domains:['finance'], tasks:['calculation'] });
  assert.equal(notUsed.state, 'not_used');
});

test('storage errors are understandable and do not imply mutation', async () => {
  const { client } = setup({ loadItems:async () => { throw Object.assign(new Error('private database detail'), { code:'network' }); } });
  const result = await client.view();
  assert.equal(result.state, 'unavailable');
  assert.equal(result.code, 'network');
  assert.doesNotMatch(result.message, /database detail/);
  assert.match(result.message, /Nothing was changed/);
});
