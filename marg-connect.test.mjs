// Tests for POST /connect. No app is ever called: fetch is replaced by a fake that records each request.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { connectRoute, PROVIDERS } from './marg-connect.mjs';

let checks = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const count = (fn) => (...args) => { checks += 1; return fn(...args); };
const eq = count(assert.equal), ok = count(assert.ok), match = count(assert.match);

const env = { MARG_CONNECT_KEY:'k'.repeat(64), TELEGRAM_BOT_TOKEN:'bot-token', TELEGRAM_BOT_USERNAME:'MargTestBot' };
for (const id of Object.keys(PROVIDERS)) if (PROVIDERS[id].authorize) { env[PROVIDERS[id].env + '_CLIENT_ID'] = id + '-id'; env[PROVIDERS[id].env + '_CLIENT_SECRET'] = id + '-secret'; }
const configuration = { supabaseUrl:'https://db.example', supabasePublishableKey:'publishable-key-1234' };

function world(extra) {
  const rows = new Map(), calls = [];
  const fetchFake = async (url, init) => {
    init = init || {};
    calls.push({ url:String(url), init });
    const answer = extra && extra(String(url), init);
    if (answer) return answer;
    if (String(url).startsWith('https://db.example/rest/v1/marg_connections')) {
      const auth = init.headers.Authorization, provider = (String(url).match(/provider=eq\.([a-z]+)/) || [])[1];
      if (init.method === 'POST') { const row = JSON.parse(init.body); rows.set(auth + row.provider, row); return new Response(null, { status:201 }); }
      if (init.method === 'DELETE') { rows.delete(auth + provider); return new Response(null, { status:204 }); }
      return Response.json([...rows.entries()].filter(([key]) => key.startsWith(auth)).map(([, row]) => ({ provider:row.provider })));
    }
    return Response.json({ ok:true, access_token:'access-123', refresh_token:'refresh-456', expires_in:3600 });
  };
  const call = async (body, user, environment) => {
    const id = user || 'user-a';
    const request = new Request('https://worker.example/connect', { method:'POST', headers:{ Authorization:'Bearer ' + id } });
    return connectRoute({ request, env:environment || env, configuration, caller:{ kind:id === 'guest' ? 'guest' : 'user', subject:id }, body, fetch:fetchFake });
  };
  return { call, calls, rows };
}

test('C1 only a signed-in person can use connections', async () => {
  eq((await world().call({ op:'list' }, 'guest')).status, 403);
});

test('C2 the list says which apps are ready and connected, and shows no keys', async () => {
  const reply = await world().call({ op:'list' });
  eq(reply.status, 200);
  eq(reply.body.apps.length, 9);
  ok(reply.body.apps.every((app) => app.ready && !app.connected));
  ok(!JSON.stringify(reply.body).includes('secret'));
  const bare = await world().call({ op:'list' }, 'user-a', { MARG_CONNECT_KEY:env.MARG_CONNECT_KEY });
  ok(bare.body.apps.every((app) => !app.ready));
});

test('C3 start sends the person to the app with the registered return address', async () => {
  const hosts = { notion:'api.notion.com', google:'accounts.google.com', todoist:'app.todoist.com', trello:'auth.atlassian.com', slack:'slack.com', github:'github.com', canva:'www.canva.com', zoom:'zoom.us' };
  for (const [id, host] of Object.entries(hosts)) {
    const url = new URL((await world().call({ op:'start', provider:id })).body.url);
    eq(url.host, host, id);
    eq(url.searchParams.get('redirect_uri'), 'https://www.trymarg.com/connect/' + id);
    eq(url.searchParams.get('client_id'), id + '-id');
    ok(url.searchParams.get('state').length > 40);
    ok(!url.href.includes(id + '-secret'));
  }
  const canva = new URL((await world().call({ op:'start', provider:'canva' })).body.url);
  eq(canva.searchParams.get('code_challenge_method'), 'S256');
  const google = new URL((await world().call({ op:'start', provider:'google' })).body.url);
  eq(google.searchParams.get('access_type'), 'offline');
  ok(!google.searchParams.get('scope').includes('gmail'));
});

test('C4 finish stores the key encrypted and never returns it', async () => {
  const w = world();
  const state = new URL((await w.call({ op:'start', provider:'notion' })).body.url).searchParams.get('state');
  const done = await w.call({ op:'finish', provider:'notion', code:'abc', state });
  eq(done.status, 200);
  eq(done.body.connected, true);
  const stored = JSON.stringify([...w.rows.values()]);
  ok(stored.includes('token_cipher'));
  ok(!stored.includes('access-123') && !stored.includes('refresh-456'));
  ok(!JSON.stringify(done.body).includes('access-123'));
  const list = await w.call({ op:'list' });
  eq(list.body.apps.find((app) => app.id === 'notion').connected, true);
  eq((await w.call({ op:'list' }, 'user-b')).body.apps.find((app) => app.id === 'notion').connected, false);
});

test('C5 another person’s link, a changed link, another app’s link and an old link are refused', async () => {
  const w = world();
  const state = new URL((await w.call({ op:'start', provider:'github' })).body.url).searchParams.get('state');
  for (const [body, user] of [[{ provider:'github', state }, 'user-b'], [{ provider:'github', state:state.slice(0, -2) + '00' }], [{ provider:'slack', state }]]) {
    eq((await w.call(Object.assign({ op:'finish', code:'abc' }, body), user)).status, 400);
  }
  const realNow = Date.now;
  Date.now = () => realNow() + 16 * 60 * 1000;
  try { eq((await w.call({ op:'finish', provider:'github', code:'abc', state })).status, 400); } finally { Date.now = realNow; }
  eq(w.rows.size, 0);
  ok(!w.calls.some((c) => c.url.includes('access_token')));
});

test('C6 each app gets the key exchange in the shape it expects', async () => {
  for (const [id, type, basic] of [['notion', 'json', true], ['trello', 'json', false], ['zoom', 'form', true], ['canva', 'form', true], ['google', 'form', false]]) {
    const w = world();
    const state = new URL((await w.call({ op:'start', provider:id })).body.url).searchParams.get('state');
    await w.call({ op:'finish', provider:id, code:'abc', state });
    const sent = w.calls.find((c) => c.url === PROVIDERS[id].token);
    eq(sent.init.headers['Content-Type'], type === 'json' ? 'application/json' : 'application/x-www-form-urlencoded', id);
    eq(/^Basic /.test(sent.init.headers.Authorization || ''), basic, id);
    eq(sent.init.body.includes(id + '-secret'), !basic, id);
    if (PROVIDERS[id].pkce) match(sent.init.body, /code_verifier/);
  }
});

test('C7 an app that refuses the code stores nothing', async () => {
  const w = world((url) => url === PROVIDERS.slack.token ? Response.json({ ok:false, error:'invalid_code' }) : null);
  const state = new URL((await w.call({ op:'start', provider:'slack' })).body.url).searchParams.get('state');
  eq((await w.call({ op:'finish', provider:'slack', code:'abc', state })).status, 409);
  eq(w.rows.size, 0);
});

test('C8 disconnect removes the stored key', async () => {
  const w = world();
  const state = new URL((await w.call({ op:'start', provider:'todoist' })).body.url).searchParams.get('state');
  await w.call({ op:'finish', provider:'todoist', code:'abc', state });
  eq((await w.call({ op:'disconnect', provider:'todoist' })).status, 200);
  eq(w.rows.size, 0);
  eq((await w.call({ op:'disconnect', provider:'nothing' })).status, 400);
});

test('C9 Telegram connects only when this person’s own start code reaches the bot', async () => {
  let text = '';
  const w = world((url) => url.startsWith('https://api.telegram.org/') ? Response.json({ ok:true, result:[{ message:{ text, chat:{ id:42, type:'private' } } }] }) : null);
  const url = new URL((await w.call({ op:'start', provider:'telegram' })).body.url);
  eq(url.host + url.pathname, 't.me/MargTestBot');
  const code = url.searchParams.get('start');
  match(code, /^[A-Za-z0-9_-]{20,64}$/);
  text = '/start ' + code;
  eq((await w.call({ op:'check', provider:'telegram' }, 'user-b')).body.connected, false);
  eq(w.rows.size, 0);
  eq((await w.call({ op:'check', provider:'telegram' })).body.connected, true);
  eq(w.rows.size, 1);
});

test('C10 a missing database table or server key is reported plainly', async () => {
  const w = world((url) => url.includes('marg_connections') ? new Response('{}', { status:404 }) : null);
  eq((await w.call({ op:'list' })).status, 409);
  eq((await world().call({ op:'start', provider:'notion' }, 'user-a', {})).status, 409);
});

const page = (name) => fs.readFileSync(new URL('./' + name, import.meta.url), 'utf8');
test('C11 the return link is taken off the address and finished after sign-in', async () => {
  const saved = new Map(), replaced = [];
  const box = { location:{ pathname:'/connect/notion', search:'?code=abc&state=xyz' }, URLSearchParams,
    sessionStorage:{ setItem:(k, v) => saved.set(k, v), getItem:(k) => saved.get(k) || null, removeItem:(k) => saved.delete(k) },
    localStorage:{ getItem:() => null }, history:{ replaceState:(a, b, url) => replaced.push(url) }, setTimeout:() => 0 };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(page('marg-extras.js'), box);
  eq(replaced[0], '/');
  eq(JSON.stringify(box.MargExtras.takeReturn()), JSON.stringify({ provider:'notion', code:'abc', state:'xyz' }));
  eq(box.MargExtras.takeReturn(), null);
  const html = box.MargExtras.appList([{ id:'notion', name:'Notion', ready:true, connected:false }, { id:'zoom', name:'<b>Zoom', ready:true, connected:true }, { id:'slack', name:'Slack', ready:false, connected:false }]);
  match(html, /data-connect="notion"/);
  match(html, /data-disconnect="zoom"/);
  match(html, /Not switched on yet/);
  ok(!html.includes('<b>Zoom'));
});

test('C12 Settings, the server, the database step and the privacy page are wired up', async () => {
  match(page('index.html'), /closeMargSettings\(\);MargExtras\.connections\(\)/);
  match(page('cloudflare-worker.js'), /requestPath === '\/connect'/);
  const sql = page('supabase/migrations/20261231000200_marg_connections.sql');
  match(sql, /enable row level security/i);
  match(sql, /auth\.uid\(\)/);
  match(sql, /references auth\.users[^,]*on delete cascade/i);
  match(sql, /revoke all[^;]*anon/i);
  match(page('privacy.html'), /connect another app/i);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('PASS ' + name); } catch (error) { failed += 1; console.log('FAIL ' + name + ' — ' + error.message.split('\n')[0]); }
}
if (failed) process.exit(1);
console.log('MARG_STANDALONE_RESULT ' + JSON.stringify({ version:1, status:'passed', assertionCount:checks, failedAssertions:0, skippedAssertions:0 }));
