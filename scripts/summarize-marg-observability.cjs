#!/usr/bin/env node
'use strict';
const fs=require('fs');
const file=process.argv[2];if(!file){console.error('Usage: node scripts/summarize-marg-observability.cjs <exported-events.json>');process.exit(2);}
let rows;try{rows=JSON.parse(fs.readFileSync(file,'utf8'));}catch(_){console.error('Invalid observability export.');process.exit(1);}if(!Array.isArray(rows)){console.error('Observability export must be an array.');process.exit(1);}
const outcomes=new Set(['ok','timeout','rate_limited','provider_error','blocked','paused']);
const latency=new Set(['lt_250ms','250_999ms','1_2s','3_9s','10_29s','30_59s','60s_plus']);
const completion=new Set(['worked','did_not_work','mixed','unknown']);
const safeInt=value=>Number.isFinite(Number(value))?Math.max(0,Math.min(2147483647,Math.round(Number(value)))):0;
const result={days:{}};
for(const row of rows){if(!row||!Number.isFinite(Number(row.at)))continue;const day=new Date(Number(row.at)).toISOString().slice(0,10),data=row.data||{},entry=result.days[day]||(result.days[day]={modelCalls:0,outcomes:{},errorRate:0,latencyBuckets:{},tokens:{input:0,output:0},estimatedCostMicros:0,followThroughCompletions:{}});if(row.event==='model_call'&&outcomes.has(data.outcome)&&latency.has(data.latencyBucket)){entry.modelCalls+=1;entry.outcomes[data.outcome]=(entry.outcomes[data.outcome]||0)+1;entry.latencyBuckets[data.latencyBucket]=(entry.latencyBuckets[data.latencyBucket]||0)+1;entry.tokens.input+=safeInt(data.inputTokens);entry.tokens.output+=safeInt(data.outputTokens);entry.estimatedCostMicros+=safeInt(data.estimatedCostMicros);}else if(row.event==='follow_through_completed'&&completion.has(data.outcome)){entry.followThroughCompletions[data.outcome]=(entry.followThroughCompletions[data.outcome]||0)+1;}}
for(const entry of Object.values(result.days)){const errors=(entry.outcomes.timeout||0)+(entry.outcomes.rate_limited||0)+(entry.outcomes.provider_error||0)+(entry.outcomes.blocked||0)+(entry.outcomes.paused||0);entry.errorRate=entry.modelCalls?errors/entry.modelCalls:0;}
process.stdout.write(JSON.stringify(result,null,2)+'\n');
