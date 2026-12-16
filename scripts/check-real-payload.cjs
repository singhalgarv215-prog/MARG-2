#!/usr/bin/env node
'use strict';

// Offline calibration helper. It reads only local JSON files and never calls a provider.
const fs = require('node:fs');
const path = require('node:path');
const Sources = require('../marg-sources.js');

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const payloadPath = process.argv[2];
const reportPath = process.argv[3];

function stop(message) { console.error(`Usage error: ${message}`); process.exit(2); }
function readJson(file) {
  const resolved = path.resolve(file || '');
  const stat = fs.statSync(resolved);
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) stop('input must be a JSON file no larger than 10 MiB');
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}
function redact(value) {
  return String(value == null ? '' : value)
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted-key]')
    .replace(/\bsk-[0-9A-Za-z_-]{16,}\b/g, '[redacted-key]')
    .replace(/\bBearer\s+[0-9A-Za-z._~+\/-]{8,}/gi, 'Bearer [redacted]')
    .replace(/\b(api[_ -]?key|password|secret|token|authorization)\s*[:=]\s*[^\s,;}]+/gi, '$1=[redacted]')
    .replace(/\b(postgres(?:ql)?|mysql):\/\/[^\s/@:]+:[^\s/@]+@/gi, '$1://[redacted]@');
}
function safeUri(value) {
  try { const url = new URL(String(value || '')); return url.protocol === 'https:' ? `${url.origin}${url.pathname}` : '[non-https omitted]'; }
  catch (_) { return '[invalid URL omitted]'; }
}
function reportFromPayload(payload) {
  const parts = payload && payload.candidates && payload.candidates[0] && payload.candidates[0].content && payload.candidates[0].content.parts;
  const text = (Array.isArray(parts) ? parts : []).map((part) => String(part && part.text || '')).join('\n');
  const match = /\[\[MARG_REPORT\]\]([\s\S]*?)\[\[\/MARG_REPORT\]\]/.exec(text);
  if (!match) return null;
  try { return JSON.parse(match[1]); } catch (_) { return null; }
}
function claims(report) {
  const out = [];
  ['bottomLine', 'findings', 'unknown'].forEach((key) => (report && Array.isArray(report[key]) ? report[key] : []).forEach((claim) => out.push({ path:key, claim })));
  if (report && report.comparison && Array.isArray(report.comparison.rows)) report.comparison.rows.forEach((row, r) => (row || []).forEach((claim, c) => out.push({ path:`comparison[${r}][${c}]`, claim })));
  (report && Array.isArray(report.conflicts) ? report.conflicts : []).forEach((conflict, index) => {
    if (conflict && Array.isArray(conflict.positions)) conflict.positions.forEach((claim, position) => out.push({ path:`conflicts[${index}].positions[${position}]`, claim }));
    else out.push({ path:`conflicts[${index}]`, claim:conflict });
  });
  return out;
}

if (!payloadPath) stop('provide a raw Gemini response JSON path, then optionally a report JSON path');
let payload, report;
try { payload = readJson(payloadPath); report = reportPath ? readJson(reportPath) : reportFromPayload(payload); }
catch (error) { stop(error && error.message || 'could not read JSON'); }

const parsed = Sources.parse(payload);
console.log(`Sources (${parsed.sources.length})`);
parsed.sources.forEach((source, index) => console.log(`${index + 1}. ${redact(source.title)} — ${safeUri(source.uri)}`));
console.log(`\nGrounding segments (${parsed.supports.length})`);
parsed.supports.forEach((support, index) => console.log(`${index + 1}. [sources ${(support.sources || []).join(',')}] ${redact(support.text)}`));

if (!report) {
  console.log('\nNo report JSON was supplied or found in a complete [[MARG_REPORT]] block.');
  process.exit(0);
}
console.log(`\nClaim matches (${claims(report).length})`);
claims(report).forEach((entry, index) => {
  const text = entry.claim && typeof entry.claim === 'object' ? entry.claim.text : String(entry.claim || '');
  const result = Sources.supportMatchesFor(text, parsed);
  console.log(`${index + 1}. ${entry.path}: ${result.sources.length ? `${result.matchType} -> sources ${result.sources.join(',')}` : 'no tie'} — ${redact(text)}`);
});
