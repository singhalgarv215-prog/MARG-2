import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Gateway = require('./marg-model-gateway.js');
let passed = 0;
async function check(name, fn) { await fn(); passed += 1; console.log('PASS ' + name); }
const route = { ok:true, status:'routed', primary:{id:'m1', provider:'a'}, fallback:[{id:'m2', provider:'b'}, {id:'m3', provider:'c'}] };
const err = (reason) => { const e = new Error(reason); e.reason = reason; return e; };

await check('Gateway uses the primary model and records no fallback when it succeeds', async () => {
  const calls = [];
  const out = await Gateway.execute({ route, request:{prompt:'hello'}, adapters:{ 'a:m1': async () => { calls.push('m1'); return {text:'ok'}; } } });
  assert.equal(out.ok, true); assert.equal(out.result.text, 'ok'); assert.equal(out.fallbackUsed, false);
  assert.deepEqual(calls, ['m1']); assert.equal(out.trace.length, 1);
});
await check('Gateway falls back only for availability or transient failures', async () => {
  const out = await Gateway.execute({ route, request:{}, adapters:{ 'a:m1': async () => { throw err('rate_limited'); }, 'b:m2': async () => ({text:'from b'}) } });
  assert.equal(out.ok, true); assert.equal(out.fallbackUsed, true); assert.equal(out.model.id, 'm2');
  assert.deepEqual(out.trace.map((t) => t.outcome), ['rate_limited', 'ok']);
});
await check('Gateway never falls back on safety, policy or auth failures', async () => {
  for (const reason of ['safety_block', 'content_policy', 'unauthorized', 'unknown_error']) {
    let secondCalled = false;
    const out = await Gateway.execute({ route, request:{}, adapters:{ 'a:m1': async () => { throw err(reason); }, 'b:m2': async () => { secondCalled = true; return {text:'x'}; } } });
    assert.equal(out.ok, false, reason); assert.equal(secondCalled, false, reason); assert.equal(out.reason, reason);
  }
});
await check('Gateway stops after the attempt limit and does not loop through the whole registry', async () => {
  let n = 0;
  const failing = async () => { n += 1; throw err('provider_unavailable'); };
  const out = await Gateway.execute({ route, request:{}, maxAttempts:2, adapters:{ 'a:m1':failing, 'b:m2':failing, 'c:m3':failing } });
  assert.equal(out.ok, false); assert.equal(n, 2); assert.equal(out.reason, 'attempts_exhausted');
});
await check('Gateway fails closed with no route, a blocked route or a missing adapter, and makes no call', async () => {
  assert.equal((await Gateway.execute({ route:null, request:{}, adapters:{} })).reason, 'no_route');
  assert.equal((await Gateway.execute({ route:{ok:false, status:'blocked'}, request:{}, adapters:{} })).reason, 'no_route');
  const out = await Gateway.execute({ route:{ ok:true, primary:{id:'m1', provider:'a'}, fallback:[] }, request:{}, adapters:{} });
  assert.equal(out.ok, false); assert.equal(out.reason, 'adapter_missing');
});
await check('Gateway treats a hung adapter as a transient timeout and falls back', async () => {
  let watchdog;
  const out = await Promise.race([
    Gateway.execute({ route, request:{}, timeoutMs:20, adapters:{ 'a:m1': () => new Promise(() => {}), 'b:m2': async () => ({text:'from b'}) } }),
    new Promise((resolve) => { watchdog = setTimeout(() => resolve({ ok:false, hung:true, trace:[{}], model:{} }), 1500); })
  ]);
  clearTimeout(watchdog);
  assert.notEqual(out.hung, true, 'a hung adapter must not hang the gateway');
  assert.equal(out.ok, true); assert.equal(out.model.id, 'm2'); assert.equal(out.trace[0].outcome, 'timeout_before_response');
});
await check('Gateway: a missing adapter does not use up the attempt limit, and a timed-out adapter is told to stop', async () => {
  const miss = await Gateway.execute({ route, request:{}, adapters:{ 'b:m2': async () => ({text:'from b'}) } });
  assert.equal(miss.ok, true); assert.equal(miss.model.id, 'm2');
  let aborted = false;
  const out = await Gateway.execute({ route, request:{}, timeoutMs:20, adapters:{ 'a:m1': (request, context) => new Promise(() => { context.signal.addEventListener('abort', () => { aborted = true; }); }), 'b:m2': async () => ({text:'ok'}) } });
  assert.equal(out.ok, true); assert.equal(aborted, true);
});
await check('Gateway trace never contains prompt or response text', async () => {
  const out = await Gateway.execute({ route, request:{prompt:'my secret plan'}, adapters:{ 'a:m1': async () => ({text:'private answer'}) } });
  assert.doesNotMatch(JSON.stringify(out.trace), /secret plan|private answer/);
});
await check('Gateway is dormant: the application and Worker do not load it', async () => {
  const fs = await import('node:fs');
  for (const file of ['index.html', 'cloudflare-worker.js', 'marg-app.js']) assert.doesNotMatch(fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8'), /marg-model-gateway/, file);
});
await check('Gateway applies a default timeout when none is given, and treats an empty adapter result as a failure', async () => {
  const started = Date.now();
  const out = await Gateway.execute({ route, request:{}, adapters:{ 'a:m1': () => new Promise(() => {}), 'b:m2': async () => ({text:'from b'}) }, defaultTimeoutMs: 40 });
  assert.equal(out.ok, true); assert.equal(out.fallbackUsed, true); assert.ok(Date.now() - started < 2000);
  const empty = await Gateway.execute({ route:{ ok:true, status:'routed', primary:{id:'m1', provider:'a'}, fallback:[] }, request:{}, adapters:{ 'a:m1': async () => null } });
  assert.equal(empty.ok, false); assert.equal(empty.reason, 'empty_response');
  assert.match(require('node:fs').readFileSync(new URL('./marg-model-gateway.js', import.meta.url), 'utf8'), /30000/);
});
console.log(`RESULT ${passed} model gateway checks passed`);
