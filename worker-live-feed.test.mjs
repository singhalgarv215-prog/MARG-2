import assert from 'node:assert/strict';
import worker, { UsageLedger } from './cloudflare-worker.js';
import { createMemoryUsageLedger } from './worker-ledger-memory.mjs';

const originalFetch = globalThis.fetch;
const originalLog = console.log;
const logs = [];
console.log = (...args) => logs.push(args.map(String).join(' '));
let providerCalls = 0;
let streamMode = 'ok';

const usage = { promptTokenCount: 7, candidatesTokenCount: 5, thoughtsTokenCount: 0, totalTokenCount: 12, cachedContentTokenCount: 0 };
const finalChunk = {
  candidates: [{
    content: { parts: [{ text: 'Grounded answer' }] },
    finishReason: 'STOP',
    groundingMetadata: {
      webSearchQueries: ['official current rule'],
      groundingChunks: [{ web: { title: 'Official <source>', uri: 'https://official.example/rule' } }]
    }
  }],
  usageMetadata: usage
};

function sseResponse(chunks, fail) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
      if (fail) controller.error(new Error('upstream stream failed'));
      else controller.close();
    }
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

globalThis.fetch = async (url, options) => {
  const target = String(url);
  if (target.includes('/auth/v1/user')) {
    const auth = options && options.headers && options.headers.Authorization;
    return new Response(JSON.stringify(auth === 'Bearer good-token' ? { id: 'user-1' } : { message: 'invalid' }), {
      status: auth === 'Bearer good-token' ? 200 : 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  if (target.includes(':streamGenerateContent')) {
    providerCalls += 1;
    if (streamMode === 'throw') throw new Error('upstream unavailable');
    if (streamMode === 'early-error') return sseResponse([
      'data: ' + JSON.stringify({ candidates: [{ groundingMetadata: finalChunk.candidates[0].groundingMetadata }] }) + '\n\n'
    ], true);
    return sseResponse([
      'data: ' + JSON.stringify({ candidates: [{ groundingMetadata: finalChunk.candidates[0].groundingMetadata }] }) + '\n\n',
      'data: ' + JSON.stringify(finalChunk) + '\n\n'
    ]);
  }
  if (target.includes(':generateContent')) {
    providerCalls += 1;
    return new Response(JSON.stringify(finalChunk), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  throw new Error('unexpected target ' + target);
};

const allow = { limit: async () => ({ success: true }) };
function makeEnv(extra = {}) {
  const ledger = createMemoryUsageLedger(UsageLedger, { strict: true });
  return Object.assign({
    GEMINI_API_KEY: 'TEST_NOT_REAL',
    MARG_ENVIRONMENT: 'development', MARG_LOCAL_DEVELOPMENT: 'on',
    MARG_SUPABASE_URL: 'https://supabase.test', MARG_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key-not-real',
    MARG_USAGE_LEDGER: { idFromName: (name) => name, get: () => ledger },
    MARG_RATE_LIMITER: allow, MARG_IP_LIMITER: allow,
    MARG_USER_REQUESTS_PER_MINUTE: '1000', MARG_IP_REQUESTS_PER_MINUTE: '1000',
    MARG_GROUNDING_MICROS_PER_REQUEST: '35000', MARG_GROUNDING_MAX_QUERIES_PER_REQUEST: '10'
  }, extra);
}

function trackedLedgerBinding() {
  const ledger = createMemoryUsageLedger(UsageLedger, { strict: true });
  const actions = [];
  return {
    actions,
    binding: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async (request) => {
          actions.push((await request.clone().json()).action);
          return ledger.fetch(request);
        }
      })
    }
  };
}

function waitUntilContext() {
  const promises = [];
  return { promises, waitUntil(promise) { promises.push(Promise.resolve(promise)); } };
}

function payload(stream = true) {
  return {
    contents: [{ role: 'user', parts: [{ text: 'What is the current official rule?' }] }],
    generationConfig: { maxOutputTokens: 1024 },
    margWebGrounding: true,
    ...(stream ? { margStream: true } : {})
  };
}

function post(body, env, extraHeaders = {}, ctx) {
  return worker.fetch(new Request('https://worker.test/', {
    method: 'POST',
    headers: Object.assign({
      'Content-Type': 'application/json', Authorization: 'Bearer good-token',
      'X-Marg-Client-Id': 'client-a', 'CF-Connecting-IP': '203.0.113.20',
      'X-Marg-Idempotency-Key': crypto.randomUUID()
    }, extraHeaders),
    body: JSON.stringify(body)
  }), env, ctx);
}

async function readEvents(response) {
  const text = await response.text();
  return text.split(/\n\n/).filter(Boolean).map((block) => {
    const event = (block.match(/^event:\s*(.+)$/m) || [])[1] || 'message';
    const data = (block.match(/^data:\s*(.+)$/m) || [])[1] || '';
    return { event, data: data ? JSON.parse(data) : null };
  });
}

function requestRecords() {
  return logs.filter((line) => line.includes('marg_worker_request')).map((line) => JSON.parse(line));
}

let checks = 0;
async function check(name, fn) {
  await fn(); checks += 1; originalLog('PASS ' + name);
}

try {
  await check('WS1 opt-in stream emits only real grounding status then a normal final Gemini JSON object', async () => {
    logs.length = 0; providerCalls = 0; streamMode = 'ok';
    const response = await post(payload(true), makeEnv());
    assert.match(response.headers.get('Content-Type') || '', /^text\/event-stream/);
    const events = await readEvents(response);
    assert.ok(events.some((event) => event.event === 'status' && event.data.queries[0] === 'official current rule'));
    const final = events.find((event) => event.event === 'final');
    assert.equal(final.data.candidates[0].content.parts[0].text, 'Grounded answer');
    assert.equal(providerCalls, 1);
  });

  await check('WS2 streaming and non-streaming settle identical usage and grounded-query cost', async () => {
    logs.length = 0; streamMode = 'ok';
    const normal = await post(payload(false), makeEnv()); await normal.json();
    const stream = await post(payload(true), makeEnv()); await stream.text();
    const records = requestRecords();
    assert.equal(records.length, 2);
    assert.equal(records[0].settledTokens, records[1].settledTokens);
    assert.equal(records[0].settledMicros, records[1].settledMicros);
    assert.ok(records[1].settledTokens > 0);
  });

  await check('WS3 upstream stream failure is charged conservatively rather than releasing the reservation', async () => {
    logs.length = 0; streamMode = 'early-error';
    const response = await post(payload(true), makeEnv());
    await response.text().catch(() => '');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const record = requestRecords().at(-1);
    assert.ok(record.settledTokens > 0);
    assert.equal(record.settledTokens, record.reservedTokens);
  });

  await check('WS4 cancelling the browser stream aborts upstream work and settles conservatively', async () => {
    logs.length = 0; streamMode = 'ok';
    const response = await post(payload(true), makeEnv());
    const reader = response.body.getReader();
    await reader.read();
    await reader.cancel('client disconnected');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const record = requestRecords().at(-1);
    assert.ok(record.settledTokens > 0);
  });

  await check('WS5 authentication, distributed rate limit and adult gate reject stream requests before Gemini', async () => {
    let before = providerCalls;
    let response = await post(payload(true), makeEnv(), { Authorization: 'Bearer bad-token' });
    assert.equal(response.status, 401);
    response = await post(payload(true), makeEnv({ MARG_RATE_LIMITER: { limit: async () => ({ success: false }) } }));
    assert.equal(response.status, 429);
    const prod = makeEnv({ MARG_ENVIRONMENT: 'production', MARG_LOCAL_DEVELOPMENT: 'off', MARG_ALLOWED_ORIGINS: 'https://trymarg.com', MARG_GUEST_SIGNING_KEY: 'not-a-real-signing-key' });
    response = await post(payload(true), prod, { Origin: 'https://trymarg.com' });
    assert.equal(response.status, 403);
    assert.equal(providerCalls, before);
  });

  await check('WS6 stream work is registered with waitUntil and cancellation still finishes settlement', async () => {
    logs.length = 0; streamMode = 'ok';
    const tracked = trackedLedgerBinding();
    const ctx = waitUntilContext();
    const response = await post(payload(true), makeEnv({ MARG_USAGE_LEDGER: tracked.binding }), {}, ctx);
    assert.equal(ctx.promises.length, 1);
    const reader = response.body.getReader();
    await reader.read();
    await reader.cancel('simulated client disconnect');
    await ctx.promises[0];
    assert.equal(tracked.actions.filter((action) => action === 'settle').length, 1);
  });

  await check('WS7 a post-settlement failure never settles the same reservation twice', async () => {
    logs.length = 0; streamMode = 'ok';
    const tracked = trackedLedgerBinding();
    const ctx = waitUntilContext();
    const savedLog = console.log;
    console.log = () => { throw new Error('simulated finish failure after settlement'); };
    try {
      const response = await post(payload(true), makeEnv({ MARG_USAGE_LEDGER: tracked.binding }), {}, ctx);
      await response.text().catch(() => '');
      assert.equal(ctx.promises.length, 1);
      await assert.rejects(ctx.promises[0], /simulated finish failure/);
    } finally {
      console.log = savedLog;
    }
    assert.equal(tracked.actions.filter((action) => action === 'settle').length, 1);
  });
} finally {
  globalThis.fetch = originalFetch;
  console.log = originalLog;
}

console.log('RESULT ' + checks + ' Worker live-feed checks passed (fake auth, limiter, ledger and Gemini stream; no network)');
