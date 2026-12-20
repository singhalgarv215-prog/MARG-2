// Session-helper checks (marg-session.js). The daily RC, DILR and QA pages this file once also covered were removed
// when Marg became goal-neutral, and their page and Worker checks went with them.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';


const root = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const MargSession = require('./marg-session.js');
const sessionSource = fs.readFileSync(path.join(root, 'marg-session.js'), 'utf8');

const checks = [];
function check(name, passed) {
  checks.push([name, !!passed]);
  console.log((passed ? 'PASS' : 'FAIL') + ' — ' + name);
}

const QA_NOTE = 'Today\u2019s generated draft did not pass Marg\u2019s checks, so two hand-checked questions opened instead.';
const RC_NOTE = 'Today\u2019s generated draft did not pass Marg\u2019s checks, so this hand-checked RC opened instead.';
const WORKER_URL = 'https://marg.singhalgarv215.workers.dev/';

function makeJwt(expSeconds) {
  const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ exp: expSeconds })).toString('base64url');
  return header + '.' + body + '.sig';
}

async function runUnit() {
  const now = 1_700_000_000_000;
  const store = function(token, expiry) {
    return { getItem(key) { if (key === 'marg_token') return token; if (key === 'marg_token_expiry') return expiry; return null; }, setItem() { throw new Error('write'); }, removeItem() { throw new Error('write'); } };
  };
  check('U1 no token -> signed_out', MargSession.getMargAccessToken(store(null, null), now).reason === 'signed_out' && MargSession.getMargAccessToken(store('', null), now).reason === 'signed_out');
  const future = MargSession.getMargAccessToken(store('token-abc', String(now + 120000)), now);
  check('U2 stored future expiry -> ok', future.reason === 'ok' && future.token === 'token-abc');
  check('U3 stored past expiry -> expired', MargSession.getMargAccessToken(store('token-abc', String(now - 1000)), now).reason === 'expired');
  check('U4 expiry inside 60s margin -> expired', MargSession.getMargAccessToken(store('token-abc', String(now + 30000)), now).reason === 'expired');
  check('U5 JWT exp in the past -> expired', MargSession.getMargAccessToken(store(makeJwt(Math.floor(now / 1000) - 120), null), now).reason === 'expired');
  const jwtOk = MargSession.getMargAccessToken(store(makeJwt(Math.floor(now / 1000) + 3600), null), now);
  check('U6 JWT exp in the future -> ok', jwtOk.reason === 'ok' && jwtOk.token.split('.').length === 3);
  check('U7 malformed JWT -> ok', MargSession.getMargAccessToken(store('not-a-jwt', ''), now).reason === 'ok' && MargSession.getMargAccessToken(store('a.@@@.c', null), now).reason === 'ok');
  check('U8 storage read throws -> signed_out', MargSession.getMargAccessToken({ getItem() { throw new Error('blocked'); } }, now).reason === 'signed_out');
  let fetches = 0;
  let writes = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = function() { fetches += 1; throw new Error('network'); };
  const spy = {
    getItem() { return 'token-abc'; },
    setItem() { writes += 1; },
    removeItem() { writes += 1; }
  };
  MargSession.getMargAccessToken(spy, now);
  globalThis.fetch = originalFetch;
  check('U9 module does not call fetch or storage writes', fetches === 0 && writes === 0);
  const banned = ['setItem', 'removeItem', 'fetch', 'XMLHttpRequest', 'marg_refresh_token'];
  check('U10 marg-session.js has no forbidden tokens', banned.every(function(token) { return !sessionSource.includes(token); }));
}

await runUnit();
const failed = checks.filter(function(item) { return !item[1]; }).length;
console.log((checks.length - failed) + '/' + checks.length + ' session helper checks passed.');
process.exit(failed ? 1 : 0);
