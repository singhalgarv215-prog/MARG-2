import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('./chat-topics.js', import.meta.url), 'utf8');
let counter = 0;
function makeEnv() {
  const calls = [];
  const ctx = {
    currentUser: { id: 'u1' }, conversationHistory: [], isLoading: false, responseRegenerationInFlight: false,
    currentTab: 'home', pendingImageAttachments: [], queuedOutgoingMessage: null,
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    crypto: { randomUUID() { counter += 1; return '00000000-0000-4000-8000-' + String(counter).padStart(12, '0'); } },
    document: { getElementById() { return null; } },
    escapeChatHtml: (s) => String(s), saveCurrentChatDraft() {}, restoreConversation() {},
    closeMargLibrary() { calls.push('library-closed'); }, focusComposer() { calls.push('focus'); },
    switchTab(tab) { calls.push('tab:' + tab); ctx.currentTab = tab; },
    activeGeneratedExercise: null, lastFailedOutgoingMessage: null, console
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  ctx.margThreadOwner = 'u1';
  ctx.margChatThreads = [{ id: 'legacy', title: 'CAT conversation' }];
  ctx.margActiveThreadId = 'legacy';
  return { ctx, calls };
}

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }

check('NC1 New chat from Home opens the chat screen and the new chat, not just stores it', () => {
  const { ctx, calls } = makeEnv();
  assert.equal(ctx.currentTab, 'home');
  const ok = ctx.createQuickTopicChat();
  assert.equal(ok, true);
  assert.ok(calls.includes('tab:chat'), 'must switch to the chat screen');
  assert.equal(ctx.margChatThreads.length, 2);
  assert.equal(ctx.margActiveThreadId, ctx.margChatThreads[1].id);
  assert.ok(calls.includes('focus') && calls.includes('library-closed'));
});

check('NC2 pressing New chat again while the new chat is still empty reuses it', () => {
  const { ctx } = makeEnv();
  ctx.createQuickTopicChat();
  ctx.createQuickTopicChat();
  ctx.createQuickTopicChat();
  assert.equal(ctx.margChatThreads.length, 2, 'no stack of blank chats');
});

check('NC3 once the new chat has a message, the next New chat is a fresh numbered chat', () => {
  const { ctx } = makeEnv();
  ctx.createQuickTopicChat();
  ctx.conversationHistory.push({ role: 'user', content: 'hello' });
  ctx.createQuickTopicChat();
  assert.equal(ctx.margChatThreads.length, 3);
  assert.equal(ctx.margChatThreads[2].title, 'New chat 2');
  assert.equal(ctx.conversationHistory.length, 0);
});

check('NC4 while a reply is being written New chat does nothing and does not move the student', () => {
  const { ctx, calls } = makeEnv();
  ctx.isLoading = true;
  assert.equal(ctx.createQuickTopicChat(), false);
  assert.equal(ctx.margChatThreads.length, 1);
  assert.ok(!calls.includes('tab:chat'));
});

check('NC5 opening an earlier chat from the sidebar also closes the Photos/Files panel and shows the chat screen', () => {
  const { ctx, calls } = makeEnv();
  ctx.closeAppMenu = () => {};
  ctx.createQuickTopicChat();
  ctx.conversationHistory.push({ role: 'user', content: 'x' });
  const first = ctx.margChatThreads[0].id;
  calls.length = 0;
  ctx.openTopicChatFromSidebar(first);
  assert.ok(calls.includes('library-closed'));
  assert.ok(calls.includes('tab:chat'));
  assert.equal(ctx.margActiveThreadId, first);
});

console.log('RESULT ' + checks + ' new-chat checks passed (VM with stubs; no real browser)');
