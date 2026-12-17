#!/usr/bin/env node
'use strict';

// Aggregate, offline-only local regression command. Every repository test file
// is discovered rather than maintained in a partial allowlist. A child exit
// status and timeout are authoritative. Printed assertion-count conventions
// are retained only as legacy descriptive metadata; they never decide pass.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const TIMEOUT_MS = 2600000;
const MAX_BUFFER = 32 * 1024 * 1024;

function applicationCount(output) {
  const line=output.split(/\r?\n/).find((item)=>item.startsWith('MARG_HARNESS_RESULT '));
  if(!line)throw new Error('application harness did not emit structured results');
  let value;try{value=JSON.parse(line.slice('MARG_HARNESS_RESULT '.length));}catch(_){throw new Error('application harness structured result was invalid');}
  if(!value||value.status!=='passed'||!Number.isSafeInteger(value.suiteCount)||!Number.isSafeInteger(value.assertionCount)||value.failedAssertions!==0)throw new Error('application harness structured result did not prove success');
  return {suites:value.suiteCount,assertions:value.assertionCount};
}

function standaloneCount(file, output) {
  const structuredLine=output.split(/\r?\n/).find((item)=>item.startsWith('MARG_STANDALONE_RESULT '));
  if(structuredLine){
    let value;try{value=JSON.parse(structuredLine.slice('MARG_STANDALONE_RESULT '.length));}catch(_){throw new Error(`invalid structured standalone result for ${file}`);}
    if(!value||value.status!=='passed'||!Number.isSafeInteger(value.assertionCount)||value.assertionCount<0||value.failedAssertions!==0||!Number.isSafeInteger(value.skippedAssertions)||value.skippedAssertions!==0)throw new Error(`structured standalone result did not prove complete success for ${file}`);
    return {assertions:value.assertionCount,source:'structured'};
  }
  const tapTests = output.match(/^[#ℹ]\s*tests\s+(\d+)\s*$/m);
  const tapFail = output.match(/^[#ℹ]\s*fail\s+(\d+)\s*$/m);
  if (tapTests) {
    if (!tapFail || Number(tapFail[1]) !== 0) throw new Error('TAP output did not prove zero failures');
    return {assertions:Number(tapTests[1]),source:'tap'};
  }
  const patterns = [
    /PASS\s+0 failed of\s+(\d+)/,
    /(\d+)\/(\d+)\s+[^\n]*?(?:checks|tests|claims)[^\n]*passed/i,
    /(\d+)\s+passed,\s*0 failed/,
    /RESULT\s+(\d+)\s+[^\n]*(?:passed|assertions|tests|checks)/i,
    /PASS\s+(\d+)\s+[^\n]*checks/i,
    /(\d+)\s+backup-tooling checks/i,
    /(\d+)\s+frontend artifact checks/i
  ];
  for (const pattern of patterns) {
    const match = output.match(pattern);
    if (!match) continue;
    if (match[2] != null && Number(match[1]) !== Number(match[2])) throw new Error('reported numerator and denominator differ');
    return {assertions:Number(match[1]),source:'legacy_text'};
  }
  if (/PASS all checks/.test(output)) {
    const labelled = output.match(/^PASS\s+S\d+\b/gm) || [];
    if (labelled.length) return {assertions:labelled.length,source:'legacy_text'};
  }
  throw new Error(`machine-readable assertion count missing for ${file}`);
}

function runSuite(name, file) {
  const startedAt = Date.now();
  const child = spawnSync(process.execPath, [path.join(root, file)], {
    cwd:root,
    encoding:'utf8',
    timeout:TIMEOUT_MS,
    maxBuffer:MAX_BUFFER,
    env:{ ...process.env, MARG_AGGREGATE_RUN:'1' }
  });
  const output = String(child.stdout || '') + String(child.stderr || '');
  process.stdout.write(`\n=== ${name} ===\n${output}`);
  if (child.error) {
    const reason = child.error.code === 'ETIMEDOUT' ? `timed out after ${TIMEOUT_MS}ms` : child.error.message;
    throw new Error(`${name} ${reason}`);
  }
  if (child.status !== 0) throw new Error(`${name} exited ${child.status == null ? 'without status' : child.status}`);
  return { name, file, status:'passed', exitCode:child.status, durationMs:Date.now()-startedAt, output };
}

const standalone = fs.readdirSync(root)
  .filter((file) => file.endsWith('.test.mjs'))
  .sort()
  .concat(fs.readdirSync(__dirname).filter((file) => file.endsWith('.test.cjs')).sort().map((file) => `scripts/${file}`));
if (!standalone.length || new Set(standalone).size !== standalone.length) {
  console.error('AGGREGATE FAIL: standalone test discovery was empty or duplicated.');
  process.exit(1);
}

let totalSuites = 0;
let totalAssertions = 0;
const structuredResults=[];
try {
  const applicationRun = runSuite('application harness', 'scripts/run-marg-tests.cjs');
  structuredResults.push({name:applicationRun.name,file:applicationRun.file,status:applicationRun.status,exitCode:applicationRun.exitCode,durationMs:applicationRun.durationMs});
  const application = applicationCount(applicationRun.output);
  totalSuites += application.suites;totalAssertions += application.assertions;
  for (const file of standalone) {
    const run=runSuite(file,file);let assertionReport=null;
    try{assertionReport=standaloneCount(file,run.output);}catch(_){}
    structuredResults.push({name:file,file,status:run.status,exitCode:run.exitCode,durationMs:run.durationMs,reportedAssertions:assertionReport&&assertionReport.assertions,assertionReporting:assertionReport&&assertionReport.source||'unreported'});
    totalSuites += 1;
    if(assertionReport!=null)totalAssertions += assertionReport.assertions;
  }
} catch (error) {
  console.error(`\nAGGREGATE FAIL: ${error.message}`);
  process.exit(1);
}

console.log(`\nAGGREGATE RESULT: ${totalSuites} suites, ${totalAssertions} assertions passed.`);
console.log(`STANDALONE DISCOVERY: ${standalone.length} test files executed with a ${TIMEOUT_MS}ms per-file timeout.`);
console.log('STRUCTURED RESULT: '+JSON.stringify({version:1,status:'passed',passAuthority:'child_exit_and_timeout',applicationHarnessSuites:totalSuites-standalone.length,standaloneDiscovered:standalone.length,standaloneExecuted:structuredResults.length-1,legacyReportedAssertionTotal:totalAssertions,legacyAssertionCountAuthoritative:false,results:structuredResults}));
console.log('DATABASE-BACKED SQL: not executed by this command; use supabase/tests/run_atomic_follow_through_postgres.sh with an explicitly authorised disposable PostgreSQL database.');
console.log('REAL BROWSER: not executed by this command; application harness/browser simulations are Node VM tests.');
