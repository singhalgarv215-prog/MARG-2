// Gemini picture adapter for POST /image. Pure and injectable: it takes the API key, the model name and a fetch
// function as inputs, so it can be tested with a fake and holds no secret of its own. It is a Worker-only file and
// is never shipped to the browser (a test checks this).
//
// Contract (what marg-image-worker.mjs expects from provider.generate):
//   { safety:{ blocked:boolean, reason:string }, mime, data }   data is base64 of the picture
// It throws (so the student is refunded) when Google fails, answers something that is not JSON, or returns no
// picture for a reason that is not a safety refusal. It returns blocked:true only for Google's own safety and
// policy answers. It never puts the prompt, the key or Google's raw reply into an error message.
//
// Request and answer shapes are taken from Google's published Gemini API documentation (read 17 Dec 2026):
// POST /v1beta/models/{model}:generateContent with header x-goog-api-key, generationConfig.responseModalities and
// generationConfig.imageConfig.aspectRatio; the picture comes back in candidates[].content.parts[].inlineData.
// Nobody has yet seen a real answer run through this code.

export const GEMINI_IMAGE_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
export const MODEL_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;
export const ASPECTS = Object.freeze(['1:1', '4:5', '9:16', '16:9']);
export const MAX_REPLY_CHARS = 12 * 1024 * 1024;

// Google's finish and block reasons that mean "refused on purpose", not "something broke".
const SAFETY_FINISH = Object.freeze(['SAFETY', 'IMAGE_SAFETY', 'PROHIBITED_CONTENT', 'IMAGE_PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_RECITATION']);
const SAFETY_BLOCK = Object.freeze(['SAFETY', 'IMAGE_SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST']);

function oneOf(list, value) { return list.indexOf(String(value || '')) !== -1; }
function reasonText(value) { return String(value || '').replace(/[^A-Za-z0-9_ -]/g, '').slice(0, 60); }

export function createGeminiImageProvider(options) {
  const config = options || {};
  const apiKey = String(config.apiKey || '').trim();
  const model = String(config.model || '').trim();
  const doFetch = typeof config.fetch === 'function' ? config.fetch : null;
  if (!apiKey || !MODEL_PATTERN.test(model) || !doFetch) return null;
  const url = GEMINI_IMAGE_BASE + encodeURIComponent(model) + ':generateContent';

  async function generate(input) {
    const prompt = String(input && input.prompt || '').trim();
    const aspect = input && input.aspect;
    if (!prompt) throw new Error('gemini_image_bad_input');
    if (!oneOf(ASPECTS, aspect)) throw new Error('gemini_image_bad_input');
    const response = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect } }
      }),
      signal: input && input.signal
    });
    if (!response || !response.ok) throw new Error('gemini_image_http_' + (response && response.status ? response.status : 'none'));
    let text = '';
    try { text = await response.text(); } catch (_error) { text = ''; }
    if (!text || text.length > MAX_REPLY_CHARS) throw new Error('gemini_image_unreadable');
    let body = null;
    try { body = JSON.parse(text); } catch (_error) { body = null; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('gemini_image_unreadable');

    const feedback = body.promptFeedback && typeof body.promptFeedback === 'object' ? body.promptFeedback : null;
    const blockReason = feedback && feedback.blockReason || body.blockReason || '';
    if (blockReason && String(blockReason) !== 'BLOCK_REASON_UNSPECIFIED') {
      return { safety: { blocked: true, reason: reasonText(blockReason) } };
    }
    const candidate = Array.isArray(body.candidates) && body.candidates.length ? body.candidates[0] : null;
    if (!candidate || typeof candidate !== 'object') throw new Error('gemini_image_no_candidate');
    if (oneOf(SAFETY_FINISH, candidate.finishReason)) return { safety: { blocked: true, reason: reasonText(candidate.finishReason) } };

    const parts = candidate.content && Array.isArray(candidate.content.parts) ? candidate.content.parts : [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (!part || typeof part !== 'object' || part.thought === true) continue;
      const inline = part.inlineData || part.inline_data;
      if (!inline || typeof inline !== 'object' || typeof inline.data !== 'string' || !inline.data) continue;
      const mime = String(inline.mimeType || inline.mime_type || '').toLowerCase();
      return { safety: { blocked: false, reason: '' }, mime, data: inline.data };
    }
    // No picture and no safety answer: IMAGE_OTHER, NO_IMAGE, a text-only reply, an empty reply. Not a success.
    throw new Error('gemini_image_no_picture');
  }

  return { generate };
}

// Used only to document which of Google's answers are treated as a refusal (and so counted) in tests.
export const REFUSAL_REASONS = Object.freeze({ finish: SAFETY_FINISH.slice(), block: SAFETY_BLOCK.slice() });
