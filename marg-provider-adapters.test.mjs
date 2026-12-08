import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Adapters = require('./marg-provider-adapters.js');
const Gateway = require('./marg-model-gateway.js');
const Router = require('./marg-model-router.js');
let passed = 0;
async function check(name, fn) { await fn(); passed += 1; console.log('PASS ' + name); }

const input = { system: 'You are Marg.', messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }, { role: 'user', content: 'Plan my week' }], maxTokens: 512, temperature: 0.4 };

await check('each provider family builds a correct request and never contains a credential', async () => {
  const g = Adapters.buildRequest('gemini', { model: 'gem-1' }, Object.assign({ grounding: true }, input));
  assert.equal(g.url, 'https://generativelanguage.googleapis.com/v1beta/models/gem-1:generateContent');
  assert.equal(g.body.systemInstruction.parts[0].text, 'You are Marg.');
  assert.deepEqual(g.body.contents.map((c) => c.role), ['user', 'model', 'user']);
  assert.equal(g.body.generationConfig.maxOutputTokens, 512);
  assert.deepEqual(g.body.tools, [{ google_search: {} }]);
  assert.equal(g.credentialHeader, 'x-goog-api-key');
  const o = Adapters.buildRequest('openai', { model: 'gpt-x' }, input);
  assert.equal(o.url, 'https://api.openai.com/v1/chat/completions');
  assert.deepEqual(o.body.messages.map((m) => m.role), ['system', 'user', 'assistant', 'user']);
  assert.equal(o.credentialHeader, 'Authorization');
  const a = Adapters.buildRequest('anthropic', { model: 'claude-x' }, input);
  assert.equal(a.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(a.body.system, 'You are Marg.');
  assert.equal(a.body.max_tokens, 512);
  assert.equal(a.headers['anthropic-version'], '2023-06-01');
  assert.equal(a.credentialHeader, 'x-api-key');
  [g, o, a].forEach((req) => assert.doesNotMatch(JSON.stringify(req), /sk-|AIza|Bearer /));
});

await check('unknown families, missing models and non-allowlisted base URLs are refused', async () => {
  assert.throws(() => Adapters.buildRequest('mystery', { model: 'm' }, input), /unsupported_provider/);
  assert.throws(() => Adapters.buildRequest('openai', {}, input), /model_required/);
  assert.throws(() => Adapters.buildRequest('openai', { model: 'm', baseUrl: 'http://evil.example/v1' }, input), /base_url_not_allowed/);
  assert.throws(() => Adapters.buildRequest('openai', { model: 'm', baseUrl: 'https://evil.example/v1' }, input), /base_url_not_allowed/);
  const ok = Adapters.buildRequest('openai', { model: 'm', baseUrl: 'https://proxy.approved.example/v1' }, input, { allowedHosts: ['proxy.approved.example'] });
  assert.equal(ok.url, 'https://proxy.approved.example/v1/chat/completions');
});

await check('responses parse to text and usage for every family', async () => {
  const g = Adapters.parseResponse('gemini', 200, { candidates: [{ content: { parts: [{ text: 'Hello ' }, { text: 'there' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4 } });
  assert.deepEqual([g.ok, g.text, g.usage.inputTokens, g.usage.outputTokens], [true, 'Hello there', 10, 4]);
  const o = Adapters.parseResponse('openai', 200, { choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1 } });
  assert.deepEqual([o.ok, o.text, o.usage.inputTokens], [true, 'Hi', 3]);
  const a = Adapters.parseResponse('anthropic', 200, { content: [{ type: 'text', text: 'Yo' }, { type: 'tool_use', name: 'x' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 2 } });
  assert.deepEqual([a.ok, a.text, a.usage.outputTokens], [true, 'Yo', 2]);
});

await check('failures map to the gateway reasons: transient ones may fall back, safety and auth ones may not', async () => {
  const reason = (family, status, json) => Adapters.parseResponse(family, status, json).reason;
  assert.equal(reason('openai', 429, {}), 'rate_limited');
  assert.equal(reason('gemini', 503, {}), 'provider_unavailable');
  assert.equal(reason('anthropic', 504, {}), 'timeout_before_response');
  assert.equal(reason('openai', 500, {}), 'transient_provider_error');
  assert.equal(reason('openai', 401, {}), 'unauthorized');
  assert.equal(reason('gemini', 200, { promptFeedback: { blockReason: 'SAFETY' } }), 'safety_block');
  assert.equal(reason('gemini', 200, { candidates: [{ finishReason: 'SAFETY' }] }), 'safety_block');
  assert.equal(reason('openai', 200, { choices: [{ message: { content: '' }, finish_reason: 'content_filter' }] }), 'content_policy');
  assert.equal(reason('anthropic', 200, { content: [], stop_reason: 'refusal' }), 'safety_block');
  assert.equal(reason('openai', 200, { choices: [{ message: { content: '' }, finish_reason: 'stop' }] }), 'empty_response');
  assert.equal(reason('openai', 418, {}), 'unknown_error');
});

await check('an adapter raises an error carrying only a reason, never the response body', async () => {
  const adapter = Adapters.makeAdapter('openai', { model: 'gpt-x' }, async () => ({ status: 429, json: { error: { message: 'key sk-SECRET123 exceeded' } } }));
  await assert.rejects(adapter(input, {}), (error) => error.reason === 'rate_limited' && !/SECRET/.test(String(error.message)));
});

await check('adapters plug into the gateway: a rate limit falls back, a safety block does not', async () => {
  const registry = [
    { id: 'gem-1', provider: 'gemini', enabled: true, approved: true, dataPolicyApproved: true, lanes: ['balanced'], capabilities: {}, contextTokens: 100000, outputTokens: 4000, costClass: 1, latencyClass: 1 },
    { id: 'gpt-x', provider: 'openai', enabled: true, approved: true, dataPolicyApproved: true, lanes: ['balanced'], capabilities: {}, contextTokens: 100000, outputTokens: 4000, costClass: 2, latencyClass: 2 }
  ];
  const route = Router.route({ plan: { assistanceLevel: 'Helpful', strategies: ['Direct'] }, request: {}, registry });
  assert.equal(route.ok, true);
  const calls = [];
  const transports = {
    gemini: async () => { calls.push('gemini'); return { status: 429, json: {} }; },
    openai: async () => { calls.push('openai'); return { status: 200, json: { choices: [{ message: { content: 'from openai' }, finish_reason: 'stop' }] } }; }
  };
  const adapters = {};
  registry.forEach((m) => { adapters[m.provider + ':' + m.id] = Adapters.makeAdapter(m.provider, { model: m.id }, transports[m.provider]); });
  const out = await Gateway.execute({ route, request: input, adapters });
  assert.equal(out.ok, true);
  assert.equal(out.result.text, 'from openai');
  const blockedCalls = [];
  const safety = Object.assign({}, adapters, { 'gemini:gem-1': Adapters.makeAdapter('gemini', { model: 'gem-1' }, async () => { blockedCalls.push('g'); return { status: 200, json: { promptFeedback: { blockReason: 'SAFETY' } } }; }), 'openai:gpt-x': async () => { blockedCalls.push('o'); return { text: 'x' }; } });
  const stopped = await Gateway.execute({ route, request: input, adapters: safety });
  assert.equal(stopped.ok, false); assert.equal(stopped.reason, 'safety_block'); assert.deepEqual(blockedCalls, ['g']);
});

await check('the adapters hold no keys, make no network calls themselves and are loaded by no page or Worker', async () => {
  const source = fs.readFileSync(new URL('./marg-provider-adapters.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|process\.env|localStorage/);
  for (const file of ['index.html', 'cloudflare-worker.js', 'marg-app.js']) assert.doesNotMatch(fs.readFileSync(new URL('./' + file, import.meta.url), 'utf8'), /marg-provider-adapters/, file);
});

await check('overloaded (529) maps to a fallback-eligible reason and a path-traversal base URL is refused', async () => {
  assert.equal(Adapters.parseResponse('anthropic', 529, {}).reason, 'provider_unavailable');
  assert.equal(Adapters.parseResponse('openai', 504, {}).reason, 'timeout_before_response');
  const opts = { allowedHosts: ['api.openai.com'] };
  assert.throws(() => Adapters.buildRequest('openai', { model: 'm', baseUrl: 'https://api.openai.com/../../admin' }, input, opts), /base_url_not_allowed/);
  assert.throws(() => Adapters.buildRequest('openai', { model: 'm', baseUrl: 'https://api.openai.com/v1/%2e%2e/admin' }, input, opts), /base_url_not_allowed/);
  assert.equal(Adapters.buildRequest('openai', { model: 'm', baseUrl: 'https://api.openai.com/v1' }, input, opts).url, 'https://api.openai.com/v1/chat/completions');
});

await check('a reply cut off at the token limit is flagged as truncated, not presented as complete', async () => {
  const cut = Adapters.parseResponse('anthropic', 200, { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'Partial answer' }] });
  assert.equal(cut.ok, true); assert.equal(cut.truncated, true);
  assert.equal(Adapters.parseResponse('openai', 200, { choices: [{ finish_reason: 'length', message: { content: 'x' } }] }).truncated, true);
  assert.equal(Adapters.parseResponse('gemini', 200, { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'x' }] } }] }).truncated, true);
  assert.equal(Adapters.parseResponse('anthropic', 200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Full' }] }).truncated, false);
  const adapter = Adapters.makeAdapter('anthropic', { model: 'm' }, async () => ({ status: 200, json: { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'Partial' }] } }));
  assert.equal((await adapter(input, {})).truncated, true);
});

console.log(`RESULT ${passed} provider adapter checks passed`);
