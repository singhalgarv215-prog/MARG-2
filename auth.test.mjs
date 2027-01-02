// Email sign-in, the password pages, Help, the not-found page, name and memory switch.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
let checks = 0;
async function check(name, fn) { await fn(); checks += 1; console.log('PASS ' + name); }

function load(responses) {
  const calls = [];
  const window = { location: { origin: 'https://trymarg.com', hash: '', pathname: '/sign-in' }, MARG_ENV: { name: 'production' } };
  const fetch = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    const r = responses.shift() || { status: 200, body: {} };
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  };
  vm.runInNewContext(read('marg-auth.js'), { window, document: { body: null }, fetch, URLSearchParams, console });
  return { api: window.MargAuth, calls };
}
const session = { access_token: 'aaa', refresh_token: 'bbb', expires_in: 3600 };

await check('A1 signing in hands the session to the app the same way Google does', async () => {
  const { api, calls } = load([{ status: 200, body: session }]);
  const out = await api.signIn(' Person@Example.com ', 'pw-for-test-1');
  assert.match(calls[0].url, /\/auth\/v1\/token\?grant_type=password$/);
  assert.equal(calls[0].body.email, 'person@example.com');
  assert.equal(out.go, '/#access_token=aaa&refresh_token=bbb&expires_in=3600');
});
await check('A2 wrong password and unconfirmed email say so plainly', async () => {
  const a = await load([{ status: 400, body: { error_code: 'invalid_credentials' } }]).api.signIn('a@b.co', 'nope-nope');
  assert.match(a.error, /email or password/i);
  const b = await load([{ status: 400, body: { error_code: 'email_not_confirmed' } }]).api.signIn('a@b.co', 'nope-nope');
  assert.equal(b.unconfirmed, true);
});
await check('A3 sign-up asks for email confirmation and keeps the name', async () => {
  const { api, calls } = load([{ status: 200, body: { id: 'x', email: 'a@b.co' } }]);
  const out = await api.signUp('Asha', 'a@b.co', 'long-enough-1');
  assert.match(calls[0].url, /\/auth\/v1\/signup\?redirect_to=https%3A%2F%2Ftrymarg\.com%2F$/);
  assert.equal(calls[0].body.data.full_name, 'Asha');
  assert.equal(out.verify, 'a@b.co');
});
await check('A4 bad input never reaches the server', async () => {
  const { api, calls } = load([]);
  assert.ok((await api.signUp('Asha', 'not-an-email', 'long-enough-1')).error);
  assert.match((await api.signUp('Asha', 'a@b.co', 'short')).error, /8 characters/);
  assert.ok((await api.signIn('', '')).error);
  assert.equal(calls.length, 0);
});
await check('A5 reset link goes to the reset page and never says whether the account exists', async () => {
  const { api, calls } = load([{ status: 200, body: {} }]);
  const out = await api.forgot('a@b.co');
  assert.match(calls[0].url, /\/auth\/v1\/recover\?redirect_to=https%3A%2F%2Ftrymarg\.com%2Freset-password$/);
  assert.match(out.message, /if an account/i);
});
await check('A6 a new password needs the token from the link', async () => {
  const none = load([]);
  assert.match((await none.api.reset('', 'long-enough-1')).error, /link/i);
  assert.equal(none.calls.length, 0);
  const ok = load([{ status: 200, body: {} }]);
  await ok.api.reset('#access_token=aaa&refresh_token=bbb&expires_in=3600&type=recovery', 'long-enough-1');
  assert.equal(ok.calls[0].method, 'PUT');
  assert.equal(ok.calls[0].headers.Authorization, 'Bearer aaa');
});
await check('A7 a send that fails is reported, not shown as sent', async () => {
  const out = await load([{ status: 429, body: { error_code: 'over_email_send_rate_limit' } }]).api.forgot('a@b.co');
  assert.ok(out.error);
});
await check('A8 every new page has an address, is shipped, and loads no tracking', async () => {
  const vercel = JSON.parse(read('vercel.json'));
  const files = JSON.parse(read('frontend-artifact.json')).files;
  for (const slug of ['sign-in', 'sign-up', 'forgot-password', 'reset-password', 'help']) {
    assert.ok(vercel.routes.some((r) => r.src === '/' + slug && r.dest === '/' + slug + '.html'), slug);
    assert.ok(files.includes(slug + '.html'), slug);
    assert.doesNotMatch(read(slug + '.html'), /googletagmanager|facebook/, slug);
  }
  assert.ok(files.includes('marg-auth.js') && files.includes('404.html'));
});
await check('A9 unknown addresses get the not-found page, chat addresses do not', async () => {
  const routes = JSON.parse(read('vercel.json')).routes;
  const at = routes.findIndex((r) => r.status === 404);
  assert.equal(routes[at].dest, '/404.html');
  assert.ok(at > routes.findIndex((r) => r.handle === 'filesystem') && at === routes.length - 2, 'after real files, before the app');
  const re = new RegExp('^' + routes[at].src + '$');
  for (const p of ['/', '/chat', '/chat/', '/chat/0b9f6c1e-1111-4222-8333-944455556666']) assert.ok(!re.test(p), p);
  for (const p of ['/no-such-page', '/chatter', '/chat/a/b']) assert.ok(re.test(p), p);
});
await check('A10 Settings offers a name box and a memory switch', async () => {
  const html = read('index.html');
  assert.ok(html.includes('id="settings-name"') && html.includes('id="settings-memory-use"'));
  assert.match(read('marg-app.js'), /function margDisplayName\(/);
});
console.log('PASS all checks (' + checks + ')');
