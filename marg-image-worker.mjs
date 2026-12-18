// Server-side logic for POST /image (AI picture generation). Pure and injectable: it holds no secret, calls no
// provider by itself and is NOT loaded by cloudflare-worker.js until the founder wires it in (see
// reviews/images-worker-patch.md). A provider adapter, a daily counter and the image/prompt checks are passed in,
// and the route fails closed (503) when any of them is missing.
//
// What it does, in order: refuse if switched off or not configured; refuse guests; validate the request; refuse
// prompts the pattern filter rejects; take one of the user's daily pictures (UTC day); call the provider with a
// timeout; refuse blocked, wrong-type, oversized or truncated output; return the picture once.
// It never stores or logs the prompt or the picture.

export const IMAGE_LIMITS = Object.freeze({
  promptChars: 600,
  perDay: 5,
  imageBytes: 3 * 1024 * 1024,
  aspects: Object.freeze(['1:1', '4:5', '9:16', '16:9']),
  timeoutMs: 45000,
  reasonChars: 120,
  conversationIdChars: 80
});

const ALLOWED_KEYS = ['prompt', 'aspect', 'conversationId'];
const MIME_OK = { 'image/png': true, 'image/jpeg': true };

function reply(status, body, record) { return { status, body, record }; }
function fail(status, code, message, extra, record) { return reply(status, Object.assign({ ok: false, code, message }, extra || {}), record); }
function logRecord(outcome, extra) { return Object.assign({ event: 'marg_image_request', outcome }, extra || {}); }

export function utcDayKey(ms) { return new Date(ms).toISOString().slice(0, 10); }
export function nextUtcMidnight(ms) { const d = new Date(ms); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString(); }

function cleanReason(value) {
  const text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim();
  return text.slice(0, IMAGE_LIMITS.reasonChars);
}

function decodeBase64(value, maxBytes) {
  const s = String(value == null ? '' : value).replace(/\s+/g, '');
  if (!s || s.length % 4 === 1 || /[^A-Za-z0-9+/=]/.test(s) || s.length > Math.ceil(maxBytes * 4 / 3) + 8) return null;
  try {
    const bin = atob(s); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch (_error) { return null; }
}

export async function handleImageRequest({ payload, caller, env, deps }) {
  const config = env || {};
  const d = deps || {};
  if (String(config.MARG_IMAGE_PAUSED || '').trim() === '1') return fail(503, 'image_paused', 'Picture generation is paused right now.', {}, logRecord('paused'));
  const providerName = String(config.MARG_IMAGE_PROVIDER || '').trim();
  const provider = providerName && d.providers && Object.prototype.hasOwnProperty.call(d.providers, providerName) ? d.providers[providerName] : null;
  if (!provider || typeof provider.generate !== 'function' || !d.quota || typeof d.quota.take !== 'function' || typeof d.quota.refund !== 'function' || typeof d.imageInfo !== 'function' || typeof d.promptProblem !== 'function') {
    return fail(503, 'image_not_configured', 'Picture generation is not switched on yet.', {}, logRecord('not_configured'));
  }
  if (!caller || caller.kind !== 'user' || !caller.subject) return fail(403, 'sign_in_required', 'Sign in to make pictures.', {}, logRecord('guest_refused'));
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return fail(400, 'image_bad_request', 'The request was not understood.', {}, logRecord('bad_request'));
  const extra = Object.keys(payload).filter((key) => ALLOWED_KEYS.indexOf(key) === -1);
  if (extra.length) return fail(400, 'image_bad_request', 'The request had a field that is not allowed.', {}, logRecord('bad_request'));
  const prompt = typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
  if (!prompt) return fail(400, 'image_bad_request', 'Describe the picture you want.', {}, logRecord('bad_request'));
  if (prompt.length > IMAGE_LIMITS.promptChars) return fail(400, 'image_prompt_too_long', 'The description is longer than ' + IMAGE_LIMITS.promptChars + ' characters.', {}, logRecord('bad_request'));
  if (IMAGE_LIMITS.aspects.indexOf(payload.aspect) === -1) return fail(400, 'image_bad_request', 'Choose one of the picture shapes: ' + IMAGE_LIMITS.aspects.join(', ') + '.', {}, logRecord('bad_request'));
  if (payload.conversationId !== undefined && (typeof payload.conversationId !== 'string' || payload.conversationId.length > IMAGE_LIMITS.conversationIdChars)) return fail(400, 'image_bad_request', 'The request was not understood.', {}, logRecord('bad_request'));
  let problem = null;
  try { problem = d.promptProblem(prompt); } catch (_error) { return fail(503, 'image_not_configured', 'Picture generation is not switched on yet.', {}, logRecord('not_configured')); }
  if (problem) return fail(422, problem.code || 'image_prompt_refused', 'This description was not accepted because ' + (problem.detail || 'it breaks the picture rules') + '.', {}, logRecord('prompt_refused'));

  const now = typeof d.now === 'function' ? d.now() : Date.now();
  const limit = IMAGE_LIMITS.perDay;
  const day = utcDayKey(now);
  let taken = null;
  try { taken = await d.quota.take(String(caller.subject), day, limit); } catch (_error) { taken = null; }
  if (!taken || taken.available === false) return fail(503, 'image_quota_unavailable', 'Marg could not check your daily picture limit, so no picture was made.', {}, logRecord('quota_unavailable'));
  if (!taken.allowed && taken.scope === 'global') return fail(503, 'image_capacity', 'Marg has made all the pictures it can for today. Try again tomorrow. Nothing was counted against you.', {}, logRecord('capacity'));
  if (!taken.allowed) return fail(429, 'image_daily_limit', 'You have used today’s ' + limit + ' pictures. They reset at midnight UTC.', { remaining: 0, limit, resets_at: nextUtcMidnight(now) }, logRecord('daily_limit'));
  const remainingAfter = Math.max(0, Math.min(limit, Number.isFinite(taken.remaining) ? taken.remaining : limit - (Number(taken.used) || 1)));
  // Gives the picture back and says whether it really did: the counter limits how many a student gets back in a day,
  // because a failed call may still have been billed by the provider.
  async function refund() { try { const given = await d.quota.refund(String(caller.subject), day); return !(given && given.refunded === false); } catch (_error) { return false; } }
  const after = (gave) => (gave ? Math.min(limit, remainingAfter + 1) : remainingAfter);
  const tail = (gave) => (gave ? ' It did not count toward your limit.' : ' It counted toward your limit, because several pictures have already failed today.');

  let result; let timer = null; let controller = null;
  try {
    controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = new Promise((_resolve, reject) => { timer = (d.setTimeout || setTimeout)(() => { if (controller) controller.abort(); reject(new Error('image_timeout')); }, IMAGE_LIMITS.timeoutMs); });
    const generating = Promise.resolve(provider.generate({ prompt, aspect: payload.aspect, signal: controller ? controller.signal : undefined }));
    generating.catch(() => {});
    timeout.catch(() => {});
    result = await Promise.race([generating, timeout]);
  } catch (error) {
    const gave = await refund();
    const timedOut = error && error.message === 'image_timeout';
    return fail(timedOut ? 504 : 502, timedOut ? 'image_timeout' : 'image_provider_error', (timedOut ? 'The picture took too long, so it was cancelled.' : 'The picture service failed.') + tail(gave), { remaining: after(gave), limit }, logRecord(timedOut ? 'timeout' : 'provider_error', { provider: providerName }));
  } finally { if (timer != null) (d.clearTimeout || clearTimeout)(timer); }

  const safety = result && typeof result === 'object' && result.safety && typeof result.safety === 'object' ? result.safety : null;
  if (!safety || typeof safety.blocked !== 'boolean') {
    const gave = await refund();
    return fail(502, 'image_bad_output', 'The picture service gave an answer Marg could not check, so it was not used.' + tail(gave), { remaining: after(gave), limit }, logRecord('bad_output', { provider: providerName }));
  }
  if (safety.blocked) {
    return fail(422, 'image_blocked', 'The picture service would not make this picture. Try describing something different.', { safety: { blocked: true, reason: cleanReason(safety.reason) }, remaining: remainingAfter, limit }, logRecord('blocked', { provider: providerName }));
  }
  const bytes = MIME_OK[result.mime] === true ? decodeBase64(result.data, IMAGE_LIMITS.imageBytes) : null;
  let info = null;
  try { info = bytes && bytes.length <= IMAGE_LIMITS.imageBytes ? d.imageInfo(bytes) : null; } catch (_error) { info = null; }
  if (!info || info.mime !== result.mime) {
    const gave = await refund();
    return fail(502, 'image_bad_output', 'The picture service returned something that does not look like a PNG or JPEG picture within ' + Math.floor(IMAGE_LIMITS.imageBytes / 1048576) + ' MB, so it was not used.' + tail(gave), { remaining: after(gave), limit }, logRecord('bad_output', { provider: providerName }));
  }
  const seed = Number.isSafeInteger(result.seed) ? result.seed : undefined;
  const body = { ok: true, mime: result.mime, data: String(result.data).replace(/\s+/g, ''), label: 'AI-generated', safety: { blocked: false, reason: '' }, remaining: remainingAfter, limit };
  if (seed !== undefined) body.seed = seed;
  return reply(200, body, logRecord('ok', { provider: providerName, bytes: bytes.length, width: info.width, height: info.height }));
}
