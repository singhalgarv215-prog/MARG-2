import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const Sources = require('./marg-sources.js');
const Canvas = require('./marg-canvas.js');
let assertions = 0;
let failures = 0;

function test(name, fn) {
  try { fn(); console.log(`PASS ${name}`); }
  catch (error) { failures += 1; console.error(`FAIL ${name}: ${error.message}`); }
}
function equal(actual, expected, message) { assertions += 1; assert.deepEqual(actual, expected, message); }
function ok(value, message) { assertions += 1; assert.ok(value, message); }

function info(supports) {
  return {
    queries: ['FIXTURE phone comparison'],
    sources: [
      { title: 'Source One', uri: 'https://one.example/phone' },
      { title: 'Source Two', uri: 'https://two.example/phone' },
      { title: 'Source Three', uri: 'https://three.example/phone' }
    ],
    supports
  };
}

const agreementInfo = info([
  { text: 'The phone costs about $499.', sources: [1, 2] },
  { text: 'Source One reports the phone costs $499.', sources: [1] },
  { text: 'Source Two reports the phone costs $549.', sources: [2] },
  { text: 'Battery life lasts 20 hours.', sources: [1] },
  { text: 'Battery life lasts 18 hours.', sources: [1] },
  { text: 'The camera includes optical image stabilisation.', sources: [3] }
]);

test('FIXTURE agreement from two returned sources is source-backed, not conflicting', () => {
  const report = Sources.normaliseReport({ title:'Phone report', findings:[{ text:'The phone costs about $499.', label:'CONFLICTING' }], conflicts:[] }, agreementInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  equal(report.findings[0].label, 'SOURCE-BACKED');
  equal(report.findings[0].sourceNumbers, [1, 2]);
});

test('FIXTURE two differently sourced positions form a structural conflict', () => {
  const report = Sources.normaliseReport({ title:'Phone report', findings:[], conflicts:[{
    topic:'Price', positions:[
      { text:'Source One reports the phone costs $499.', label:'SOURCE-BACKED' },
      { text:'Source Two reports the phone costs $549.', label:'SOURCE-BACKED' }
    ]
  }] }, agreementInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  equal(report.conflicts[0].label, 'CONFLICTING');
  equal(report.conflicts[0].positions.map((position) => position.label), ['SOURCE-BACKED', 'SOURCE-BACKED']);
  equal(report.conflicts[0].sourceNumbers, [1, 2]);
  ok(/checked only/i.test(report.conflicts[0].note));
});

test('FIXTURE one-sided and same-source conflicts stay unconfirmed', () => {
  const report = Sources.normaliseReport({ title:'Phone report', findings:[], conflicts:[
    { topic:'Camera', positions:[
      { text:'The camera includes optical image stabilisation.', label:'SOURCE-BACKED' },
      { text:'The camera has no stabilisation.', label:'SOURCE-BACKED' }
    ] },
    { topic:'Battery', positions:[
      { text:'Battery life lasts 20 hours.', label:'CONFLICTING' },
      { text:'Battery life lasts 18 hours.', label:'CONFLICTING' }
    ] }
  ] }, agreementInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  equal(report.conflicts[0].label, 'INFERENCE');
  equal(report.conflicts[0].positions.map((position) => position.label), ['SOURCE-BACKED', 'INFERENCE']);
  ok(/other side not tied/i.test(report.conflicts[0].note));
  equal(report.conflicts[1].label, 'INFERENCE');
  ok(/same returned source set/i.test(report.conflicts[1].note));
});

test('FIXTURE legacy flat conflict remains an explicitly unconfirmed note', () => {
  const report = Sources.normaliseReport({ title:'Phone report', findings:[], conflicts:[{ text:'Older notes said prices differ.', label:'CONFLICTING' }] }, agreementInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  equal(report.conflicts[0].label, 'INFERENCE');
  ok(/legacy|unconfirmed/i.test(report.conflicts[0].note));
});

const matcherCases = [
  { name:'punctuation', claim:'The plan costs 5100 rupees', segment:'The plan costs 5100 rupees.', tie:true, type:'exact' },
  { name:'thousands separator', claim:'The plan costs 5100 rupees.', segment:'The plan costs 5,100 rupees.', tie:true, type:'exact' },
  { name:'contained complete sentence', claim:'The selected plan costs 5100 rupees and includes installation support.', segment:'The selected plan costs 5,100 rupees.', tie:true, type:'contained' },
  { name:'JSON residue', claim:'The plan costs 5100 rupees.', segment:'{\\"text\\":\\"The plan costs 5,100 rupees.\\"}', tie:true, type:'exact' },
  { name:'trivial segment', claim:'Yes, this option is recommended for the current plan.', segment:'Yes.', tie:false },
  { name:'different number', claim:'Independent reviewers found the plan costs 5200 rupees during repeated daily testing.', segment:'Independent reviewers found the plan costs 5,100 rupees during repeated daily testing.', tie:false },
  { name:'negation flip', claim:'Independent reviewers found the plan will not include installation support during repeated daily testing.', segment:'Independent reviewers found the plan will include installation support during repeated daily testing.', tie:false },
  { name:'comparison flip', claim:'Independent reviewers found Plan A costs less than Plan B during repeated daily testing.', segment:'Independent reviewers found Plan A costs more than Plan B during repeated daily testing.', tie:false },
  { name:'curly quotes and dash', claim:'Reviewers called it “reliable” - after testing.', segment:'Reviewers called it "reliable" — after testing.', tie:true, type:'exact' },
  { name:'close content words', claim:'Independent reviewers found battery performance robust during repeated daily testing.', segment:'Independent reviewers found battery performance strong during repeated daily testing.', tie:true, type:'close' },
  { name:'short containment floor', claim:'The result was good for this use.', segment:'result was good', tie:false },
  { name:'longer claim contains support', claim:'Independent testing found the battery lasted through a full working day, which may reduce charging interruptions.', segment:'Independent testing found the battery lasted through a full working day.', tie:true, type:'contained' },
  { name:'Unicode words', claim:'L’autonomie annoncée est de 18 heures', segment:'L’autonomie annoncée est de 18 heures.', tie:true, type:'exact' },
  { name:'decimal preserved', claim:'The measured rate was 4.75 percent.', segment:'The measured rate was 4.75 percent.', tie:true, type:'exact' },
  { name:'number absent on one side', claim:'The measured rate improved during testing.', segment:'The measured rate improved by 4.75 percent during testing.', tie:false }
];

test('FIXTURE deterministic matcher handles punctuation, fragments, numbers and meaning guards', () => {
  ok(typeof Sources.supportMatchesFor === 'function', 'supportMatchesFor must expose match provenance');
  if (typeof Sources.supportMatchesFor !== 'function') return;
  matcherCases.forEach((item, index) => {
    const result = Sources.supportMatchesFor(item.claim, info([{ text:item.segment, sources:[(index % 3) + 1] }]));
    equal(result.sources.length > 0, item.tie, item.name);
    if (item.tie) equal(result.matchType, item.type, item.name);
  });
});

test('FIXTURE matcher stays bounded on very long input', () => {
  if (typeof Sources.supportMatchesFor !== 'function') return;
  const long = ('independent evidence about battery performance '.repeat(20000)) + '5100';
  const started = performance.now();
  const result = Sources.supportMatchesFor(long, info([{ text:long, sources:[1] }]));
  const elapsed = performance.now() - started;
  ok(elapsed < 500, `matcher took ${elapsed.toFixed(1)}ms`);
  equal(result.sources, [1]);
});

test('FIXTURE report verification exposes exact, contained and close match counts', () => {
  const matchingInfo = info([
    { text:'The plan costs 5,100 rupees.', sources:[1] },
    { text:'Independent testing found the battery lasted through a full working day.', sources:[2] },
    { text:'Independent reviewers found battery performance strong during repeated daily testing.', sources:[3] }
  ]);
  const report = Sources.normaliseReport({ title:'Matcher report', findings:[
    { text:'The plan costs 5100 rupees.', label:'SOURCE-BACKED' },
    { text:'Independent testing found the battery lasted through a full working day, which may reduce charging interruptions.', label:'SOURCE-BACKED' },
    { text:'Independent reviewers found battery performance robust during repeated daily testing.', label:'SOURCE-BACKED' }
  ] }, matchingInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  equal(report.findings.map((claim) => claim.matchType), ['exact', 'contained', 'close']);
  equal(report.verification.matchTypes, { exact:1, contained:1, close:1 });
  const made = Canvas.generate({ format:'json', title:report.title, filename:'matcher-report.json', content:report });
  ok(made.ok, 'report JSON should generate');
  const check = made.verification.find((item) => item.id === 'report_claims');
  ok(check, 'report claim verification card should exist');
  ok(/1 exact, 1 contained, 1 close/.test(check.label), check && check.label);
  ok(/wording overlap, not an exact quote/i.test(check.detail), check && check.detail);
  ok(/"matchType": "close"/.test(Buffer.from(made.bytes).toString('utf8')), 'JSON export should retain match provenance');
});

test('FIXTURE offline calibration checker redacts credentials and URL queries', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'marg-real-payload-'));
  const payloadPath = path.join(directory, 'payload.json');
  const reportPath = path.join(directory, 'report.json');
  const hidden = 'superSecretCredential987';
  fs.writeFileSync(payloadPath, JSON.stringify({ candidates:[{ groundingMetadata:{
    webSearchQueries:['fixture query'],
    groundingChunks:[{ web:{ uri:`https://one.example/path?token=${hidden}`, title:'Fixture source' } }],
    groundingSupports:[{ segment:{ text:`The plan costs 5100 rupees. api_key=${hidden}` }, groundingChunkIndices:[0] }]
  } }] }));
  fs.writeFileSync(reportPath, JSON.stringify({ findings:[{ text:'The plan costs 5100 rupees.' }] }));
  const result = spawnSync(process.execPath, ['scripts/check-real-payload.cjs', payloadPath, reportPath], { cwd:process.cwd(), encoding:'utf8' });
  fs.rmSync(directory, { recursive:true, force:true });
  equal(result.status, 0, result.stderr);
  ok(/Sources \(1\)/.test(result.stdout));
  ok(/Claim matches \(1\)/.test(result.stdout));
  ok(!result.stdout.includes(hidden), 'credential value must not be printed');
  ok(!result.stdout.includes('?token='), 'source query strings must not be printed');
});

if (failures) {
  console.error('AssertionError: research grounding regression failure');
  console.error(`RESULT ${failures} failed of ${assertions} research grounding assertions`);
  process.exit(1);
}
console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version:1, status:'passed', assertionCount:assertions, failedAssertions:0, skippedAssertions:0 })}`);
