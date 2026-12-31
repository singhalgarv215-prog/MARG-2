// POST /connect: lets a signed-in person link their own account in another app.
// The app's secret and the person's key never reach the browser. Keys are stored encrypted, in the person's own rows.

export const PROVIDERS = {
  google:{ name:'Google Drive and Calendar', env:'GOOGLE', authorize:'https://accounts.google.com/o/oauth2/v2/auth', token:'https://oauth2.googleapis.com/token',
    scope:'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.events', extra:{ access_type:'offline', prompt:'consent' }, send:'form' },
  notion:{ name:'Notion', env:'NOTION', authorize:'https://api.notion.com/v1/oauth/authorize', token:'https://api.notion.com/v1/oauth/token',
    extra:{ owner:'user' }, send:'json', basic:true },
  todoist:{ name:'Todoist', env:'TODOIST', authorize:'https://app.todoist.com/oauth/authorize', token:'https://api.todoist.com/oauth/access_token',
    scope:'data:read_write', send:'form' },
  trello:{ name:'Trello', env:'TRELLO', authorize:'https://auth.atlassian.com/authorize', token:'https://auth.atlassian.com/oauth/token',
    scope:'read:member:trello read:board:trello offline_access', extra:{ prompt:'consent' }, send:'json', pkce:true },
  slack:{ name:'Slack', env:'SLACK', authorize:'https://slack.com/oauth/v2/authorize', token:'https://slack.com/api/oauth.v2.access',
    scope:'chat:write,channels:read', send:'form' },
  github:{ name:'GitHub', env:'GITHUB', authorize:'https://github.com/login/oauth/authorize', token:'https://github.com/login/oauth/access_token',
    scope:'read:user', send:'form' },
  canva:{ name:'Canva', env:'CANVA', authorize:'https://www.canva.com/api/oauth/authorize', token:'https://api.canva.com/rest/v1/oauth/token',
    scope:'design:meta:read design:content:write', send:'form', basic:true, pkce:true },
  zoom:{ name:'Zoom', env:'ZOOM', authorize:'https://zoom.us/oauth/authorize', token:'https://zoom.us/oauth/token', send:'form', basic:true },
  telegram:{ name:'Telegram' }
};

const STATE_MINUTES = 15;
const bytes = (text) => new TextEncoder().encode(String(text));
const base64url = (data) => btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = (text) => Uint8Array.from(atob(String(text).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', bytes(secret), { name:'HMAC', hash:'SHA-256' }, false, ['sign']);
  return base64url(await crypto.subtle.sign('HMAC', key, bytes(text)));
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function makeState(secret, user, provider) {
  const payload = base64url(bytes(JSON.stringify({ u:user, p:provider, e:Date.now() + STATE_MINUTES * 60000 })));
  return payload + '.' + await sign(secret, 'state:' + payload);
}

// The link only works for the person and app it was made for, for a short time.
async function stateOk(secret, state, user, provider) {
  const [payload, mac] = String(state || '').split('.');
  if (!payload || !mac || !same(mac, await sign(secret, 'state:' + payload))) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(fromBase64url(payload)));
    return data.u === user && data.p === provider && data.e > Date.now();
  } catch (_error) { return false; }
}

const verifierFor = (secret, state) => sign(secret, 'pkce:' + state);

async function seal(secret, user, provider, value) {
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', bytes(secret)), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name:'AES-GCM', iv, additionalData:bytes(user + '|' + provider) }, key, bytes(JSON.stringify(value))));
  const out = new Uint8Array(iv.length + sealed.length);
  out.set(iv); out.set(sealed, iv.length);
  return base64url(out);
}

export async function connectRoute(context) {
  const { env, configuration, caller, body } = context;
  const fetcher = context.fetch || ((...args) => fetch(...args));
  const fail = (status, message) => ({ status, body:{ error:{ message } } });
  const ok = (value) => ({ status:200, body:value });
  if (!caller || caller.kind !== 'user' || !caller.subject) return fail(403, 'Sign in to connect other apps.');

  const user = caller.subject;
  const secret = String(env && env.MARG_CONNECT_KEY || '');
  const configured = (id) => secret.length >= 32 && (id === 'telegram'
    ? !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_USERNAME)
    : !!(env[PROVIDERS[id].env + '_CLIENT_ID'] && env[PROVIDERS[id].env + '_CLIENT_SECRET']));
  const redirect = (id) => String(env.MARG_CONNECT_REDIRECT_BASE || 'https://www.trymarg.com').replace(/\/+$/, '') + '/connect/' + id;

  // The person's own sign-in is passed on, so the database only ever shows them their own rows.
  const table = (query, init) => fetcher(configuration.supabaseUrl + '/rest/v1/marg_connections' + query, Object.assign({}, init, {
    headers:Object.assign({ apikey:configuration.supabasePublishableKey, Authorization:context.request.headers.get('Authorization'), 'Content-Type':'application/json' }, init && init.headers)
  }));
  const save = async (id, value) => (await table('?on_conflict=user_id,provider', {
    method:'POST', headers:{ Prefer:'resolution=merge-duplicates,return=minimal' },
    body:JSON.stringify({ user_id:user, provider:id, token_cipher:await seal(secret, user, id, value), connected_at:new Date().toISOString() })
  })).ok;
  const notReady = 'Connections are not switched on yet.';

  const op = body && body.op, id = String(body && body.provider || '');
  if (op === 'list') {
    const response = await table('?select=provider', { method:'GET' });
    if (!response.ok) return fail(409, notReady);
    const have = new Set((await response.json()).map((row) => row.provider));
    return ok({ apps:Object.keys(PROVIDERS).map((key) => ({ id:key, name:PROVIDERS[key].name, ready:configured(key), connected:have.has(key) })) });
  }
  if (!Object.prototype.hasOwnProperty.call(PROVIDERS, id)) return fail(400, 'Marg does not know that app.');
  const provider = PROVIDERS[id];
  if (op === 'disconnect') {
    const response = await table('?provider=eq.' + id + '&user_id=eq.' + encodeURIComponent(user), { method:'DELETE' });
    return response.ok ? ok({ connected:false }) : fail(409, 'Marg could not disconnect it. Try again.');
  }
  if (!configured(id)) return fail(409, provider.name + ' is not switched on yet.');

  if (id === 'telegram') {
    // A start code made from the person's id, so only their own message can link their chat.
    const window = Math.floor(Date.now() / (STATE_MINUTES * 60000));
    const codeFor = async (slot) => (await sign(secret, 'telegram:' + user + ':' + slot)).slice(0, 32);
    if (op === 'start') return ok({ url:'https://t.me/' + env.TELEGRAM_BOT_USERNAME + '?start=' + await codeFor(window), check:true });
    if (op !== 'check') return fail(400, 'Unknown request.');
    const wanted = [await codeFor(window), await codeFor(window - 1)].map((code) => '/start ' + code);
    const response = await fetcher('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/getUpdates?offset=-100');
    const updates = response.ok ? (await response.json()).result || [] : null;
    if (!updates) return fail(409, 'Telegram could not be reached. Try again.');
    const found = updates.find((u) => u.message && u.message.chat && u.message.chat.type === 'private' && wanted.includes(u.message.text));
    if (!found) return ok({ connected:false });
    return await save(id, { chatId:found.message.chat.id }) ? ok({ connected:true }) : fail(409, notReady);
  }

  if (op === 'start') {
    const state = await makeState(secret, user, id);
    const url = new URL(provider.authorize);
    const params = Object.assign({ client_id:env[provider.env + '_CLIENT_ID'], redirect_uri:redirect(id), response_type:'code', state }, provider.extra);
    if (provider.scope) params.scope = provider.scope;
    if (provider.pkce) {
      params.code_challenge = base64url(await crypto.subtle.digest('SHA-256', bytes(await verifierFor(secret, state))));
      params.code_challenge_method = 'S256';
    }
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return ok({ url:url.href });
  }

  if (op !== 'finish') return fail(400, 'Unknown request.');
  const code = String(body.code || '');
  if (!code || !await stateOk(secret, body.state, user, id)) return fail(400, 'That link has expired. Press Connect again.');
  const form = { grant_type:'authorization_code', code, redirect_uri:redirect(id) };
  const headers = { Accept:'application/json', 'Content-Type':provider.send === 'json' ? 'application/json' : 'application/x-www-form-urlencoded' };
  if (provider.basic) headers.Authorization = 'Basic ' + btoa(env[provider.env + '_CLIENT_ID'] + ':' + env[provider.env + '_CLIENT_SECRET']);
  else { form.client_id = env[provider.env + '_CLIENT_ID']; form.client_secret = env[provider.env + '_CLIENT_SECRET']; }
  if (provider.pkce) form.code_verifier = await verifierFor(secret, body.state);
  let token = null;
  try {
    const response = await fetcher(provider.token, { method:'POST', headers, body:provider.send === 'json' ? JSON.stringify(form) : new URLSearchParams(form).toString() });
    if (response.ok) token = await response.json();
  } catch (_error) {}
  if (!token || token.ok === false || !token.access_token) return fail(409, provider.name + ' did not accept the sign-in. Press Connect again.');
  const kept = { access:token.access_token, refresh:token.refresh_token || '', expiresAt:token.expires_in ? Date.now() + Number(token.expires_in) * 1000 : 0 };
  return await save(id, kept) ? ok({ connected:true }) : fail(409, notReady);
}
