'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const manifestPath = path.join(root, 'frontend-artifact.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const output = path.resolve(root, manifest.outputDirectory || 'dist');
const included = new Set();

const forbiddenPathPatterns = [
  /(^|\/)cloudflare-worker\.js$/i,
  /(^|\/)wrangler(?:\.[^/]+)?$/i,
  /(^|\/)[^/]*\.test\.(?:m?js|cjs|ts)$/i,
  /(^|\/)tests?(\/|$)/i,
  /(^|\/)scripts(\/|$)/i,
  /(^|\/)supabase(\/|$)/i,
  /(^|\/)migrations?(\/|$)/i,
  /(^|\/)\.agentic(\/|$)/i,
  /(^|\/)\.cursor(\/|$)/i,
  /(^|\/)docs?(\/|$)/i,
  /\.sql$/i,
  /\.md$/i,
  /(^|\/)staging-config\.local\.js$/i,
  /(^|\/)worker-(?:cost-protection|ledger-memory)\./i,
  /(^|\/)marg-memory-migration-draft\.js$/i
];

const secretValuePatterns = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bSUPABASE_SERVICE_ROLE(?:_KEY)?\b/i,
  /\b(?:GEMINI|ANTHROPIC|BEDROCK)_API_KEY\s*[:=]\s*['"][^'"]+['"]/i,
  /\bAWS_SECRET_ACCESS_KEY\s*[:=]\s*['"][^'"]+['"]/i
];

function relativeSafe(value) {
  const normalized = path.posix.normalize(String(value || '').replace(/\\/g, '/'));
  if (!normalized || normalized === '.' || normalized.startsWith('../') || path.isAbsolute(normalized)) {
    throw new Error('Unsafe frontend artifact path: ' + value);
  }
  return normalized;
}

function ensurePublishable(relative) {
  if (forbiddenPathPatterns.some((pattern) => pattern.test(relative))) {
    throw new Error('Forbidden file entered the frontend allowlist: ' + relative);
  }
}

function addFile(relative) {
  const safe = relativeSafe(relative);
  ensurePublishable(safe);
  const source = path.join(root, safe);
  const stat = fs.lstatSync(source);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Frontend artifact entry must be a regular file: ' + safe);
  included.add(safe);
}

function addTree(tree) {
  const sourceRelative = relativeSafe(tree.source);
  ensurePublishable(sourceRelative);
  const allowed = new Set((tree.extensions || []).map((value) => String(value).toLowerCase()));
  if (!allowed.size) throw new Error('Public tree has no extension allowlist: ' + sourceRelative);
  const sourceRoot = path.join(root, sourceRelative);
  if (!fs.statSync(sourceRoot).isDirectory()) throw new Error('Public tree is missing: ' + sourceRelative);

  function walk(directory) {
    const entries = fs.readdirSync(directory, { withFileTypes:true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      if (entry.isSymbolicLink()) throw new Error('Symlinks are not allowed in the frontend artifact: ' + relative);
      if (entry.isDirectory()) { walk(absolute); continue; }
      if (!entry.isFile()) throw new Error('Unsupported frontend artifact entry: ' + relative);
      const extension = path.extname(entry.name).toLowerCase();
      if (!allowed.has(extension)) throw new Error('Unexpected file type in public tree: ' + relative);
      addFile(relative);
    }
  }
  walk(sourceRoot);
}

for (const file of manifest.files || []) addFile(file);
for (const tree of manifest.trees || []) addTree(tree);
for (const required of manifest.requiredRuntimeAssets || []) {
  const safe = relativeSafe(required);
  if (!included.has(safe)) throw new Error('Required runtime asset is not in the frontend allowlist: ' + safe);
}

if (path.dirname(output) !== root || path.basename(output) !== 'dist') {
  throw new Error('Refusing to write frontend artifact outside the repository dist directory.');
}
fs.rmSync(output, { recursive:true, force:true });
fs.mkdirSync(output, { recursive:true });

let totalBytes = 0;
for (const relative of Array.from(included).sort()) {
  const source = path.join(root, relative);
  const destination = path.join(output, relative);
  fs.mkdirSync(path.dirname(destination), { recursive:true });
  fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  totalBytes += fs.statSync(destination).size;
}

function walkOutput(directory, result) {
  for (const entry of fs.readdirSync(directory, { withFileTypes:true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) walkOutput(absolute, result);
    else result.push(path.relative(output, absolute).split(path.sep).join('/'));
  }
  return result;
}

const actual = walkOutput(output, []).sort();
const expected = Array.from(included).sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('Frontend output differs from the explicit allowlist.');

for (const relative of actual) {
  ensurePublishable(relative);
  const absolute = path.join(output, relative);
  if (/\.(?:html?|css|js|json|xml|webmanifest)$/i.test(relative)) {
    const text = fs.readFileSync(absolute, 'utf8');
    for (const pattern of secretValuePatterns) {
      if (pattern.test(text)) throw new Error('Potential server credential material found in frontend artifact: ' + relative);
    }
  }
}

console.log('Frontend artifact ready: ' + actual.length + ' files, ' + totalBytes + ' bytes, output=' + path.relative(root, output));
