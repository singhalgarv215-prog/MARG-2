// Each goal on My Goals gets its own chats and memory (live, not only on staging).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const G = (await import('./marg-goals.js')).default;
const DB = '11111111-2222-4333-8444-555555555555';
let checks = 0;
async function check(name, fn) { await fn(); checks += 1; console.log('PASS ' + name); }
const env = (name, flag, extra) => ({ MARG_ENV: { name, ...extra }, localStorage: { getItem: () => flag } });

function app({ createState = 'ok', threadState = 'ok', rowsOk = true, enabled = true } = {}) {
  const log = [], store = {};
  const w = {
    MargGoals: { isEnabled: () => enabled },
    MargSteps: { saved: [], list: [], async save(goal) { this.saved.push(goal); log.push('save'); return true; }, async load() { return this.list; } },
    margGoalCache: {}, margGoalScopes: {}, margChatThreads: [], margAllChatMessages: [],
    margGetWriteClient: () => ({
      async createGoal(input) { log.push('createGoal:' + input.title + ':' + input.kind); return createState === 'ok' ? { state: 'ok', goalId: DB } : { state: 'error', error: 'That did not save.' }; },
      async createGoalThread(goalId, id) { log.push('createThread:' + goalId + ':' + id); return threadState === 'ok' ? { state: 'ok' } : { state: 'error', error: 'no' }; }
    }),
    async margGoalsNewChat(goalId) { log.push('newChat:' + goalId); return true; },
    async margPersistenceRequest(path, options) { log.push(options.method + ' ' + path + ' ' + options.body); return null; },
    margGoalThreadsKey: () => 'k', margReadLocalGoalThreads: () => JSON.parse(store.k || '{}'),
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    async sbFetch(table, method, rows) { log.push('rows:' + rows.length); return { ok: rowsOk }; },
    showComposerStatus: (text) => log.push('say:' + text),
    crypto: { randomUUID: () => 'new-thread' }
  };
  w.window = w;
  vm.createContext(w);
  vm.runInContext(read('./marg-goal-chats.js'), w);
  return { w, log, store, api: w.MargGoalChats };
}
const goal = () => ({ id: 's1', title: 'Start a podcast', step: 'Pick a name', byDate: '2027-03-31' });

await check('K1 goals are on for the live site, still opt-in on staging, off when blocked or unknown', () => {
  assert.equal(G.isEnabled(env('production', null)), true);
  assert.equal(G.isEnabled(env('production', null, { blocked: true })), false);
  assert.equal(G.isEnabled(env('staging', null)), false);
  assert.equal(G.isEnabled(env('staging', 'on')), true);
  assert.equal(G.isEnabled({}), false);
});
await check('K2 the older unfinished goal screens stay off the live site', () => {
  assert.equal(G.panelsEnabled(env('production', null)), false);
  assert.equal(G.panelsEnabled(env('staging', 'on')), true);
});
await check('K3 a goal gets one database goal, remembered on the goal', async () => {
  const { w, log, api } = app();
  const first = goal();
  assert.equal(await api.ensure(first), DB);
  assert.equal(w.MargSteps.saved[0].dbId, DB);
  assert.equal(await api.ensure(w.MargSteps.saved[0]), DB);
  assert.equal(log.filter((x) => x.startsWith('createGoal')).length, 1);
});
await check('K4 two quick presses create only one database goal', async () => {
  const { log, api } = app();
  const one = goal();
  await Promise.all([api.ensure(one), api.ensure(one)]);
  assert.equal(log.filter((x) => x.startsWith('createGoal')).length, 1);
});
await check('K5 the mentor is told the goal title, current step and date', async () => {
  const { w, api } = app();
  api.remember([{ ...goal(), dbId: DB }]);
  const seen = w.margGoalCache[DB];
  assert.equal(seen.title, 'Start a podcast');
  assert.match(seen.description, /Pick a name/);
  assert.match(seen.desiredOutcome, /2027-03-31/);
});
await check('K6 a new chat opens inside the goal; a failed save opens nothing and says so', async () => {
  const good = app();
  assert.equal(await good.api.start(goal()), true);
  assert.ok(good.log.includes('newChat:' + DB));
  const bad = app({ createState: 'error' });
  assert.equal(await bad.api.start(goal()), false);
  assert.ok(!bad.log.some((x) => x.startsWith('newChat')));
  assert.ok(bad.log.some((x) => x.startsWith('say:')));
});
await check('K7 only this goal\'s chats are listed, newest first', () => {
  const { w, api } = app();
  w.margChatThreads = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
  w.margGoalScopes = { a: DB, c: DB, b: 'other' };
  assert.deepEqual([...api.chatsOf({ dbId: DB })].map((t) => t.id), ['c', 'a']);
  assert.equal(api.chatsOf({}).length, 0);
});
await check('K8 copying into a goal ties the new chat to the goal before copying any message', async () => {
  const { log, store, w, api } = app();
  const ok = await api.copyInto({ ...goal(), dbId: DB }, { id: 'new-thread', title: 'Copy' }, [{ content: 'x' }]);
  assert.equal(ok, true);
  assert.ok(log.indexOf('createThread:' + DB + ':new-thread') < log.indexOf('rows:1'));
  assert.equal(w.margGoalScopes['new-thread'], DB);
  assert.equal(JSON.parse(store.k)['new-thread'], DB);
});
await check('K9 if the goal link cannot be saved, no message is copied', async () => {
  const { log, w, api } = app({ threadState: 'error' });
  assert.equal(await api.copyInto({ ...goal(), dbId: DB }, { id: 'new-thread', title: 'Copy' }, [{ content: 'x' }]), false);
  assert.ok(!log.some((x) => x.startsWith('rows')));
  assert.equal(w.margGoalScopes['new-thread'], undefined);
});
await check('K10 removing a goal frees its database slot, and does nothing for a goal without one', async () => {
  const { log, api } = app();
  await api.drop(goal());
  assert.equal(log.length, 0);
  await api.drop({ ...goal(), dbId: DB });
  assert.ok(log[0].includes('/rest/v1/rpc/archive_goal') && log[0].includes(DB));
});
await check('K11 no exam or subject name is written into goal chats', () => {
  assert.doesNotMatch(read('./marg-goal-chats.js'), /\b(CAT|VARC|DILR|QA|percentile)\b/);
});
console.log('PASS all checks (' + checks + ')');
