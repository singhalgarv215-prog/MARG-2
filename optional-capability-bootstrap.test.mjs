import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const bootstrapSource = fs.readFileSync(path.join(root, 'landing-bootstrap.js'), 'utf8');
const appSource = fs.readFileSync(path.join(root, 'marg-app.js'), 'utf8');
const workerSource = fs.readFileSync(path.join(root, 'cloudflare-worker.js'), 'utf8');
const artifact = JSON.parse(fs.readFileSync(path.join(root, 'frontend-artifact.json'), 'utf8'));

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('PASS ' + name);
  } catch (error) {
    failed += 1;
    console.error('FAIL ' + name + '\n' + (error && error.stack || error));
  }
}

function storage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
}

function capabilityName(src) {
  if (src.includes('/marg-model-router.js')) return 'model-router';
  if (src.includes('/marg-tools.js')) return 'tools';
  if (src.includes('/marg-pilot.js')) return 'pilot';
  if (src.includes('/marg-thread-context.js')) return 'thread-context';
  if (src.includes('/marg-intelligence.js')) return 'intelligence';
  if (src.includes('/marg-vision.js')) return 'vision';
  if (src.includes('/marg-app.js')) return 'app';
  return 'unknown';
}

async function boot({ fail = [], delays = {} } = {}) {
  const events = [];
  const warnings = [];
  const counters = { routes:0, executions:0, pilotEvents:0, appInitializers:0 };
  const loading = { style:{} };
  const landing = { style:{} };
  const nodes = { 'loading-screen':loading, 'landing-page':landing };
  let sandbox;

  const document = {
    readyState:'loading',
    documentElement:{ classList:{ add() {} } },
    getElementById(id) { return nodes[id] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    createElement(tag) {
      return { tagName:String(tag || '').toUpperCase(), src:'', async:false, onload:null, onerror:null };
    },
    body:{
      appendChild(script) {
        const name = capabilityName(String(script.src || ''));
        events.push('requested:' + name + ':' + (script.async === true ? 'async' : 'ordered'));
        setTimeout(() => {
          if (fail.includes(name)) {
            events.push('failed:' + name);
            script.onerror(new Error('private-token-and-stack-must-not-be-logged'));
            return;
          }
          if (name === 'model-router') {
            sandbox.MargModelRouter = {
              requirements() { return { lane:'balanced' }; },
              route() { counters.routes += 1; }
            };
          } else if (name === 'tools') {
            sandbox.MargTools = {
              planForTurn() { return { allowed:[], blocked:[] }; },
              execute() { counters.executions += 1; }
            };
          } else if (name === 'pilot') {
            sandbox.MargPilot = { event() { counters.pilotEvents += 1; } };
          } else if (name === 'app') {
            sandbox.__MARG_AUTH_APP_INIT__ = function() {
              counters.appInitializers += 1;
              events.push('app:initialized');
            };
          }
          events.push('loaded:' + name);
          script.onload();
        }, Number(delays[name] || 0));
        return script;
      }
    }
  };

  sandbox = {
    console:{
      warn(message) { warnings.push(String(message)); },
      error() {}, log() {}
    },
    document,
    location:{ hostname:'127.0.0.1', pathname:'/', search:'', hash:'', href:'http://127.0.0.1/' },
    localStorage:storage(),
    sessionStorage:storage(),
    crypto:{ randomUUID() { return '00000000-0000-4000-8000-000000000000'; } },
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    Math,
    URL,
    URLSearchParams,
    addEventListener() {},
    scrollTo() {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(bootstrapSource, sandbox, { filename:'landing-bootstrap.js' });

  await sandbox.loadAuthenticatedMargApp();
  const maximumDelay = Math.max(0, ...Object.values(delays).map(Number));
  await new Promise((resolve) => setTimeout(resolve, maximumDelay + 10));
  return { sandbox, events, warnings, counters };
}

for (const capability of ['model-router', 'tools', 'pilot']) {
  await test(capability + ' failure does not block authenticated application startup', async () => {
    const result = await boot({ fail:[capability] });
    assert.equal(result.counters.appInitializers, 1);
    assert.ok(result.events.includes('failed:' + capability));
  });
}

await test('all three optional capability failures do not block the application', async () => {
  const result = await boot({ fail:['model-router', 'tools', 'pilot'] });
  assert.equal(result.counters.appInitializers, 1);
  assert.equal(result.sandbox.MargModelRouter, undefined);
  assert.equal(result.sandbox.MargTools, undefined);
  assert.equal(result.sandbox.MargPilot, undefined);
});

await test('one slow failing module does not prevent the other modules or core app loading', async () => {
  const result = await boot({ fail:['model-router'], delays:{ 'model-router':30, tools:1, pilot:2 } });
  assert.ok(result.sandbox.MargTools);
  assert.ok(result.sandbox.MargPilot);
  assert.equal(result.counters.appInitializers, 1);
  assert.ok(result.events.indexOf('app:initialized') < result.events.indexOf('failed:model-router'));
});

await test('optional scripts are independent async requests while core scripts remain ordered', async () => {
  const result = await boot();
  for (const name of ['model-router', 'tools', 'pilot']) {
    assert.ok(result.events.includes('requested:' + name + ':async'), name);
  }
  for (const name of ['thread-context', 'intelligence', 'vision', 'app']) {
    assert.ok(result.events.includes('requested:' + name + ':ordered'), name);
  }
});

await test('optional failure diagnostics are bounded and contain no underlying error detail', async () => {
  const result = await boot({ fail:['tools'] });
  assert.deepEqual(result.warnings, ['Marg optional capability unavailable: tools.']);
  assert.doesNotMatch(result.warnings.join('\n'), /private-token|stack|marg-tools\.js|https?:/i);
});

await test('bootstrap never activates routing, tool execution or pilot measurement', async () => {
  const result = await boot();
  assert.deepEqual(result.counters, { routes:0, executions:0, pilotEvents:0, appInitializers:1 });
  assert.ok(result.sandbox.MargModelRouter);
  assert.ok(result.sandbox.MargTools);
  assert.ok(result.sandbox.MargPilot);
});

await test('live application treats optional APIs as guarded advisory metadata only', () => {
  assert.match(appSource, /typeof MargModelRouter !== 'undefined'[\s\S]{0,220}MargModelRouter\.requirements/);
  assert.match(appSource, /typeof MargTools !== 'undefined'[\s\S]{0,220}MargTools\.planForTurn/);
  assert.doesNotMatch(appSource, /MargModelRouter\.route\s*\(/);
  assert.doesNotMatch(appSource, /MargTools\.execute\s*\(/);
  assert.doesNotMatch(appSource, /\bMargPilot\s*\./);
  assert.doesNotMatch(workerSource, /\bMargModelRouter\b|\bMargTools\b|\bMargPilot\b/);
});

await test('actual application harness starts with all three optional globals absent', () => {
  const files = [
    'marg-thread-context.js', 'marg-intelligence.js',
    'marg-goals.js', 'marg-goals-write.js', 'marg-goals-home.js', 'marg-goals-share.js', 'marg-goals-life.js',
    'marg-follow-through.js', 'marg-memory.js', 'marg-memory-client.js', 'marg-memory-supabase.js',
    'marg-knowledge.js', 'marg-knowledge-client.js', 'marg-response-verifier.js',
    'chat-topics.js', 'study-context.js', 'question-library.js', 'marg-training.js', 'slash-tools.js',
    'time-mock-blueprints.js', 'cloudflare-worker.js', 'qa-engine.js', 'dilr-engine.js',
    'cat-bank-verification.js', 'marg-vision.js', 'marg-app.js'
  ].join(',');
  const run = spawnSync(process.execPath, ['scripts/run-marg-tests.cjs', 'runConversationEndingTests'], {
    cwd:root,
    encoding:'utf8',
    env:{ ...process.env, MARG_FILES:files }
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /19\/19 runConversationEndingTests/);
});

await test('frontend artifact allowlist retains optional browser files and excludes internal execution assets', () => {
  for (const file of ['marg-model-router.js', 'marg-tools.js', 'marg-pilot.js']) {
    assert.ok(artifact.files.includes(file), file);
    assert.ok(artifact.requiredRuntimeAssets.includes(file), file);
  }
  for (const forbidden of ['cloudflare-worker.js', 'wrangler.jsonc', 'scripts/build-marg-finetuning-dataset.cjs']) {
    assert.equal(artifact.files.includes(forbidden), false, forbidden);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
