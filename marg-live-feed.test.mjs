import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const LiveFeed = require('./marg-live-feed.js');

let checks = 0;
async function check(name, fn) {
  await fn();
  checks += 1;
  console.log('PASS ' + name);
}

function streamResponse(chunks, options = {}) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
      if (!options.earlyClose) controller.close();
      else controller.error(new Error('early close'));
    }
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
}

await check('LF1 split chunks and partial lines produce status updates and one final JSON value', async () => {
  const updates = [];
  const response = streamResponse([
    'event: sta',
    'tus\ndata: {"queries":["current rates"],"sites":[]}\n\n',
    'event: status\ndata: {"queries":[],"sites":[{"title":"RBI <official>","uri":"https://rbi.org.in/page"}]}\n',
    '\nevent: final\ndata: {"candidates":[{"content":{"parts":[{"text":"Answer"}]}}]}\n\n'
  ]);
  const result = await LiveFeed.read(response, { onStatus: (status) => updates.push(status) });
  assert.equal(result.candidates[0].content.parts[0].text, 'Answer');
  assert.deepEqual(updates[0].queries, ['current rates']);
  assert.equal(updates[1].sites[0].title, 'RBI <official>');
});

await check('LF2 malformed status JSON is ignored but malformed final JSON fails closed', async () => {
  const updates = [];
  const good = await LiveFeed.read(streamResponse([
    'event: status\ndata: not-json\n\n',
    'event: final\ndata: {"candidates":[]}\n\n'
  ]), { onStatus: (status) => updates.push(status) });
  assert.deepEqual(good, { candidates: [] });
  assert.equal(updates.length, 0);
  await assert.rejects(
    LiveFeed.read(streamResponse(['event: final\ndata: nope\n\n'])),
    /invalid_final_event/
  );
});

await check('LF3 an early close without a final event is a stream failure', async () => {
  await assert.rejects(
    LiveFeed.read(streamResponse(['event: status\ndata: {"queries":["q"]}\n\n'], { earlyClose: true })),
    /stream_closed_without_final|early close/
  );
});

await check('LF4 request falls back once to the unchanged non-stream request when streaming fails', async () => {
  const bodies = [];
  const fetcher = async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (body.margStream) return streamResponse(['event: error\ndata: {"status":"UPSTREAM_FAILURE"}\n\n']);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'fallback' }] } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  const data = await LiveFeed.request('https://worker.test', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [] })
  }, { fetch: fetcher });
  assert.equal(data.candidates[0].content.parts[0].text, 'fallback');
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].margStream, true);
  assert.equal(Object.hasOwn(bodies[1], 'margStream'), false);
});

await check('LF4a Worker quota and busy refusals are rethrown unchanged without a JSON retry', async () => {
  for (const refusal of [
    Object.assign(new Error('quota'), { name: 'GeminiAPIError', code: 'QUOTA_EXCEEDED', status: 429, signInRequired: true }),
    Object.assign(new Error('busy'), { name: 'GeminiAPIError', code: 'HTTP_429', status: 429 })
  ]) {
    let calls = 0;
    let resets = 0;
    const fetcher = async () => { calls += 1; throw refusal; };
    await assert.rejects(
      LiveFeed.request('https://worker.test', { method: 'POST', body: JSON.stringify({ contents: [] }) }, {
        fetch: fetcher,
        onReset: () => { resets += 1; }
      }),
      (error) => error === refusal
    );
    assert.equal(calls, 1);
    assert.equal(resets, 1);
  }
});

await check('LF4b adult eligibility refusals are rethrown unchanged without a JSON retry', async () => {
  const refusal = Object.assign(new Error('adult confirmation required'), { name: 'MargEligibilityError', code: 'ADULT_CONFIRMATION_REQUIRED', status: 403 });
  let calls = 0;
  const fetcher = async () => { calls += 1; throw refusal; };
  await assert.rejects(
    LiveFeed.request('https://worker.test', { method: 'POST', body: JSON.stringify({ contents: [] }) }, { fetch: fetcher }),
    (error) => error === refusal
  );
  assert.equal(calls, 1);
});

await check('LF4c every explicit stream-protocol failure falls back exactly once', async () => {
  const failures = [
    () => new Response(null, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    () => streamResponse(['event: error\ndata: {"status":"UPSTREAM_FAILURE"}\n\n']),
    () => streamResponse(['event: status\ndata: {"queries":["q"]}\n\n']),
    () => streamResponse(['event: final\ndata: not-json\n\n'])
  ];
  for (const makeFailure of failures) {
    let calls = 0;
    const fetcher = async (_url, init) => {
      calls += 1;
      const body = JSON.parse(init.body);
      if (body.margStream) return makeFailure();
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'fallback' }] } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    };
    const data = await LiveFeed.request('https://worker.test', { method: 'POST', body: JSON.stringify({ contents: [] }) }, { fetch: fetcher });
    assert.equal(data.candidates[0].content.parts[0].text, 'fallback');
    assert.equal(calls, 2);
  }
});

await check('LF4d a network failure before any Worker response falls back once', async () => {
  let calls = 0;
  const fetcher = async (_url, init) => {
    calls += 1;
    if (JSON.parse(init.body).margStream) throw new TypeError('network connection lost');
    return new Response(JSON.stringify({ candidates: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  assert.deepEqual(await LiveFeed.request('https://worker.test', { method: 'POST', body: JSON.stringify({ contents: [] }) }, { fetch: fetcher }), { candidates: [] });
  assert.equal(calls, 2);
});

await check('LF5 status sanitation never invents sites, escapes text and keeps only https links', async () => {
  const status = LiveFeed.sanitizeStatus({
    queries: ['<img src=x>', '<img src=x>'],
    sites: [
      { title: '<script>alert(1)</script>', uri: 'https://safe.example/a' },
      { title: 'HTTP', uri: 'http://unsafe.example' },
      { title: 'JS', uri: 'javascript:alert(1)' }
    ]
  });
  assert.deepEqual(status.queries, ['<img src=x>']);
  assert.equal(status.sites.length, 1);
  const html = LiveFeed.render(status);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /href="https:\/\/safe\.example\/a"/);
  assert.doesNotMatch(html, /<script>|javascript:|http:\/\/unsafe/);
  assert.equal(LiveFeed.render({ queries: [], sites: [] }), '');
});

await check('LF6 the real app wires grounded requests into the live reader and packages its browser asset', async () => {
  const app = readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
  const page = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const artifact = JSON.parse(readFileSync(new URL('./frontend-artifact.json', import.meta.url), 'utf8'));
  assert.match(app, /MargLiveFeed\.request\(/);
  assert.match(app, /if \(options\.webGrounded && window\.MargLiveFeed/);
  assert.match(app, /margLiveFeedStatus/);
  assert.match(page, /<script defer src="\/marg-live-feed\.js\?v=[^"]+"><\/script>/);
  assert.ok(artifact.files.includes('marg-live-feed.js'));
  assert.ok(artifact.requiredRuntimeAssets.includes('marg-live-feed.js'));
});

console.log('RESULT ' + checks + ' live-feed parser, fallback and rendering checks passed (fake streams and fake fetch only)');
