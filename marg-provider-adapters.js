/* Dormant provider adapters for the model gateway. Pure request builders and
 * response parsers: no network calls, no keys, no storage. A server-side
 * transport (the Worker) supplies the credential named in `credentialHeader`
 * and performs the call. Nothing in the page or the Worker loads this file
 * until a second provider has been approved. */
(function (root) {
  'use strict';
  var FAMILIES = {
    gemini:{ base:'https://generativelanguage.googleapis.com/v1beta', credentialHeader:'x-goog-api-key' },
    openai:{ base:'https://api.openai.com/v1', credentialHeader:'Authorization' },
    anthropic:{ base:'https://api.anthropic.com/v1', credentialHeader:'x-api-key' }
  };
  function text(value, max) { return String(value == null ? '' : value).slice(0, max || 20000); }
  function number(value, fallback, min, max) { value = Number(value); return isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback; }
  function baseFor(family, spec, options) {
    var base = FAMILIES[family].base;
    if (spec && spec.baseUrl) {
      if (/\.\.|%2e|%2f|%5c|\\/i.test(String(spec.baseUrl))) throw new Error('base_url_not_allowed');
      var url; try { url = new URL(String(spec.baseUrl)); } catch (_e) { throw new Error('base_url_not_allowed'); }
      var allowed = options && Array.isArray(options.allowedHosts) ? options.allowedHosts : [];
      if (url.protocol !== 'https:' || allowed.indexOf(url.hostname) === -1) throw new Error('base_url_not_allowed');
      base = url.origin + url.pathname.replace(/\/+$/, '');
    }
    return base;
  }
  function cleanMessages(messages) {
    return (Array.isArray(messages) ? messages : []).map(function (m) { return { role:m && m.role === 'assistant' ? 'assistant' : 'user', content:text(m && m.content) }; }).filter(function (m) { return m.content; });
  }
  function buildRequest(family, spec, input, options) {
    if (!FAMILIES[family]) throw new Error('unsupported_provider');
    spec = spec || {}; input = input || {};
    var model = text(spec.model, 120).replace(/[^A-Za-z0-9._:-]/g, ''); if (!model) throw new Error('model_required');
    var base = baseFor(family, spec, options), messages = cleanMessages(input.messages), system = text(input.system), maxTokens = number(input.maxTokens, 1024, 1, 32000), temperature = number(input.temperature, 0.5, 0, 2);
    var headers = { 'Content-Type':'application/json' };
    if (family === 'gemini') {
      var body = { contents:messages.map(function (m) { return { role:m.role === 'assistant' ? 'model' : 'user', parts:[{ text:m.content }] }; }), generationConfig:{ maxOutputTokens:maxTokens, temperature:temperature } };
      if (system) body.systemInstruction = { parts:[{ text:system }] };
      if (input.grounding === true) body.tools = [{ google_search:{} }];
      return { url:base + '/models/' + model + ':generateContent', headers:headers, body:body, credentialHeader:FAMILIES.gemini.credentialHeader };
    }
    if (family === 'openai') {
      var chat = (system ? [{ role:'system', content:system }] : []).concat(messages);
      return { url:base + '/chat/completions', headers:headers, body:{ model:model, messages:chat, max_tokens:maxTokens, temperature:temperature }, credentialHeader:FAMILIES.openai.credentialHeader };
    }
    headers['anthropic-version'] = '2023-06-01';
    var claude = { model:model, max_tokens:maxTokens, temperature:Math.min(1, temperature), messages:messages };
    if (system) claude.system = system;
    return { url:base + '/messages', headers:headers, body:claude, credentialHeader:FAMILIES.anthropic.credentialHeader };
  }
  function failure(reason) { return { ok:false, reason:reason }; }
  function statusReason(status) {
    if (status === 429) return 'rate_limited';
    if (status === 408 || status === 504) return 'timeout_before_response';
    if (status === 502 || status === 503 || status === 529) return 'provider_unavailable';
    if (status === 500) return 'transient_provider_error';
    if (status === 401 || status === 403) return 'unauthorized';
    return 'unknown_error';
  }
  function parseResponse(family, status, json) {
    if (!FAMILIES[family]) return failure('unsupported_provider');
    json = json && typeof json === 'object' ? json : {};
    if (status < 200 || status >= 300) return failure(statusReason(Number(status)));
    var out = '', finish = '', usage = { inputTokens:0, outputTokens:0 };
    if (family === 'gemini') {
      if (json.promptFeedback && json.promptFeedback.blockReason) return failure('safety_block');
      var c = Array.isArray(json.candidates) ? json.candidates[0] : null; finish = c && c.finishReason || '';
      if (/^(SAFETY|BLOCKLIST|PROHIBITED_CONTENT|SPII|RECITATION)$/i.test(finish)) return failure('safety_block');
      out = ((c && c.content && c.content.parts) || []).map(function (p) { return p && p.text || ''; }).join('');
      usage = { inputTokens:Number(json.usageMetadata && json.usageMetadata.promptTokenCount) || 0, outputTokens:Number(json.usageMetadata && json.usageMetadata.candidatesTokenCount) || 0 };
    } else if (family === 'openai') {
      var ch = Array.isArray(json.choices) ? json.choices[0] : null; finish = ch && ch.finish_reason || '';
      if (finish === 'content_filter') return failure('content_policy');
      out = ch && ch.message && typeof ch.message.content === 'string' ? ch.message.content : '';
      usage = { inputTokens:Number(json.usage && json.usage.prompt_tokens) || 0, outputTokens:Number(json.usage && json.usage.completion_tokens) || 0 };
    } else {
      finish = json.stop_reason || '';
      if (finish === 'refusal') return failure('safety_block');
      out = (Array.isArray(json.content) ? json.content : []).filter(function (p) { return p && p.type === 'text'; }).map(function (p) { return p.text || ''; }).join('');
      usage = { inputTokens:Number(json.usage && json.usage.input_tokens) || 0, outputTokens:Number(json.usage && json.usage.output_tokens) || 0 };
    }
    if (!String(out).trim()) return failure('empty_response');
    return { ok:true, text:out, usage:usage, finishReason:finish, truncated:/^(?:MAX_TOKENS|length|max_tokens)$/i.test(finish) };
  }
  // transport(request, { signal }) -> { status, json }. It adds the credential.
  function makeAdapter(family, spec, transport, options) {
    return async function (input, context) {
      var request = buildRequest(family, spec, input, options), reply;
      try { reply = await transport(request, { signal:context && context.signal || null }); }
      catch (_error) { var e = new Error('transport_failed'); e.reason = 'provider_unavailable'; throw e; }
      var parsed = parseResponse(family, Number(reply && reply.status), reply && reply.json);
      if (!parsed.ok) { var err = new Error(parsed.reason); err.reason = parsed.reason; throw err; }
      return { text:parsed.text, usage:parsed.usage, finishReason:parsed.finishReason, truncated:parsed.truncated };
    };
  }
  var api = { families:Object.keys(FAMILIES), buildRequest:buildRequest, parseResponse:parseResponse, makeAdapter:makeAdapter };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MargProviderAdapters = api;
})(typeof window !== 'undefined' ? window : globalThis);
