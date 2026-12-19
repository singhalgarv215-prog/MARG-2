import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'frontend-artifact.json'), 'utf8'));
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const output = path.join(root, manifest.outputDirectory);
let passed = 0;

function test(name, fn) {
  try { fn(); passed += 1; console.log('PASS ' + name); }
  catch (error) { console.error('FAIL ' + name + '\n' + (error && error.stack || error)); process.exitCode = 1; }
}

function listFiles(directory) {
  const result = [];
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes:true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else result.push(path.relative(directory, absolute).split(path.sep).join('/'));
    }
  }
  walk(directory);
  return result.sort();
}

const build = spawnSync(process.execPath, ['scripts/build-frontend.cjs'], { cwd:root, encoding:'utf8' });
test('frontend artifact build succeeds', () => {
  assert.equal(build.status, 0, build.stderr || build.stdout);
  assert.match(build.stdout, /Frontend artifact ready:/);
});

const files = fs.existsSync(output) ? listFiles(output) : [];

test('every generated frontend file is byte-identical to its allowlisted source', () => {
  for (const file of files) {
    const source = path.join(root, file), generated = path.join(output, file);
    assert.ok(fs.existsSync(source), 'missing source for ' + file);
    assert.equal(Buffer.compare(fs.readFileSync(source), fs.readFileSync(generated)), 0, file);
  }
});

test('Vercel deploys only the generated dist directory', () => {
  assert.equal(vercel.buildCommand, 'node scripts/build-frontend.cjs');
  assert.equal(vercel.outputDirectory, 'dist');
});

test('server, test, SQL, migration, audit and local files are absent', () => {
  const forbidden = [
    /(^|\/)cloudflare-worker\.js$/i, /(^|\/)wrangler(?:\.|$)/i,
    /\.test\.(?:m?js|cjs|ts)$/i, /(^|\/)scripts(\/|$)/i,
    /(^|\/)supabase(\/|$)/i, /(^|\/)migrations?(\/|$)/i,
    /(^|\/)\.agentic(\/|$)/i, /(^|\/)docs?(\/|$)/i,
    /\.sql$/i, /\.md$/i, /(^|\/)staging-config\.local\.js$/i
  ];
  for (const file of files) assert.equal(forbidden.some((pattern) => pattern.test(file)), false, file);
});

test('all required frontend features and assets are present', () => {
  for (const required of manifest.requiredRuntimeAssets) assert.ok(files.includes(required), required);
  for (const required of ['marg-intelligence.js', 'marg-follow-through.js', 'marg-memory.js', 'marg-memory-client.js', 'marg-memory-supabase.js', 'marg-knowledge.js', 'marg-knowledge-client.js', 'marg-response-verifier.js', 'marg-app.js']) {
    assert.ok(files.includes(required), required);
  }
});

test('every declarative browser asset reference resolves inside the artifact', () => {
  const references = new Set();
  for (const file of files.filter((item) => /\.(?:html?|css|webmanifest)$/i.test(item))) {
    const text = fs.readFileSync(path.join(output, file), 'utf8');
    const patterns = [
      /(?:src|href)\s*=\s*["'](\/[^"'?#]+\.(?:js|css|png|jpg|jpeg|webp|svg|json|webmanifest|html))[?#[^"']]*["']/gi,
      /["']src["']\s*:\s*["'](\/[^"']+\.(?:png|jpg|jpeg|webp|svg))["']/gi
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(text))) references.add(match[1].replace(/^\//, ''));
    }
  }
  for (const reference of references) assert.ok(files.includes(reference), 'missing ' + reference);

  const bank = JSON.parse(fs.readFileSync(path.join(output, 'data/cat-pyq/manifest.json'), 'utf8'));
  for (const paper of bank.papers || []) {
    assert.ok(files.includes('data/cat-pyq/' + paper.asset), 'missing CAT bank asset ' + paper.asset);
  }
});

test('production CSP applies to every path without a host exclusion', () => {
  const route = vercel.routes && vercel.routes[0];
  assert.equal(route.src, '/(.*)');
  assert.equal(route.continue, true);
  assert.equal(Object.hasOwn(route, 'missing'), false);
  assert.equal(Object.hasOwn(route, 'has'), false);
  assert.equal(typeof route.headers?.['Content-Security-Policy'], 'string');
});

test('production CSP contains only the required application origins', () => {
  const csp = vercel.routes[0].headers['Content-Security-Policy'];
  const required = [
    "default-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'",
    'https://kduqtrumhveteyjkyltf.supabase.co', 'wss://kduqtrumhveteyjkyltf.supabase.co',
    'https://marg.singhalgarv215.workers.dev', 'https://fonts.googleapis.com',
    'https://fonts.gstatic.com', 'https://www.googletagmanager.com',
    'https://connect.facebook.net', 'https://api.rss2json.com'
  ];
  for (const value of required) assert.ok(csp.includes(value), value);
  assert.equal(csp.includes('hmgdzkszzuaivyqeeitu.supabase.co'), false);
  assert.equal(/(?:default|script|connect)-src[^;]*\*/.test(csp), false);
});

test('approved production hosts remain explicit and complete', () => {
  const env = fs.readFileSync(path.join(output, 'marg-env.js'), 'utf8');
  for (const host of ['trymarg.com', 'www.trymarg.com', 'marg-five.vercel.app']) assert.ok(env.includes("'" + host + "'"), host);
});

test('every guarded generated HTML page loads marg-env before scripts and production addresses', () => {
  let guarded = 0;
  for (const file of files.filter((item) => /\.html?$/i.test(item))) {
    const source = fs.readFileSync(path.join(output, file), 'utf8');
    if (!/kduqtrumhveteyjkyltf|marg\.singhalgarv215\.workers\.dev|landing-bootstrap\.js|marg-app\.js/.test(source)) continue;
    guarded += 1;
    const guardAt = source.search(/<script[^>]+src=["']\/marg-env\.js\?v=[^"']+["']/i);
    const firstOther = source.search(/<script(?![^>]*marg-env\.js)[^>]*\ssrc=|<script(?![^>]*\ssrc=)(?![^>]*type=["']application\/ld\+json["'])[^>]*>[^<]*(fetch\(|XMLHttpRequest|sendBeacon|WORKER_URL|SUPABASE_URL)/i);
    const firstProduction = source.search(/kduqtrumhveteyjkyltf|marg\.singhalgarv215\.workers\.dev/);
    assert.ok(guardAt >= 0, file + ' missing marg-env guard');
    assert.ok(firstOther < 0 || guardAt < firstOther, file + ' guard loads after an executable script');
    assert.ok(firstProduction < 0 || guardAt < firstProduction, file + ' guard loads after a production address');
  }
  assert.ok(guarded >= 2, 'expected at least two guarded HTML files (the app and the community page; the daily pages were removed), got ' + guarded);
});

test('known server credential material is absent from the artifact', () => {
  const pattern = /-----BEGIN [A-Z ]*PRIVATE KEY-----|SUPABASE_SERVICE_ROLE|GEMINI_API_KEY\s*[:=]|ANTHROPIC_API_KEY\s*[:=]|AWS_SECRET_ACCESS_KEY\s*[:=]/i;
  for (const file of files.filter((item) => /\.(?:html?|css|js|json|xml|webmanifest)$/i.test(item))) {
    assert.equal(pattern.test(fs.readFileSync(path.join(output, file), 'utf8')), false, file);
  }
});

test('every local script that index.html loads is shipped by the build manifest', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const tags = [...html.matchAll(/<script[^>]*\ssrc="\/([^"?#]+\.js)/g)].map((m) => m[1]);
  assert.ok(tags.length > 20, 'expected to find the page scripts');
  const shipped = new Set(manifest.files);
  const missing = tags.filter((t) => !shipped.has(t));
  assert.deepEqual(missing, [], 'scripts loaded by index.html but not shipped: ' + missing.join(', '));
  assert.ok(tags.includes('marg-data.js') && tags.includes('marg-files.js') && tags.includes('marg-image.js'), 'the data, files and image scripts are loaded by the page');
});
test('the scripts changed in the Canvas, data, files and image work carry the new version tags', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const [file, version] of [['marg-extract.js', '20261218-data2'], ['marg-data.js', '20261218-data2'], ['marg-files.js', '20261218-files2'], ['marg-canvas.js', '20261218-canvas5'], ['marg-image.js', '20261218-image3'], ['landing-bootstrap.js', '20261218-general3']]) {
    assert.ok(html.includes('/' + file + '?v=' + version), file + ' must be loaded as v=' + version);
  }
  assert.ok(fs.readFileSync(path.join(root, 'landing-bootstrap.js'), 'utf8').includes("'/marg-app.js?v=20261218-neutral1'"), 'the app bundle must be loaded as v=20261218-neutral1');
});
test('the worker-only image route file is never shipped to the browser', () => {
  assert.ok(!manifest.files.includes('marg-image-worker.mjs') && !(manifest.requiredRuntimeAssets || []).includes('marg-image-worker.mjs'));
});
test('the Gemini picture adapter is Worker-only and is never shipped to the browser', () => {
  assert.ok(!manifest.files.includes('marg-image-gemini.mjs') && !(manifest.requiredRuntimeAssets || []).includes('marg-image-gemini.mjs'));
  assert.ok(!fs.readFileSync(path.join(root, 'index.html'), 'utf8').includes('marg-image-gemini'), 'no page loads the adapter');
  assert.ok(!/GEMINI_API_KEY|x-goog-api-key/.test(fs.readFileSync(path.join(root, 'marg-image.js'), 'utf8')), 'the browser client never mentions the key');
});

if (!process.exitCode) console.log(`PASS ${passed} frontend artifact checks`);
