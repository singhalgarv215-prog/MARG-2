import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Adapter = require('./marg-memory-supabase.js');
const row = {
  id:'11111111-1111-4111-8111-111111111111', user_id:'u1', scope_kind:'general', goal_id:null,
  category:'constraint', subject_key:'user', predicate:'allergy', value_text:'peanuts', summary:'User is allergic to peanuts',
  assertion_kind:'explicit', confidence:1, sensitivity:'health', consent_status:'granted', status:'active',
  source_kind:'user_message', source_ref:'m1', source_observed_at:'2026-01-01T00:00:00Z',
  created_at:'2026-01-01T00:00:00Z', last_confirmed_at:'2026-01-01T00:00:00Z', freshness_days:30,
  domains:['food'], task_kinds:['plan'], risk_contexts:['allergy'], allow_on_first_use:false, metadata:{}
};

function response(value, status = 200) {
  return new Response(value === null ? '' : JSON.stringify(value), { status });
}

function setup(overrides = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.includes('/rpc/purge_expired_personal_memory_tombstones')) return response(0);
    if (url.includes('/rpc/get_personal_memory_account_stage')) return response('established');
    if (url.includes('/personal_memory_settings?')) return response([]);
    if (url.includes('/personal_memories?')) return response([row]);
    if (url.includes('/personal_memory_grants?')) return response([{ memory_id:row.id }]);
    if (url.includes('/rpc/remember_personal_memory')) return response(row);
    if (url.includes('/rpc/correct_personal_memory')) return response({ ...row, source_kind:'user_correction' });
    if (url.includes('/rpc/forget_personal_memory')) return response(true);
    if (url.includes('/rpc/clear_personal_memories')) return response(2);
    if (url.includes('/rpc/configure_personal_memory')) return response({ capture_mode:'off', use_enabled:false });
    if (url.includes('/rpc/set_personal_memory_consent')) return response({ ...row, consent_status:'denied' });
    if (url.includes('/rpc/set_personal_memory_grant')) return response(true);
    throw new Error('unexpected URL ' + url);
  };
  return {
    calls,
    adapter:Adapter.createAdapter({
      url:'https://example.supabase.co', publishableKey:'pk', getToken:() => 'token', getUserId:() => 'u1',
      getScope:() => ({ kind:'general' }), fetch, ...overrides
    })
  };
}

test('owner-scoped load purges expired tombstones once and maps memory rows', async () => {
  const { adapter, calls } = setup();
  const first = await adapter.loadItems();
  const second = await adapter.loadItems();
  assert.equal(first.length, 1);
  assert.deepEqual(first[0].appliesTo.tasks, ['plan']);
  assert.equal(calls.filter(call => call.url.includes('purge_expired')).length, 1);
  assert.ok(calls.some(call => /user_id=eq\.u1/.test(call.url)));
  assert.ok(calls.every(call => call.init.headers.Authorization === 'Bearer token'));
  assert.equal(second.length, 1);
});

test('account stage is loaded from authenticated RPC', async () => {
  const { adapter, calls } = setup();
  assert.equal(await adapter.loadAccountStage(), 'established');
  assert.match(calls[0].url, /rpc\/get_personal_memory_account_stage/);
});

test('all mutations use policy RPCs and never send a separate owner id', async () => {
  const { adapter, calls } = setup();
  const mapped = (await adapter.loadItems())[0];
  calls.length = 0;
  await adapter.insertItem(mapped);
  await adapter.correctItem([mapped.id], { ...mapped, source:{ kind:'user_correction', ref:'m2', observedAt:mapped.createdAt } });
  await adapter.deleteItem(mapped.id);
  await adapter.clearItems({ kind:'general' });
  await adapter.configure({ captureMode:'off', useEnabled:false });
  await adapter.setConsent(mapped.id, 'denied');
  await adapter.setGrant(mapped.id, '22222222-2222-4222-8222-222222222222', true);
  const bodies = calls.map(call => JSON.parse(call.init.body || '{}'));
  assert.ok(calls.every(call => /\/rest\/v1\/rpc\//.test(call.url)));
  assert.ok(bodies.every(body => !Object.hasOwn(body, 'user_id') && !Object.hasOwn(body, 'p_user_id')));
  assert.equal(bodies[0].p_item.ownerId, 'u1');
  assert.equal(bodies[6].p_enabled, true);
});

test('failed tombstone cleanup is attempted once and does not block owner reads', async () => {
  let purgeCalls = 0;
  const { adapter } = setup({ fetch:async (url) => {
    if (url.includes('/rpc/purge_expired_personal_memory_tombstones')) { purgeCalls++; return response({ error:'no' }, 503); }
    if (url.includes('/personal_memory_settings?')) return response([]);
    if (url.includes('/personal_memories?')) return response([row]);
    throw new Error('unexpected');
  }});
  assert.equal((await adapter.loadItems()).length, 1);
  assert.equal((await adapter.loadItems()).length, 1);
  assert.equal(purgeCalls, 1);
});

test('capture/use disabled returns no memory without breaking the request path', async () => {
  let memoryRead = false;
  const { adapter } = setup({ fetch:async (url) => {
    if (url.includes('/rpc/purge_expired_personal_memory_tombstones')) return response(0);
    if (url.includes('/personal_memory_settings?')) return response([{ use_enabled:false }]);
    if (url.includes('/personal_memories?')) { memoryRead = true; return response([row]); }
    throw new Error('unexpected');
  }});
  assert.deepEqual(await adapter.loadItems(), []);
  assert.equal(memoryRead, false);
});
