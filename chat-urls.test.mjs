import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Per-chat addresses: /chat/<id>. Loads the real chat-topics.js with a fake browser.
let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }

function makeBrowser(pathname) {
  const calls = [];
  const listeners = {};
  const location = { pathname, search: '', hash: '' };
  const history = {
    pushState(_s, _t, url) { calls.push(['push', url]); location.pathname = url; },
    replaceState(_s, _t, url) { calls.push(['replace', url]); location.pathname = url; }
  };
  const store = {};
  const sandbox = {
    window: { location, history, addEventListener(type, fn) { listeners[type] = fn; } },
    document: { getElementById() { return null; }, querySelectorAll() { return []; } },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    currentUser: { id: 'u1' }, currentTab: 'chat', conversationHistory: [], isLoading: false, responseRegenerationInFlight: false, topicChatDeletionInFlight: false,
    escapeChatHtml: (v) => String(v), decodeTopicChatRow: (row) => row, console
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(new URL('./chat-topics.js', import.meta.url), 'utf8'), sandbox);
  return { sandbox, calls, location, listeners };
}
const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';

check('U1 only a real chat address names a chat', () => {
  const { sandbox } = makeBrowser('/');
  assert.equal(sandbox.topicChatIdFromPath('/chat/' + ID_A), ID_A);
  assert.equal(sandbox.topicChatIdFromPath('/chat/' + ID_A + '/'), ID_A);
  assert.equal(sandbox.topicChatIdFromPath('/chat/../etc'), '');
  assert.equal(sandbox.topicChatIdFromPath('/chat/<script>'), '');
  assert.equal(sandbox.topicChatIdFromPath('/privacy'), '');
});
check('U2 the address follows the open chat and falls back to /chat for the old single chat', () => {
  const { sandbox } = makeBrowser('/');
  assert.equal(sandbox.topicChatPathFor(ID_A), '/chat/' + ID_A);
  assert.equal(sandbox.topicChatPathFor('legacy'), '/chat');
});
check('U3 first sight of a non-chat address replaces it, so Back does not trap the student', () => {
  const { sandbox, calls } = makeBrowser('/');
  sandbox.margActiveThreadId = ID_A;
  assert.equal(sandbox.syncTopicChatUrl(), true);
  assert.deepEqual(calls[0], ['replace', '/chat/' + ID_A]);
});
check('U4 switching chats pushes a new address so Back returns to the previous chat', () => {
  const { sandbox, calls } = makeBrowser('/chat/' + ID_A);
  sandbox.margActiveThreadId = ID_B;
  assert.equal(sandbox.syncTopicChatUrl(), true);
  assert.deepEqual(calls[0], ['push', '/chat/' + ID_B]);
  assert.equal(sandbox.syncTopicChatUrl(), false, 'no duplicate entry when the address already matches');
});
check('U5 the address is not touched outside the chat screen', () => {
  const { sandbox, calls } = makeBrowser('/');
  sandbox.currentTab = 'home';
  sandbox.margActiveThreadId = ID_A;
  assert.equal(sandbox.syncTopicChatUrl(), false);
  assert.equal(calls.length, 0);
});
check('U6 opening a chat link opens that chat; an unknown or foreign id falls back to the saved chat', () => {
  const b = makeBrowser('/chat/' + ID_B);
  b.sandbox.localStorage.setItem('marg_chat_topics_u1', JSON.stringify({ active: ID_A, threads: [{ id: ID_A, title: 'A' }, { id: ID_B, title: 'B' }], states: {} }));
  b.sandbox.initialiseTopicChats([]);
  assert.equal(b.sandbox.margActiveThreadId, ID_B);
  const c = makeBrowser('/chat/33333333-3333-4333-8333-333333333333');
  c.sandbox.localStorage.setItem('marg_chat_topics_u1', JSON.stringify({ active: ID_A, threads: [{ id: ID_A, title: 'A' }], states: {} }));
  c.sandbox.initialiseTopicChats([]);
  assert.equal(c.sandbox.margActiveThreadId, ID_A);
  assert.equal(c.location.pathname, '/chat/' + ID_A, 'the address is corrected to the chat that actually opened');
});
check('U7 the Back button is wired to chat switching', () => {
  const { listeners } = makeBrowser('/');
  assert.equal(typeof listeners.popstate, 'function');
});
check('U8 analytics never receives the chat id', () => {
  for (const file of ['marg-app.js', 'landing-bootstrap.js']) {
    const source = fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8');
    assert.ok(source.includes("replace(/^\\/chat\\/[a-f0-9-]{36}\\/?$/i, '/chat')"), file);
  }
});
check('U9 hosting serves the app for any /chat/<id> address', () => {
  const vercel = JSON.parse(fs.readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'));
  assert.ok(vercel.routes.some((r) => r.src === '/(.*)' && r.dest === '/index.html'));
});

console.log('MARG_STANDALONE_RESULT ' + JSON.stringify({ status: 'passed', assertionCount: checks, failedAssertions: 0, skippedAssertions: 0 }));
