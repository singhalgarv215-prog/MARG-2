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
  ok(/same or overlapping returned source set/i.test(report.conflicts[1].note));
});

test('FIXTURE legacy flat conflict remains an explicitly unconfirmed note', () => {
  const report = Sources.normaliseReport({ title:'Phone report', findings:[], conflicts:[{ text:'Older notes said prices differ.', label:'CONFLICTING' }] }, agreementInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  equal(report.conflicts[0].label, 'INFERENCE');
  ok(/legacy|unconfirmed/i.test(report.conflicts[0].note));
});

const matcherCases = [
  { name:'punctuation', claim:'The plan costs 5100 rupees', segment:'The plan costs 5100 rupees.', tie:true, type:'exact' },
  { name:'thousands separator', claim:'The plan costs 5100 rupees.', segment:'The plan costs 5,100 rupees.', tie:true, type:'exact' },
  { name:'contained filler only', claim:'The selected plan costs 5100 rupees overall.', segment:'The selected plan costs 5,100 rupees.', tie:true, type:'contained' },
  { name:'JSON residue', claim:'The plan costs 5100 rupees.', segment:'{\\"text\\":\\"The plan costs 5,100 rupees.\\"}', tie:true, type:'exact' },
  { name:'trivial segment', claim:'Yes, this option is recommended for the current plan.', segment:'Yes.', tie:false },
  { name:'different number', claim:'Independent reviewers found the plan costs 5200 rupees during repeated daily testing.', segment:'Independent reviewers found the plan costs 5,100 rupees during repeated daily testing.', tie:false },
  { name:'negation flip', claim:'Independent reviewers found the plan will not include installation support during repeated daily testing.', segment:'Independent reviewers found the plan will include installation support during repeated daily testing.', tie:false },
  { name:'comparison flip', claim:'Independent reviewers found Plan A costs less than Plan B during repeated daily testing.', segment:'Independent reviewers found Plan A costs more than Plan B during repeated daily testing.', tie:false },
  { name:'curly quotes and dash', claim:'Reviewers called it “reliable” - after testing.', segment:'Reviewers called it "reliable" — after testing.', tie:true, type:'exact' },
  { name:'close content words', claim:'Independent reviewers found battery performance robust during repeated daily testing.', segment:'Independent reviewers found battery performance strong during repeated daily testing.', tie:false, similar:true, type:'close' },
  { name:'short containment floor', claim:'The result was good for this use.', segment:'result was good', tie:false },
  { name:'longer claim contains filler only', claim:'Independent testing found the battery lasted through a full working day overall.', segment:'Independent testing found the battery lasted through a full working day.', tie:true, type:'contained' },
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
    if (item.similar) {
      equal(result.similarSources.length > 0, true, `${item.name} should retain review-only similarity`);
      equal(result.similarMatches[0].matchType, item.type, item.name);
    }
    if (!item.tie && !item.similar) equal(result.similarSources, [], `${item.name} must not be presented as similar wording`);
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

const probeInfo = info([
  { text:'The new model is faster than the older model in most tests.', sources:[1] },
  { text:'The camera works well in low light conditions according to reviewers.', sources:[1] },
  { text:'The Pixel 9a has a 5100 mAh battery.', sources:[1] },
  { text:'Students who revise weekly score higher in the mock tests overall.', sources:[2] }
]);
const probePairs = [
  { name:'swapped subjects', claim:'The older model is faster than the new model in most tests.', segment:'The new model is faster than the older model in most tests.', tie:false, why:'key-word order changed' },
  { name:'slower versus faster', claim:'The new model is slower than the older model in most tests.', segment:'The new model is faster than the older model in most tests.', tie:false, why:'antonym flip' },
  { name:'poorly versus well', claim:'The camera works poorly in low light conditions according to reviewers.', segment:'The camera works well in low light conditions according to reviewers.', tie:false, why:'antonym flip' },
  { name:'badly versus well', claim:'The camera works badly in low light conditions according to reviewers.', segment:'The camera works well in low light conditions according to reviewers.', tie:false, why:'antonym flip' },
  { name:'unsupported second sentence', claim:'The Pixel 9a has a 5100 mAh battery. It is the best phone ever made and guarantees a top rank.', segment:'The Pixel 9a has a 5100 mAh battery.', tie:false, why:'only one sentence is tied' },
  { name:'unsupported single-sentence suffix', claim:'The Pixel 9a has a 5100 mAh battery and includes a titanium camera frame.', segment:'The Pixel 9a has a 5100 mAh battery.', tie:false, why:'contained support does not cover extra content' },
  { name:'added always hedge', claim:'Students who always revise weekly score higher in the mock tests overall.', segment:'Students who revise weekly score higher in the mock tests overall.', tie:false, why:'strength mismatch' },
  { name:'added guarantee', claim:'The Pixel 9a has a 5100 mAh battery and guarantees a top rank.', segment:'The Pixel 9a has a 5100 mAh battery.', tie:false, why:'strength mismatch and unsupported content' },
  { name:'exact positive', claim:'The new model is faster than the older model in most tests.', segment:'The new model is faster than the older model in most tests.', tie:true, type:'exact', why:'same statement' },
  { name:'no period positive', claim:'The new model is faster than the older model in most tests', segment:'The new model is faster than the older model in most tests.', tie:true, type:'exact', why:'punctuation normalises' },
  { name:'comma number positive', claim:'The Pixel 9a has a 5,100 mAh battery.', segment:'The Pixel 9a has a 5100 mAh battery.', tie:true, type:'exact', why:'thousands separator normalises' },
  { name:'JSON residue positive', claim:'The Pixel 9a has a 5100 mAh battery.', segment:'{\\"text\\":\\"The Pixel 9a has a 5100 mAh battery.\\"}', tie:true, type:'exact', why:'JSON residue normalises' },
  { name:'verbatim sentence from longer segment', claim:'The camera works well in low light conditions according to reviewers.', segment:'The camera works well in low light conditions according to reviewers. Additional measurements remain unavailable.', tie:true, type:'contained', why:'complete claim is a verbatim sentence' },
  { name:'ordered close paraphrase', claim:'Independent reviewers found battery performance robust during repeated daily controlled testing.', segment:'Independent reviewers found battery performance strong during repeated daily controlled testing.', tie:false, similar:true, type:'close', why:'ordered overlap is review-only, not evidence' },
  { name:'safe versus unsafe', claim:'Reviewers found the device unsafe for supervised classroom use.', segment:'Reviewers found the device safe for supervised classroom use.', tie:false, why:'prefixed antonym' },
  { name:'allowed versus prohibited', claim:'The policy says calculators are prohibited during the assessment.', segment:'The policy says calculators are allowed during the assessment.', tie:false, why:'antonym flip' },
  { name:'will versus might', claim:'The change will improve the result during the next measured trial.', segment:'The change might improve the result during the next measured trial.', tie:false, why:'strength mismatch' },
  { name:'all versus some', claim:'All participants completed the measured task before the deadline.', segment:'Some participants completed the measured task before the deadline.', tie:false, why:'strength mismatch and antonym class' },
  { name:'higher versus lower', claim:'The measured rate was higher during the repeated controlled trial.', segment:'The measured rate was lower during the repeated controlled trial.', tie:false, why:'comparison flip' },
  { name:'increase versus decrease', claim:'The measured rate increased during the repeated controlled trial.', segment:'The measured rate decreased during the repeated controlled trial.', tie:false, why:'inflected antonym' },
  { name:'around hedge removed', claim:'The measured duration was 18 hours during repeated controlled testing.', segment:'The measured duration was around 18 hours during repeated controlled testing.', tie:false, why:'hedge mismatch' }
];

test('FIXTURE conservative semantic matcher rejects opposite meaning and preserves positive controls', () => {
  probePairs.forEach((item) => {
    const result = Sources.supportMatchesFor(item.claim, info([{ text:item.segment, sources:[1] }]));
    equal(result.sources.length > 0, item.tie, `${item.name}: ${item.why}`);
    if (item.tie) equal(result.matchType, item.type, item.name);
    if (item.similar) {
      equal(result.similarSources, [1], `${item.name}: ${item.why}`);
      equal(result.similarMatches[0].matchType, item.type, item.name);
    }
    if (!item.tie && !item.similar) equal(result.similarSources, [], `${item.name}: ${item.why}`);
  });
});

test('FIXTURE a multi-sentence claim is partial, never fully source-backed', () => {
  const claim = 'The Pixel 9a has a 5100 mAh battery. It is the best phone ever made and guarantees a top rank.';
  const report = Sources.normaliseReport({ title:'Partial report', findings:[{ text:claim, label:'SOURCE-BACKED' }] }, probeInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  const finding = report.findings[0];
  equal(finding.label, 'INFERENCE');
  equal(finding.sourceNumbers, []);
  equal(finding.partialTies && finding.partialTies.length, 1);
  equal(finding.partialTies[0].sentence, 'The Pixel 9a has a 5100 mAh battery.');
  equal(finding.partialTies[0].sourceNumbers, [1]);
  equal(finding.partialTies[0].matchType, 'exact');
  equal(report.verification.claimsTied, 0);
  equal(report.verification.claimsPartlyTied, 1);
  equal(report.verification.partialSentencesTied, 1);
  equal(report.verification.partialSentencesTotal, 2);
  for (const format of ['pdf', 'docx', 'md', 'txt', 'json']) {
    const made = Canvas.generate({ format, title:report.title, filename:`partial.${format}`, content:report });
    ok(made.ok, `${format} partial report should generate`);
    let visible = '';
    if (format === 'pdf') visible = Canvas._inspectPdf(made.bytes).text;
    else if (format === 'docx') visible = Buffer.from(Canvas._unzipOwn(made.bytes)['word/document.xml']).toString('utf8');
    else visible = Buffer.from(made.bytes).toString('utf8');
    ok(/partly tied|partialTies/i.test(visible), `${format} should identify the partial tie`);
    ok(/Pixel 9a has a 5100 mAh battery/i.test(visible), `${format} should retain the tied sentence`);
  }
  const card = Canvas.generate({ format:'json', title:report.title, filename:'partial.json', content:report }).verification.find((item) => item.id === 'report_claims');
  ok(/partly tied: 1/i.test(card.label), card.label);
});

test('FIXTURE overlapping conflict source sets are not confirmed', () => {
  const overlapInfo = info([
    { text:'The measured range is 18 to 20 hours.', sources:[1, 2] },
    { text:'The measured range is 18 hours.', sources:[1] }
  ]);
  const report = Sources.normaliseReport({ title:'Overlap report', conflicts:[{ topic:'Measured range', positions:[
    { text:'The measured range is 18 to 20 hours.', label:'CONFLICTING' },
    { text:'The measured range is 18 hours.', label:'CONFLICTING' }
  ] }] }, overlapInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  equal(report.conflicts[0].label, 'INFERENCE');
  ok(/overlapping/i.test(report.conflicts[0].note), report.conflicts[0].note);
});

const closeLeakPairs = [
  ['tablet lacks support', 'The tablet lacks stylus input and wireless charging on the latest firmware.', 'The tablet supports stylus input and wireless charging on the latest firmware.'],
  ['tablet rejects support', 'The tablet rejects stylus input and wireless charging on the latest firmware.', 'The tablet supports stylus input and wireless charging on the latest firmware.'],
  ['laptop replaces tablet', 'The laptop supports stylus input and wireless charging on the latest firmware.', 'The tablet supports stylus input and wireless charging on the latest firmware.'],
  ['phone replaces tablet', 'The phone supports stylus input and wireless charging on the latest firmware.', 'The tablet supports stylus input and wireless charging on the latest firmware.'],
  ['prices dropped', 'Prices dropped sharply in the first quarter across all major markets.', 'Prices rose sharply in the first quarter across all major markets.'],
  ['prices slumped', 'Prices slumped sharply in the first quarter across all major markets.', 'Prices rose sharply in the first quarter across all major markets.'],
  ['last replaces first quarter', 'Prices rose sharply in the last quarter across all major markets.', 'Prices rose sharply in the first quarter across all major markets.'],
  ['minor replaces major markets', 'Prices rose sharply in the first quarter across all minor markets.', 'Prices rose sharply in the first quarter across all major markets.'],
  ['company denied', 'The company denied that the battery passes the safety certification test.', 'The company confirmed that the battery passes the safety certification test.'],
  ['company doubts', 'The company doubts that the battery passes the safety certification test.', 'The company confirmed that the battery passes the safety certification test.']
];

test('FIXTURE close wording is review-only and never source-backed', () => {
  closeLeakPairs.forEach(([name, claim, segment]) => {
    const report = Sources.normaliseReport({ title:name, findings:[{ text:claim, label:'SOURCE-BACKED' }] }, info([{ text:segment, sources:[1] }]), { now:() => new Date('2026-12-15T00:00:00Z') });
    const finding = report.findings[0];
    equal(finding.label, 'INFERENCE', `${name} must not be source-backed`);
    equal(finding.sourceNumbers, [], `${name} must not cite a close source as support`);
    equal(finding.similarTo, [{ sourceNumbers:[1], matchType:'close' }], `${name} should retain review-only provenance`);
    equal(report.verification.claimsTied, 0, `${name} must not increase claimsTied`);
    equal(report.verification.claimsSimilar, 1, `${name} should increase claimsSimilar`);
  });
});

test('FIXTURE safe stop-word and inflection normalisation remains exact', () => {
  const cases = [
    ['supports/support', 'The tablet support stylus input on latest firmware.', 'The tablet supports stylus input on the latest firmware.'],
    ['passes/pass', 'The battery pass the safety certification test.', 'The battery passes a safety certification test.'],
    ['confirmed/confirm', 'The company confirm the result.', 'The company confirmed the result.']
  ];
  cases.forEach(([name, claim, segment]) => {
    const match = Sources.supportMatchesFor(claim, info([{ text:segment, sources:[1] }]));
    equal(match.sources, [1], name);
    equal(match.matchType, 'exact', name);
  });
  const unsafe = Sources.supportMatchesFor('The tablet lacks stylus input and wireless charging on latest firmware.', info([{ text:'The tablet supports stylus input and wireless charging on the latest firmware.', sources:[1] }]));
  equal(unsafe.sources, [], 'lacks/supports must never become exact');
  equal(unsafe.similarSources, [1], 'lacks/supports may only be review-only similar wording');
  const conjunction = Sources.supportMatchesFor('The tablet supports stylus input or wireless charging.', info([{ text:'The tablet supports stylus input and wireless charging.', sources:[1] }]));
  equal(conjunction.sources, [], 'and/or are not ignorable exact-match words');
});

test('FIXTURE two exact sentences tied to different sources remain fully source-backed', () => {
  const twoFactInfo = info([
    { text:'The tablet supports stylus input.', sources:[1] },
    { text:'The tablet supports wireless charging.', sources:[2] }
  ]);
  const report = Sources.normaliseReport({ title:'Two facts', findings:[{
    text:'The tablet supports stylus input. The tablet supports wireless charging.', label:'SOURCE-BACKED'
  }] }, twoFactInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  equal(report.findings[0].label, 'SOURCE-BACKED');
  equal(report.findings[0].sourceNumbers, [1, 2]);
  equal(report.findings[0].matchType, 'exact');
  equal(report.verification.claimsTied, 1);
});

test('FIXTURE report verification separates source-backed from similar wording in every export', () => {
  const matchingInfo = info([
    { text:'The plan costs 5,100 rupees.', sources:[1] },
    { text:'Independent testing found the battery lasted through a full working day.', sources:[2] },
    { text:'Independent reviewers found battery performance strong during repeated daily testing.', sources:[3] }
  ]);
  const report = Sources.normaliseReport({ title:'Matcher report', findings:[
    { text:'The plan costs 5100 rupees.', label:'SOURCE-BACKED' },
    { text:'Independent testing found the battery lasted through a full working day overall.', label:'SOURCE-BACKED' },
    { text:'Independent reviewers found battery performance robust during repeated daily testing.', label:'SOURCE-BACKED' }
  ] }, matchingInfo, { now:() => new Date('2026-12-15T00:00:00Z') });
  equal(report.findings.map((claim) => claim.matchType), ['exact', 'contained', undefined]);
  equal(report.findings.map((claim) => claim.label), ['SOURCE-BACKED', 'SOURCE-BACKED', 'INFERENCE']);
  equal(report.findings[2].similarTo, [{ sourceNumbers:[3], matchType:'close' }]);
  equal(report.verification.matchTypes, { exact:1, contained:1 });
  equal(report.verification.claimsTied, 2);
  equal(report.verification.claimsSimilar, 1);
  equal(report.verification.claimsTied + report.verification.claimsSimilar + report.verification.claimsDowngraded + report.verification.claimsOther, report.verification.claimsTotal);
  let check;
  for (const format of ['pdf', 'docx', 'md', 'txt', 'json']) {
    const made = Canvas.generate({ format, title:report.title, filename:`matcher-report.${format}`, content:report });
    ok(made.ok, `${format} report should generate`);
    let visible = '';
    if (format === 'pdf') visible = Canvas._inspectPdf(made.bytes).text;
    else if (format === 'docx') visible = Buffer.from(Canvas._unzipOwn(made.bytes)['word/document.xml']).toString('utf8');
    else visible = Buffer.from(made.bytes).toString('utf8');
    ok(/Similar wording to source 3; check the source/i.test(visible), `${format} should expose review-only similarity`);
    ok(!/Source-backed 3/i.test(visible), `${format} must not present source 3 as support`);
    if (format === 'json') check = made.verification.find((item) => item.id === 'report_claims');
  }
  const preview = Canvas.previewHtml(report);
  ok(/Similar wording to source 3; check the source/i.test(preview), 'report card should expose review-only similarity');
  ok(check, 'report claim verification card should exist');
  ok(/2 source-backed \(1 exact, 1 contained\), 1 similar wording \(needs checking\)/.test(check.label), check && check.label);
  ok(/Similar wording is not source-backed or a quote/i.test(check.detail), check && check.detail);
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
