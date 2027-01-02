// The small Marg character inside the app: tap it, say or type something, and it goes to chat.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (f) => fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8');
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('PASS ' + name); }

function load({ draft = '', disabled = false, photos = 0, stored = {} } = {}) {
  const calls = { send: 0, tabs: [] };
  const input = { value: draft, disabled, dispatchEvent() {} };
  const els = { 'user-input': input, 'image-attachment-list': { children: { length: photos } } };
  const window = { sendMessage: () => { calls.send++; }, switchTab: (t) => calls.tabs.push(t) };
  const store = { ...stored };
  vm.runInNewContext(read('marg-pet.js'), {
    window, Event: class {},
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    document: { readyState: 'complete', body: null, getElementById: (id) => els[id] || null },
  });
  return { pet: window.MargPet, input, calls, store };
}

check('P1 a message is put in the chat box and sent once', () => {
  const { pet, input, calls } = load();
  assert.equal(pet.send('  Help me start  ').ok, true);
  assert.equal(input.value, 'Help me start');
  assert.deepEqual(calls, { send: 1, tabs: ['chat'] });
});
check('P2 an unsent draft in the chat box is never overwritten', () => {
  const { pet, input, calls } = load({ draft: 'my half written note' });
  const out = pet.send('hello');
  assert.equal(out.ok, false);
  assert.match(out.message, /unsent/i);
  assert.equal(input.value, 'my half written note');
  assert.equal(calls.send, 0);
});
check('P3 waiting photos are not sent along by accident', () => {
  const { pet, calls } = load({ photos: 1 });
  assert.equal(pet.send('hello').ok, false);
  assert.equal(calls.send, 0);
});
check('P4 empty text or a locked chat box sends nothing and says why', () => {
  for (const [opts, text] of [[{}, '   '], [{ disabled: true }, 'hello']]) {
    const { pet, calls } = load(opts);
    const out = pet.send(text);
    assert.equal(out.ok, false);
    assert.ok(out.message);
    assert.equal(calls.send, 0);
  }
});
check('P5 hiding the pet is remembered and can be undone', () => {
  const a = load();
  assert.equal(a.pet.enabled(), true);
  a.pet.setEnabled(false);
  assert.equal(load({ stored: a.store }).pet.enabled(), false);
  a.pet.setEnabled(true);
  assert.equal(a.pet.enabled(), true);
});
check('P6 the app loads it, ships it, and Settings can bring it back', () => {
  const html = read('index.html');
  assert.match(html, /marg-pet\.js\?v=/);
  assert.match(html, /id="settings-pet"/);
  assert.ok(JSON.parse(read('frontend-artifact.json')).files.includes('marg-pet.js'));
});

console.log('MARG_STANDALONE_RESULT ' + JSON.stringify({ status: 'passed', assertionCount: checks, failedAssertions: 0, skippedAssertions: 0 }));
