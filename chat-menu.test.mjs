import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// The chat menu (pin, unread, rename, duplicate, copy link, move to goal, archive, delete).
// Loads the real marg-chat-menu.js with a fake browser. No network: the table is faked.
let checks = 0;
async function check(name, fn) { await fn(); checks += 1; console.log('PASS ' + name); }

const code = fs.readFileSync(new URL('./marg-chat-menu.js', import.meta.url), 'utf8');
function browser({ user = 'u1', guest = false, table = [], offline = false } = {}) {
  const store = {};
  const requests = [];
  const sandbox = {
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    currentUser: user ? { id: user } : null, isGuestMode: guest, SUPABASE_TOKEN: guest ? '' : 't', console,
    executionLoopHeaders: () => ({}),
    margPersistenceRequest: async (path, options = {}) => {
      requests.push([options.method || 'GET', path, options.body ? JSON.parse(options.body) : null]);
      if (sandbox.offline) throw new Error('persistence_503');
      return (options.method || 'GET') === 'GET' ? table : null;
    }
  };
  sandbox.offline = offline;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { menu: sandbox.MargChatMenu, sandbox, store, requests };
}
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const threads = () => [{ id: A, title: 'Oldest' }, { id: B, title: 'Middle' }, { id: C, title: 'Newest' }];
const ids = (list) => Array.from(list, (t) => t.id);

await check('M1 newest first, pinned above, archived set aside', () => {
  const { menu } = browser();
  const out = menu.arrange(threads(), { [A]: { pinned: true }, [C]: { archived: true } }, B);
  assert.deepEqual(ids(out.shown), [A, B]);
  assert.deepEqual(ids(out.archived), [C]);
});
await check('M2 a renamed chat shows its new name everywhere the thread is used', () => {
  const { menu } = browser();
  const list = threads();
  menu.arrange(list, { [B]: { title: 'Trip plan' } }, A);
  assert.equal(list[1].title, 'Trip plan');
});
await check('M3 a change is saved to this account, on the device and in the table', async () => {
  const { menu, requests } = browser();
  await menu.setPref(A, { pinned: true });
  assert.equal(menu.prefs()[A].pinned, true);
  const [method, path, body] = requests.at(-1);
  assert.equal(method, 'POST');
  assert.match(path, /marg_chat_prefs\?on_conflict=user_id,thread_id/);
  assert.equal(body.user_id, 'u1');
  assert.equal(body.thread_id, A);
  assert.equal(body.data.pinned, true);
});
await check('M4 another account on the same device never sees these settings', async () => {
  const { menu, sandbox } = browser();
  await menu.setPref(A, { title: 'Private name' });
  sandbox.currentUser = { id: 'u2' };
  assert.equal(Object.keys(menu.prefs()).length, 0);
});
await check('M5 a change made while offline is kept and sent on the next load', async () => {
  const { menu, sandbox, requests } = browser({ offline: true });
  await menu.setPref(A, { archived: true });
  assert.equal(menu.prefs()[A].archived, true);
  sandbox.offline = false;
  requests.length = 0;
  await menu.load();
  assert.equal(requests[0][0], 'POST');
  assert.equal(requests[0][2].thread_id, A);
});
await check('M6 what the account saved elsewhere replaces what this device had', async () => {
  const { menu } = browser({ table: [{ thread_id: B, data: { pinned: true } }] });
  await menu.load();
  assert.deepEqual(Object.keys(menu.prefs()), [B]);
});
await check('M7 a guest keeps settings on the device and nothing is sent', async () => {
  const { menu, requests } = browser({ user: null, guest: true });
  await menu.setPref(A, { pinned: true });
  await menu.load();
  assert.equal(menu.prefs()[A].pinned, true);
  assert.equal(requests.length, 0);
});
await check('M8 forgetting a deleted chat removes its settings in both places', async () => {
  const { menu, requests } = browser();
  await menu.setPref(A, { pinned: true });
  await menu.forget(A);
  assert.equal(menu.prefs()[A], undefined);
  assert.equal(requests.at(-1)[0], 'DELETE');
  assert.match(requests.at(-1)[1], new RegExp('thread_id=eq\\.' + A));
});
await check('M9 a copy holds the same messages in order, under a new chat and new ids', () => {
  const { menu } = browser();
  let n = 0;
  const rows = menu.copyRows(
    [{ threadId: A, role: 'user', content: 'hi', createdAt: '2027-01-01T00:00:00Z' }, { threadId: B, role: 'user', content: 'other' }, { threadId: A, role: 'assistant', content: 'hello', createdAt: '2027-01-01T00:00:01Z' }],
    A, { id: C, title: 'Oldest (copy)' }, 'u1',
    (content, item) => content + '|' + item.threadId, () => 'row' + (++n));
  assert.deepEqual(Array.from(rows, (r) => [r.id, r.user_id, r.role, r.content, r.created_at]), [
    ['row1', 'u1', 'user', 'hi|' + C, '2027-01-01T00:00:00Z'],
    ['row2', 'u1', 'assistant', 'hello|' + C, '2027-01-01T00:00:01Z']]);
  assert.equal(menu.copyTitle('x'.repeat(80)).length, 80);
});
await check('M10 the menu offers all eight actions; a guest is not offered Duplicate', () => {
  const full = Array.from(browser().menu.items({}), (i) => i.id);
  assert.deepEqual(full, ['pin', 'unread', 'rename', 'duplicate', 'link', 'goal', 'archive', 'delete']);
  const guest = Array.from(browser({ user: null, guest: true }).menu.items({}), (i) => i.id);
  assert.ok(!guest.includes('duplicate'));
  assert.equal(browser().menu.items({ pinned: true })[0].label, 'Unpin');
});
await check('M11 a chat name cannot inject markup into the list', () => {
  const { menu } = browser();
  const html = menu.rowHtml({ id: A, title: '<img src=x onerror=alert(1)>' }, {}, false, false);
  assert.ok(!html.includes('<img'));
  assert.match(html, /aria-label="Chat options/);
});

console.log('PASS all checks (' + checks + ')');
