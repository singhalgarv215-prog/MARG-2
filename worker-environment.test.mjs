import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createMemoryUsageLedger } from './worker-ledger-memory.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(ROOT, 'cloudflare-worker.js'), 'utf8');
const WRANGLER = JSON.parse(readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8'));
const PROTECTION_DOC = readFileSync(join(ROOT, 'worker-cost-protection.md'), 'utf8');
const directory = mkdtempSync(join(tmpdir(), 'marg-worker-environment-'));
const moduleFile = join(directory, 'worker.mjs');
writeFileSync(moduleFile, SOURCE);
const worker = await import(pathToFileURL(moduleFile).href);

const STAGING_ORIGIN = 'https://staging.example.test';
const STAGING_SUPABASE = 'https://staging-project.supabase.test';
const PRODUCTION_SUPABASE = 'https://production-project.supabase.test';
const PUBLISHABLE_KEY = 'test-publishable-key-not-real';
const GOOD_AUTH = 'Bearer environment-test-token';
const ADULT_SIGNING_KEY = 'environment-test-adult-signing-key-not-real';
const allow = { limit:async () => ({ success:true }) };
let failed = 0;
let checks = 0;
let authCalls = [];
let modelCalls = 0;

async function testAdultToken(subject) {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(subject));
  const subjectHash=Array.from(new Uint8Array(digest)).map((byte)=>byte.toString(16).padStart(2,'0')).join('').slice(0,32);
  const unsigned='v1.'+subjectHash+'.'+(Math.floor(Date.now()/1000)+600);
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(ADULT_SIGNING_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('adult-confirmation|'+unsigned)))).map((byte)=>byte.toString(16).padStart(2,'0')).join('');
  return unsigned+'.'+signature;
}
const ADULT_TOKEN = await testAdultToken('user:environment-test-user');

function stubResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers:{ 'Content-Type':'application/json' } });
}

function headerValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  return headers[name] || headers[name.toLowerCase()] || '';
}

globalThis.fetch = async (url, options) => {
  const target = String(url);
  if (target.includes('/auth/v1/user')) {
    authCalls.push({ target, apikey:headerValue(options && options.headers, 'apikey') });
    return headerValue(options && options.headers, 'Authorization') === GOOD_AUTH
      ? stubResponse(200, { id:'environment-test-user' })
      : stubResponse(401, { message:'invalid' });
  }
  if (target.includes(':generateContent')) {
    modelCalls += 1;
    return stubResponse(200, {
      candidates:[{ content:{ parts:[{ text:'ok' }] }, finishReason:'STOP' }],
      usageMetadata:{ promptTokenCount:3, candidatesTokenCount:4, thoughtsTokenCount:1, totalTokenCount:8, cachedContentTokenCount:0 }
    });
  }
  throw new Error('unexpected upstream ' + target);
};

function bindLedger() {
  const ledger = createMemoryUsageLedger(worker.UsageLedger, { strict:true });
  return { idFromName(name) { return name; }, get() { return ledger; } };
}

function stagingEnv(extra) {
  return Object.assign({
    GEMINI_API_KEY:'TEST_NOT_REAL',
    MARG_ENVIRONMENT:'staging',
    MARG_LOCAL_DEVELOPMENT:'off',
    MARG_ALLOWED_ORIGINS:STAGING_ORIGIN,
    MARG_SUPABASE_URL:STAGING_SUPABASE,
    MARG_SUPABASE_PUBLISHABLE_KEY:PUBLISHABLE_KEY,
    MARG_GUEST_SIGNING_KEY:ADULT_SIGNING_KEY,
    MARG_RATE_LIMITER:allow,
    MARG_IP_LIMITER:allow,
    MARG_USAGE_LEDGER:bindLedger(),
    MARG_USER_REQUESTS_PER_MINUTE:'1000',
    MARG_GUEST_REQUESTS_PER_MINUTE:'1000',
    MARG_IP_REQUESTS_PER_MINUTE:'1000',
    MARG_GROUNDING_MICROS_PER_REQUEST:'14000',
    MARG_GROUNDING_MAX_QUERIES_PER_REQUEST:'8'
  }, extra || {});
}

function productionEnv(extra) {
  return Object.assign(stagingEnv(), {
    MARG_ENVIRONMENT:'production',
    MARG_ALLOWED_ORIGINS:'https://trymarg.com,https://www.trymarg.com',
    MARG_SUPABASE_URL:PRODUCTION_SUPABASE
  }, extra || {});
}

function developmentEnv(extra) {
  return Object.assign(stagingEnv(), {
    MARG_ENVIRONMENT:'development',
    MARG_LOCAL_DEVELOPMENT:'on',
    MARG_ALLOWED_ORIGINS:'',
    MARG_SUPABASE_URL:'http://127.0.0.1:54321'
  }, extra || {});
}

function chat() {
  return {
    contents:[{ role:'user', parts:[{ text:'Give me a short answer.' }] }],
    systemInstruction:{ parts:[{ text:'You are Marg.' }] },
    generationConfig:{ maxOutputTokens:1024, thinkingConfig:{ thinkingLevel:'minimal' } }
  };
}

function post(env, headers) {
  return worker.default.fetch(new Request('https://worker.test/', {
    method:'POST',
    headers:Object.assign({
      'Content-Type':'application/json',
      'X-Marg-Client-Id':'environment-test-client',
      'CF-Connecting-IP':'203.0.113.201',
      'Origin':STAGING_ORIGIN,
      'Authorization':GOOD_AUTH,
      'X-Marg-Adult-Confirmed':ADULT_TOKEN
    }, headers || {}),
    body:JSON.stringify(chat())
  }), env);
}

function preflight(env, origin) {
  return worker.default.fetch(new Request('https://worker.test/', {
    method:'OPTIONS',
    headers:{ Origin:origin, 'Access-Control-Request-Method':'POST' }
  }), env);
}

async function check(name, fn) {
  checks += 1;
  try {
    const ok = await fn();
    process.stdout.write((ok ? 'PASS ' : 'FAIL ') + name + '\n');
    if (!ok) failed += 1;
  } catch (error) {
    process.stdout.write('FAIL ' + name + ' ' + (error && error.stack || error) + '\n');
    failed += 1;
  }
}

await check('E1 staging authentication uses only the configured staging Supabase project', async () => {
  authCalls = [];
  modelCalls = 0;
  const response = await post(stagingEnv());
  return response.status === 200 && authCalls.length === 1 &&
    authCalls[0].target === STAGING_SUPABASE + '/auth/v1/user' &&
    authCalls[0].apikey === PUBLISHABLE_KEY &&
    !SOURCE.includes('kduqtrumhveteyjkyltf.supabase.co') && modelCalls === 1;
});

await check('E2 missing or partial Supabase configuration fails closed before auth or model', async () => {
  authCalls = [];
  modelCalls = 0;
  const missingUrl = stagingEnv({ MARG_SUPABASE_URL:'' });
  const missingKey = stagingEnv({ MARG_SUPABASE_PUBLISHABLE_KEY:'' });
  const first = await post(missingUrl);
  const second = await post(missingKey);
  const firstBody = await first.json();
  const secondBody = await second.json();
  return first.status === 503 && second.status === 503 &&
    firstBody.error.status === 'WORKER_CONFIGURATION_UNAVAILABLE' &&
    secondBody.error.status === 'WORKER_CONFIGURATION_UNAVAILABLE' &&
    authCalls.length === 0 && modelCalls === 0;
});

await check('E3 production and staging CORS origins are separated', async () => {
  const stageAllowsStage = await preflight(stagingEnv(), STAGING_ORIGIN);
  const stageRejectsProduction = await preflight(stagingEnv(), 'https://trymarg.com');
  const productionAllowsProduction = await preflight(productionEnv(), 'https://trymarg.com');
  const productionRejectsStage = await preflight(productionEnv(), STAGING_ORIGIN);
  return stageAllowsStage.status === 204 && stageAllowsStage.headers.get('Access-Control-Allow-Origin') === STAGING_ORIGIN &&
    stageRejectsProduction.status === 403 && productionAllowsProduction.status === 204 &&
    productionAllowsProduction.headers.get('Access-Control-Allow-Origin') === 'https://trymarg.com' && productionRejectsStage.status === 403;
});

await check('E4 localhost is rejected outside explicit local-development mode', async () => {
  const production = await preflight(productionEnv(), 'http://localhost:3000');
  const staging = await preflight(stagingEnv(), 'http://127.0.0.1:8080');
  return production.status === 403 && staging.status === 403;
});

await check('E5 a missing distributed limiter fails closed before the model', async () => {
  authCalls = [];
  modelCalls = 0;
  const env = stagingEnv();
  delete env.MARG_RATE_LIMITER;
  const response = await post(env);
  const body = await response.json();
  return response.status === 503 && body.error.status === 'RATE_LIMIT_CONTROL_UNAVAILABLE' && modelCalls === 0;
});

await check('E6 a distributed limiter exception fails closed before the model', async () => {
  authCalls = [];
  modelCalls = 0;
  const response = await post(stagingEnv({ MARG_IP_LIMITER:{ limit:async () => { throw new Error('limiter unavailable'); } } }));
  const body = await response.json();
  return response.status === 503 && body.error.status === 'RATE_LIMIT_CONTROL_UNAVAILABLE' && modelCalls === 0;
});

await check('E7 local-memory fallback works only in explicit local-development mode', async () => {
  authCalls = [];
  modelCalls = 0;
  const development = developmentEnv();
  delete development.MARG_RATE_LIMITER;
  delete development.MARG_IP_LIMITER;
  const local = await post(development, { Origin:'http://localhost:8787' });
  const unsafe = developmentEnv({ MARG_LOCAL_DEVELOPMENT:'off' });
  delete unsafe.MARG_RATE_LIMITER;
  delete unsafe.MARG_IP_LIMITER;
  const blocked = await post(unsafe, { Origin:'http://localhost:8787' });
  const blockedBody = await blocked.json();
  return local.status === 200 && local.headers.get('Access-Control-Allow-Origin') === 'http://localhost:8787' &&
    blocked.status === 503 && blockedBody.error.status === 'WORKER_CONFIGURATION_UNAVAILABLE' && modelCalls === 1;
});

await check('E8 the usage ledger remains mandatory and fails closed', async () => {
  authCalls = [];
  modelCalls = 0;
  const env = stagingEnv();
  delete env.MARG_USAGE_LEDGER;
  const response = await post(env);
  const body = await response.json();
  return response.status === 503 && body.error.status === 'SPENDING_CONTROL_UNAVAILABLE' && modelCalls === 0 &&
    SOURCE.includes('MARG_USAGE_LEDGER') && SOURCE.includes("action:'begin'") && SOURCE.includes("action:'settle'");
});

await check('E9 staging declares isolated auth and Durable Object requirements without invented account IDs', async () => {
  const staging = WRANGLER.env && WRANGLER.env.staging;
  const bindings = staging && staging.durable_objects && staging.durable_objects.bindings || [];
  const migrations = staging && staging.migrations || [];
  const required = staging && staging.secrets && staging.secrets.required || [];
  return WRANGLER.name === 'marg' && staging && staging.vars.MARG_ENVIRONMENT === 'staging' &&
    staging.vars.MARG_LOCAL_DEVELOPMENT === 'off' &&
    !Object.prototype.hasOwnProperty.call(staging.vars, 'MARG_ALLOWED_ORIGINS') &&
    required.includes('MARG_ALLOWED_ORIGINS') && required.includes('MARG_SUPABASE_URL') && required.includes('MARG_SUPABASE_PUBLISHABLE_KEY') &&
    bindings.some((item) => item.name === 'MARG_USAGE_LEDGER' && item.class_name === 'UsageLedger' && !item.script_name) &&
    migrations.some((item) => item.tag === 'marg-usage-ledger-v1' && item.new_sqlite_classes && item.new_sqlite_classes.includes('UsageLedger')) &&
    !WRANGLER.ratelimits && !staging.ratelimits &&
    /positive-integer namespace IDs/.test(PROTECTION_DOC) && /deployment remains blocked by design/.test(PROTECTION_DOC);
});

process.stdout.write((failed === 0 ? 'PASS' : 'FAIL') + ' ' + failed + ' failed of ' + checks + '\n');
process.exit(failed === 0 ? 0 : 1);
