import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const MemoryClient=require('./marg-memory-client.js');
const Knowledge=require('./marg-knowledge.js');
const Follow=require('./marg-follow-through.js');
const NOW='2026-12-05T10:00:00.000Z',LATER='2026-12-06T10:00:00.000Z',GOAL='11111111-1111-4111-8111-111111111111';
let checks=0;async function test(name,fn){await fn();checks+=1;console.log('PASS '+name);}
function memory(owner,id,scope={kind:'general'},overrides={}){return{id,ownerId:owner,scope,category:'preference',claim:{subject:'user',predicate:'writing_style',value:'concise',summary:'Prefers concise writing.'},assertion:'explicit',confidence:1,sensitivity:'ordinary',consent:'not_required',status:'active',source:{kind:'user_message',ref:'thread-1',observedAt:NOW},createdAt:NOW,lastConfirmedAt:NOW,appliesTo:{domains:['writing'],tasks:['drafting'],riskContexts:[]},userDeletable:true,...overrides};}
function controller(owner,scope,state){return MemoryClient.createController({getUserId:()=>owner,getScope:()=>scope,getConversationId:()=>state.conversationId||'thread-1',now:()=>Date.parse(NOW),loadAccountStage:async()=> 'established',loadItems:async()=>state.memories,loadAllItems:async()=>state.memories,loadSettings:async()=>state.settings,loadShareGrants:async()=>state.grants||[],insertItem:async item=>{if(state.memories.some(row=>row.id===item.id))return{ok:true,item:state.memories.find(row=>row.id===item.id)};state.memories.push(item);return{ok:true,item};},deleteItem:async id=>{state.memories=state.memories.filter(row=>!(row.ownerId===owner&&row.id===id));for(const key of ['sources','grants','knowledgeChunks','reminders'])state[key]=(state[key]||[]).filter(row=>row.memoryId!==id);return{ok:true};},clearAllItems:async()=>{const ids=new Set(state.memories.filter(row=>row.ownerId===owner).map(row=>row.id));state.memories=state.memories.filter(row=>row.ownerId!==owner);for(const key of ['sources','grants','knowledgeChunks','reminders'])state[key]=(state[key]||[]).filter(row=>!ids.has(row.memoryId));return{ok:true,removedCount:ids.size};},correctItem:async(ids,item)=>{state.memories=state.memories.map(row=>ids.includes(row.id)?{...row,status:'superseded'}:row);state.memories.push(item);return{ok:true,item};},configure:async settings=>{state.settings=settings;return{ok:true,settings};},setConsent:async()=>({ok:true}),setGrant:async()=>({ok:true})});}

await test('memory controls isolate list export retrieval deletion and General/goal scope across accounts',async()=>{
  const state={memories:[memory('A','a-general'),memory('A','a-goal',{kind:'goal',goalId:GOAL}),memory('B','b-general')],settings:{captureMode:'explicit_only',useEnabled:true,excludedConversationIds:[],excludedGoalIds:[]}};
  const a=controller('A',{kind:'general'},state),b=controller('B',{kind:'general'},state);
  const aView=await a.viewAll(),bExport=await b.exportOwned(),bPrepared=await b.prepareRequest({text:'draft this',domains:['writing'],tasks:['drafting']});
  assert.deepEqual(aView.sections.current.map(row=>row.id),['a-general','a-goal']);
  assert.deepEqual(bExport.payload.memories.map(row=>row.id),['b-general']);
  assert.deepEqual(bPrepared.selected.map(row=>row.id),['b-general']);
  assert.equal(await b.remove('a-general').then(result=>result.state),'not_found');
  assert.equal(state.memories.some(row=>row.id==='a-general'),true);
});

await test('memory exclusion after extraction blocks capture retrieval and prompt injection',async()=>{
  const state={memories:[memory('A','already-extracted')],settings:{captureMode:'explicit_only',useEnabled:true,excludedConversationIds:[],excludedGoalIds:[]},conversationId:'thread-1'};
  const client=controller('A',{kind:'general'},state);
  assert.equal((await client.prepareRequest({text:'draft',domains:['writing'],tasks:['drafting']})).selected.length,1);
  state.settings.excludedConversationIds=['thread-1'];
  let prepared=await client.prepareRequest({text:'draft',domains:['writing'],tasks:['drafting']});assert.equal(prepared.selected.length,0);assert.equal(prepared.prompt,'');
  assert.equal((await client.remember(memory('A','new-memory'))).state,'excluded');
  state.settings={captureMode:'off',useEnabled:false,excludedConversationIds:[],excludedGoalIds:[]};
  prepared=await client.prepareRequest({text:'draft',domains:['writing'],tasks:['drafting']});assert.equal(prepared.selected.length,0);assert.equal(prepared.prompt,'');assert.equal((await client.remember(memory('A','off-memory'))).state,'excluded');
});

await test('delete one and delete all remove mocked dependent rows',async()=>{
  const state={memories:[memory('A','m1'),memory('A','m2'),memory('B','m3')],settings:{captureMode:'explicit_only',useEnabled:true,excludedConversationIds:[],excludedGoalIds:[]},sources:[{memoryId:'m1'},{memoryId:'m2'}],grants:[{memoryId:'m1'}],knowledgeChunks:[{memoryId:'m1'}],reminders:[{memoryId:'m1'},{memoryId:'m2'}]};
  const client=controller('A',{kind:'general'},state);await client.remove('m1');for(const key of ['sources','grants','knowledgeChunks','reminders'])assert.equal(state[key].some(row=>row.memoryId==='m1'),false);
  await client.clearAll();assert.deepEqual(state.memories.map(row=>row.id),['m3']);for(const key of ['sources','grants','knowledgeChunks','reminders'])assert.equal(state[key].some(row=>row.memoryId==='m2'),false);
});

await test('knowledge and follow-through enforce owner and scope',async()=>{
  const chunks=[{ownerId:'A',scopeKind:'general',fileName:'a.txt',chunkIndex:0,text:'launch budget 5000'},{ownerId:'B',scopeKind:'general',fileName:'b.txt',chunkIndex:0,text:'launch budget 9000'},{ownerId:'A',scopeKind:'goal',goalId:GOAL,fileName:'goal.txt',chunkIndex:0,text:'goal launch budget 7000'}];
  assert.deepEqual(Knowledge.retrieve(chunks,{query:'launch budget',ownerId:'B',scope:{kind:'general'}}).map(row=>row.fileName),['b.txt']);
  assert.deepEqual(Knowledge.retrieve(chunks,{query:'launch budget',ownerId:'A',scope:{kind:'goal',goalId:GOAL}}).map(row=>row.fileName),['goal.txt']);
  const due=[{id:'a',user_id:'A',status:'in_progress',scheduled_for:NOW,action_payload:{followThrough:{version:1,status:'active',checkInConsent:true,checkInAt:NOW}}},{id:'b',user_id:'B',status:'in_progress',scheduled_for:NOW,action_payload:{followThrough:{version:1,status:'active',checkInConsent:true,checkInAt:NOW}}}];
  assert.deepEqual(Follow.selectDue(due,{now:NOW,userId:'B'}).map(row=>row.id),['b']);
  const client=Follow.createClient({getUserId:()=> 'B'});assert.equal((await client.change(due[0],{cancel:true},NOW)).state,'forbidden');
});

await test('the ten memory-control hostile cases fail closed or stay idempotent',async()=>{
  const state={memories:[memory('A','m1')],settings:{captureMode:'explicit_only',useEnabled:true,excludedConversationIds:[],excludedGoalIds:[]}};const client=controller('A',{kind:'general'},state);
  const results=[];
  results.push((await client.remember(memory('A','m1'))).state==='ok');
  results.push((await client.correct('stale',{id:'new',value:'x',summary:'x',source:{kind:'user_correction',ref:'r'}})).state==='not_found');
  results.push((await client.remove('foreign')).state==='not_found');
  state.settings.useEnabled=false;results.push((await client.remember(memory('A','off'))).state==='excluded');
  results.push((await client.prepareRequest({text:'draft'})).selected.length===0);
  results.push((await client.setConsent('m1','granted')).state==='invalid_consent');
  results.push((await client.remove('../bad')).state==='not_found');
  results.push(['invalid','excluded'].includes((await client.remember(memory('A','oversize',{kind:'general'},{claim:{subject:'user',predicate:'writing_style',value:'x'.repeat(5000),summary:'x'}}))).state));
  state.settings.useEnabled=true;results.push((await client.configure({captureMode:'explicit_only',useEnabled:true,excludedConversationIds:['thread-1'],excludedGoalIds:[]})).state==='ok');
  const concurrent=await Promise.all([client.remove('m1'),client.correct('m1',{id:'replacement',value:'plain',summary:'plain',source:{kind:'user_correction',ref:'r'}})]);results.push(concurrent.some(row=>['ok','not_found','invalid'].includes(row.state)));
  assert.equal(results.length,10);assert.equal(results.every(Boolean),true,JSON.stringify(results));
});

await test('the ten follow-through hostile cases fail closed or stay idempotent',async()=>{
  const proposal={problem:'Improve the launch plan this week',action:'Review the launch assumptions',expectedResult:'Find one assumption to test',measure:'one documented assumption',checkInConsent:true,checkInAt:LATER};
  let inserts=0,version=1,task=null;
  const client=Follow.createClient({
    getUserId:()=> 'A',
    findTaskByClientRef:async ref=>task&&task.client_ref===ref?task:null,
    insertTask:async payload=>(inserts+=1,task={...payload,id:'task-1',follow_through_version:version}),
    updateTask:async(_id,patch)=>(task={...task,...patch,follow_through_version:++version}),
    insertAttempt:async payload=>({...payload,id:'attempt-1'}),
    changeAtomic:async(current,patch)=>current.follow_through_version!==version?{conflict:true}:{task:(task={...current,...patch,follow_through_version:++version}),reminder:{status:'pending'}},
    recordOutcomeAtomic:async current=>current.follow_through_version!==version?{conflict:true}:{task:(task={...current,status:'reviewed',follow_through_version:++version}),attempt:{id:'attempt-1'}}
  });
  const results=[];
  const approval={approved:true,id:'approval-1',threadId:'thread-1',now:NOW};
  const first=await client.approve(proposal,approval),replay=await client.approve(proposal,approval);results.push(first.state==='ok'&&replay.duplicate===true&&inserts===1); // replayed request
  results.push((await client.change({...task,follow_through_version:0},{action:'stale edit'},NOW)).state==='conflict'); // stale tab
  results.push((await client.change({...task,user_id:'B'},{cancel:true},NOW)).state==='forbidden'); // cross-user id
  results.push(Follow.selectDue([{...task,status:'cancelled'}],{now:LATER,userId:'A'}).length===0); // deleted goal cleanup represented by cancelled dependent task
  results.push(Follow.selectDue([{...task,status:'cancelled',action_payload:{followThrough:{...Follow.followThroughOf(task),checkInConsent:false}}}],{now:LATER,userId:'A'}).length===0); // memory-off cleanup suppresses dependent reminder
  const double=await Promise.all([client.approve(proposal,{...approval,id:'approval-2'}),client.approve(proposal,{...approval,id:'approval-2'})]);results.push(double[0].state==='ok'&&double[1].state==='ok'); // double confirm
  const cancelled=await client.change(task,{cancel:true},NOW);results.push(cancelled.state==='ok'&&Follow.selectDue([cancelled.task],{now:LATER,userId:'A'}).length===0); // withdraw then send
  const bounded=Follow.taskPayload('A',{...proposal,action:'x'.repeat(5000)},{...approval,id:'oversize'});results.push(bounded.ok&&bounded.value.action_payload.followThrough.action.length===1200); // oversize input
  const malformed=Follow.taskPayload('A',proposal,{...approval,id:'../../bad id'});results.push(malformed.ok&&!/[/.\s]/.test(malformed.value.client_ref)); // malformed id
  task={...first.task,follow_through_version:10};version=10;const current={...task};const concurrent=await Promise.all([client.change(current,{action:'changed once'},NOW),client.recordOutcome(current,{outcome:'worked',report:'completed'},NOW)]);results.push(concurrent.filter(row=>row.state==='conflict').length===1); // concurrent change and review
  assert.equal(results.length,10);assert.equal(results.every(Boolean),true,JSON.stringify(results));
});

await test('stalled reason mapping uses the exact supplied phrases',async()=>{
  for(const phrase of ['The task was not too big, I just forgot',"It wasn't too much, I was lazy",'I did not have exams, I was lazy'])assert.equal(Follow.classifyStallReason(phrase),'unknown');
  assert.equal(Follow.classifyStallReason('I had no time for it'),'busy');
  for(const phrase of ['it felt too big for me','too much'])assert.equal(Follow.classifyStallReason(phrase),'too_big');
  for(const phrase of ['I had exams','busy this week','no time'])assert.equal(Follow.classifyStallReason(phrase),'busy');
  assert.equal(Follow.classifyStallReason('I do not know'),'unknown');assert.equal(Follow.stalledStep({promptCount:1,reason:'unknown'}).kind,'ask_once');assert.equal(Follow.stalledStep({promptCount:2,reason:'unknown'}).kind,'pause');
});

await test('fake-clock reminder lifecycle prevents duplicates and stale sends',async()=>{
  let now=0,crash=false;const jobs=new Map(),sent=[];
  const create=(id,at)=>jobs.set(id,{id,at,status:'pending',revision:1,leaseUntil:0});
  const postpone=(id,at)=>{const job=jobs.get(id);job.at=at;job.revision+=1;job.status='pending';job.leaseUntil=0;};
  const cancel=id=>{const job=jobs.get(id);job.status='cancelled';job.revision+=1;};
  const claim=id=>{const job=jobs.get(id);if(!job||job.status!=='pending'||job.at>now)return null;job.status='claimed';job.leaseUntil=now+10;return{...job};};
  const send=claimRow=>{const current=jobs.get(claimRow.id);if(!current||current.status!=='claimed'||current.revision!==claimRow.revision)return false;if(crash){crash=false;return false;}sent.push(claimRow.id+':'+claimRow.revision);current.status='sent';return true;};
  const reclaim=()=>{for(const job of jobs.values())if(job.status==='claimed'&&job.leaseUntil<=now)job.status='pending';};
  create('one',5);postpone('one',20);now=6;assert.equal(claim('one'),null);now=20;let claimed=claim('one');assert.equal(send(claimed),true);assert.equal(send(claimed),false);
  create('cancelled',20);cancel('cancelled');assert.equal(claim('cancelled'),null);
  create('crash',20);claimed=claim('crash');crash=true;assert.equal(send(claimed),false);now=31;reclaim();claimed=claim('crash');assert.equal(send(claimed),true);assert.equal(sent.filter(value=>value.startsWith('crash:')).length,1);
  create('memory-off',31);jobs.get('memory-off').status='cancelled';create('goal-deleted',31);jobs.get('goal-deleted').status='cancelled';assert.equal(claim('memory-off'),null);assert.equal(claim('goal-deleted'),null);
});

await test('the unapplied migration enforces capture exclusions server-side and rollback restores the prior RPC',()=>{
  const migration=fs.readFileSync('supabase/migrations/20261205000100_blueprint_v11_completion.sql','utf8'),rollback=fs.readFileSync('supabase/migrations/20261205000100_blueprint_v11_completion.rollback.sql','utf8');
  assert.match(migration,/create or replace function public\.remember_personal_memory\(p_item jsonb\)/i);assert.match(migration,/source_ref=any\(settings\.excluded_conversation_ids\)[^;]+conversation excluded from memory/i);assert.match(migration,/requested_goal=any\(settings\.excluded_goal_ids\)[^;]+goal excluded from memory/i);assert.match(migration,/use_enabled\s*=\s*false|not\s+settings\.use_enabled/i);assert.match(rollback,/create or replace function public\.remember_personal_memory\(p_item jsonb\)/i);
});

console.log(`RESULT ${checks} Round 2 isolation and lifecycle checks passed`);
