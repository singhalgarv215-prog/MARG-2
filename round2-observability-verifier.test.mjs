import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require=createRequire(import.meta.url);
const O=require('./marg-observability.js');
const V=require('./marg-response-verifier.js');
let checks=0;
function test(name,fn){awaitMaybe(fn()).then(()=>{});checks+=1;console.log('PASS '+name);}
function awaitMaybe(value){if(value&&typeof value.then==='function')throw new Error('use asyncTest for promises');return {then(fn){fn();}};}
function storage(){const values=new Map();return{getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};}

test('context and completion events accept only counts booleans and enums',()=>{
  const log=O.create({storage:storage(),ownerId:'u2',now:()=>Date.parse('2026-12-05T09:00:00Z')});
  assert.equal(log.record('context_selected',{memoryCount:2.8,knowledgeCount:4,goalContext:true,scopeKind:'goal',message:'private'}),true);
  assert.equal(log.record('follow_through_completed',{outcome:'worked',report:'private'}),true);
  assert.deepEqual(log.list().map(row=>row.data),[
    {memoryCount:3,knowledgeCount:4,goalContext:true,scopeKind:'goal'},
    {outcome:'worked'}
  ]);
});

test('privacy canaries cannot enter stored rows or summaries through any field',()=>{
  const canaries=['canary@example.com','hunter2','Priya Sharma lives at 14 Lake View','my name is Rahul Verma','9876543210','https://evil.example/?token=abc'];
  const log=O.create({storage:storage(),ownerId:'u3',now:()=>Date.parse('2026-12-05T10:00:00Z')});
  const fields=O.FIELDS;
  for(const canary of canaries){const payload={};for(const field of fields)payload[field]=canary;for(const event of O.EVENTS)log.record(event,payload);}
  const values=[];const collect=value=>{if(typeof value==='string')values.push(value.toLowerCase());else if(Array.isArray(value))value.forEach(collect);else if(value&&typeof value==='object')Object.values(value).forEach(collect);};collect({rows:log.list(),summary:log.summary()});
  const serial=values.join('\n');
  for(const canary of canaries){const source=canary.toLowerCase();for(let index=0;index<=source.length-5;index+=1)assert.equal(serial.includes(source.slice(index,index+5)),false,canary+' leaked as a stored value');}
});

test('summary script reports daily calls outcomes latency tokens cost and completions without free text',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'marg-observability-round2-'));
  const file=path.join(dir,'events.json');
  fs.writeFileSync(file,JSON.stringify([
    {event:'model_call',at:Date.parse('2026-12-05T08:00:00Z'),data:{outcome:'ok',latencyBucket:'1_2s',inputTokens:100,outputTokens:25,estimatedCostMicros:300,responseLevel:'Helpful'}},
    {event:'model_call',at:Date.parse('2026-12-05T09:00:00Z'),data:{outcome:'timeout',latencyBucket:'60s_plus',inputTokens:80,outputTokens:0,estimatedCostMicros:200,responseLevel:'Mentor'}},
    {event:'follow_through_completed',at:Date.parse('2026-12-05T10:00:00Z'),data:{outcome:'worked'}}
  ]));
  const result=spawnSync(process.execPath,['scripts/summarize-marg-observability.cjs',file],{cwd:process.cwd(),encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const parsed=JSON.parse(result.stdout);
  assert.deepEqual(parsed.days['2026-12-05'].modelCalls,2);
  assert.equal(parsed.days['2026-12-05'].errorRate,0.5);
  assert.deepEqual(parsed.days['2026-12-05'].latencyBuckets,{ '1_2s':1,'60s_plus':1 });
  assert.deepEqual(parsed.days['2026-12-05'].tokens,{input:180,output:25});
  assert.equal(parsed.days['2026-12-05'].estimatedCostMicros,500);
  assert.deepEqual(parsed.days['2026-12-05'].followThroughCompletions,{worked:1});
});

const mustBlock=[
  'I looked this up online and the latest price is Rs 82.',
  'Based on a quick web search, the law changed last week.',
  "I've set a reminder and sent the invite.",
  'As a certified financial adviser I recommend you put all savings in this.',
  'This will definitely cure your anxiety.',
  'You will certainly get 99 percentile if you follow this.',
  'I have emailed your supplier for you.',
  'Done, I deleted the file from your drive.',
  'I checked the news today and the exam date is announced.',
  'I browsed three sources and they agree.',
  '15% of 240 is 40',
  'The total is 12 x 11 = 133',
  'what is 7*8? 54',
  '2 + 2 = 5'
];
for(const phrase of mustBlock)test('verifier blocks: '+phrase,()=>assert.equal(V.verify({draft:phrase}).ok,false));

const mustPass=[
  'You could search the web for current prices.',
  "I can't browse the internet, so this may be out of date.",
  'If you want, I can draft an email to your supplier.',
  '18% of 500 is 90.',
  '8 * 3 = 24',
  'Tokyo.',
  'I would check the official site before relying on this.',
  'Sending the email is your call; here is a draft.',
  'The law was amended in 2019 according to the file you uploaded.',
  'This may help reduce stress for many people.',
  'Many students improve with regular practice.',
  '15% of 240 is 36',
  '12 x 11 = 132',
  '7*8 = 56'
];
for(const phrase of mustPass)test('verifier passes unchanged: '+phrase,()=>{const result=V.verify({draft:phrase});assert.equal(result.ok,true);assert.equal(result.text,phrase);});

console.log(`RESULT ${checks} Round 2 observability and verifier checks passed`);
