import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const F = require('./marg-follow-through.js');

let pass = 0, fail = 0;
function check(name, condition, detail) {
  if (condition) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail || ''); }
}
const NOW = '2026-11-22T10:00:00.000Z';
const LATER = '2026-11-23T10:00:00.000Z';
const USER = 'user-a';
const proposal = { problem:'Reduce repeated customer-support handoff delays.', action:'Document the next five handoffs in one shared template.', expectedResult:'Missing ownership details become visible.', measure:'Count handoffs missing an owner.' };

check('P1 ordinary advice is not a commitment without approval', !F.taskPayload(USER, proposal, { approved:false, now:NOW }).ok);
check('P2 quick factual questions are excluded from follow-through', F.looksQuickOnly('What is 18% of 250?') && !F.looksQuickOnly('I want to improve my recurring customer handoff problem.'));
check('P3 optional check-in requires a valid future time', !F.normalizeProposal({ ...proposal, checkInConsent:true, checkInAt:'bad' }, NOW).ok && !F.normalizeProposal({ ...proposal, checkInConsent:true, checkInAt:'2026-11-21T10:00:00Z' }, NOW).ok);
check('P4 a valid approved action maps to the existing general mentor task', (() => { const r=F.taskPayload(USER, { ...proposal, checkInConsent:true, checkInAt:LATER }, { approved:true, now:NOW, id:'one', timezone:'Asia/Kolkata' }); return r.ok && r.value.section==='general' && r.value.task_type==='reflection' && r.value.destination==='chat' && r.value.scheduled_for===LATER && r.value.action_payload.followThrough.approvedAt===NOW; })());
check('P5 proposal tags parse valid JSON and never expose malformed JSON', F.extractProposal('[MARG_FOLLOW_THROUGH]'+JSON.stringify(proposal)+'[/MARG_FOLLOW_THROUGH]', NOW)?.action===proposal.action && F.extractProposal('[MARG_FOLLOW_THROUGH]{bad}[/MARG_FOLLOW_THROUGH]', NOW)===null && !F.stripProposalTags('Visible\n[MARG_FOLLOW_THROUGH]'+JSON.stringify(proposal)+'[/MARG_FOLLOW_THROUGH]').includes('MARG_FOLLOW'));
check('P6 multiple proposal blocks are rejected instead of choosing an arbitrary commitment', F.extractProposal('[MARG_FOLLOW_THROUGH]'+JSON.stringify(proposal)+'[/MARG_FOLLOW_THROUGH]\n[MARG_FOLLOW_THROUGH]'+JSON.stringify({...proposal,action:'Do something else.'})+'[/MARG_FOLLOW_THROUGH]',NOW)===null);
check('P7 proposal eligibility excludes quick requests and respects an explicit decline', !F.proposalEligibility(proposal,{now:NOW,userMessage:'What is 18% of 250?'}).eligible && !F.proposalEligibility(proposal,{now:NOW,userMessage:'Help me fix recurring handoff delays.',explicitlyDeclined:true}).eligible && F.proposalEligibility(proposal,{now:NOW,userMessage:'Help me fix recurring handoff delays.'}).eligible);
const taggedResponse='Useful answer.\n[MARG_FOLLOW_THROUGH]'+JSON.stringify(proposal)+'[/MARG_FOLLOW_THROUGH]';
const firstUseInspection=F.inspectResponse(taggedResponse,{now:NOW,userMessage:'Help me fix recurring handoff delays.',surface:'first_use'});
const establishedInspection=F.inspectResponse(taggedResponse,{now:NOW,userMessage:'Help me fix recurring handoff delays.',surface:'established_chat'});
check('P8 first-use and established chat receive identical pure proposal decisions', firstUseInspection.eligible && JSON.stringify(firstUseInspection)===JSON.stringify(establishedInspection) && firstUseInspection.visibleText==='Useful answer.');
check('P9 proposal signatures are stable within a thread and scoped between threads', F.proposalSignature(proposal,{now:NOW,userId:USER,threadId:'one'})===F.proposalSignature(proposal,{now:NOW,userId:USER,threadId:'one'}) && F.proposalSignature(proposal,{now:NOW,userId:USER,threadId:'one'})!==F.proposalSignature(proposal,{now:NOW,userId:USER,threadId:'two'}));
check('P10 saving requires an authenticated owner', !F.taskPayload('',proposal,{approved:true,now:NOW,id:'no-owner'}).ok);

function task(overrides={}) {
  const p=F.taskPayload(USER, { ...proposal, checkInConsent:true, checkInAt:LATER }, { approved:true, now:NOW, id:'one' }).value;
  return { id:'task-1', follow_through_version:1, ...p, ...overrides };
}
check('D1 due selection requires consent and due time', F.selectDue([task({ scheduled_for:LATER })], { userId:USER, now:'2026-11-24T10:00:00Z' }).length===1 && F.selectDue([task({ action_payload:{ followThrough:{ ...task().action_payload.followThrough, checkInConsent:false } } })], { userId:USER, now:'2026-11-24T10:00:00Z' }).length===0);
check('D2 ordinary unscheduled work and cancelled work never produce follow-ups', F.selectDue([task({ scheduled_for:null, action_payload:{ followThrough:{ ...task().action_payload.followThrough, checkInAt:null, checkInConsent:false } } }), task({ status:'cancelled' })], { userId:USER, now:'2026-11-24T10:00:00Z' }).length===0);
check('D3 owner isolation and duplicate suppression apply before follow-up', F.selectDue([task({ user_id:'user-b' })], { userId:USER, now:'2026-11-24T10:00:00Z' }).length===0 && F.selectDue([task()], { userId:USER, now:'2026-11-24T10:00:00Z', seen:{'task-1':true} }).length===0);
check('D4 an overdue action is due, not failed', F.selectDue([task()], { userId:USER, now:'2026-12-01T10:00:00Z' })[0]?.status==='in_progress');
check('D5 a displayed check-in is quiet for 24 hours instead of nagging', F.selectDue([task({ action_payload:{ followThrough:{ ...task().action_payload.followThrough, lastPromptedAt:'2026-11-24T09:00:00Z' } } })], { userId:USER, now:'2026-11-24T10:00:00Z' }).length===0 && F.selectDue([task({ action_payload:{ followThrough:{ ...task().action_payload.followThrough, lastPromptedAt:'2026-11-23T09:00:00Z' } } })], { userId:USER, now:'2026-11-24T10:00:00Z' }).length===1);
check('D6 duplicate persisted actions produce only one due check-in', F.selectDue([task({id:'task-1'}),task({id:'task-duplicate'})],{userId:USER,now:'2026-11-24T10:00:00Z'}).length===1);
check('D7 ISO offsets and fractional seconds preserve the quiet period', F.selectDue([task({action_payload:{followThrough:{...task().action_payload.followThrough,lastPromptedAt:'2026-11-24T14:30:00.123+05:30'}}})],{userId:USER,now:'2026-11-24T10:00:00.456Z'}).length===0 && F.selectDue([task({action_payload:{followThrough:{...task().action_payload.followThrough,lastPromptedAt:'2026-11-23T08:59:59.999Z'}}})],{userId:USER,now:'2026-11-24T10:00:00.000Z'}).length===1);
check('D8 missing metadata allows first check-in and malformed metadata is surfaced once for repair', (()=>{const missing=F.selectDue([task()],{userId:USER,now:'2026-11-24T10:00:00Z'});const invalid=F.selectDue([task({action_payload:{followThrough:{...task().action_payload.followThrough,lastPromptedAt:'not-a-time'}}})],{userId:USER,now:'2026-11-24T10:00:00Z'});return missing.length===1&&invalid.length===1&&invalid[0]._followThroughTimestampRepair?.field==='lastPromptedAt';})());
check('D9 invalid, timezone-less, numeric and far-future due/clock timestamps never create a prompt', ['invalid','12','12345','2026-11-24T09:00:00','2038-11-24T09:00:00Z'].every(value=>F.selectDue([task({action_payload:{followThrough:{...task().action_payload.followThrough,checkInAt:value}}})],{userId:USER,now:'2026-11-24T10:00:00Z'}).length===0) && F.selectDue([task()],{userId:USER,now:'2026-11-24T10:00:00'}).length===0);
check('D9b strict timestamp parser accepts timezone offsets and rejects impossible dates', F.parsedTimestamp('2026-12-31T23:59:59.123456+05:30').state==='valid'&&F.parsedTimestamp('2026-02-30T10:00:00Z').state==='invalid'&&F.parsedTimestamp('2026-12-01T10:00:00+14:30').state==='invalid');
const presentationOrder=[];
const presentationFailure=await F.presentDue(task(),{render:()=>{presentationOrder.push('render');return true;},record:async()=>{presentationOrder.push('record');throw new Error('offline');},onRecordFailure:()=>presentationOrder.push('failure')});
check('D10 the card renders before prompt metadata and remains shown when recording throws', presentationFailure.shown===true && presentationFailure.recorded===false && presentationOrder.join(',')==='render,record,failure');
let explicitFailure=false;
const rejectedPresentation=await F.presentDue(task(),{render:()=>true,record:async()=>({error:'database unavailable'}),onRecordFailure:()=>{explicitFailure=true;}});
check('D11 an RPC error invokes explicit UI failure handling without suppressing the card', rejectedPresentation.shown===true && rejectedPresentation.recorded===false && explicitFailure && /database unavailable/.test(rejectedPresentation.error));
let recordCalled=false;
const hiddenPresentation=await F.presentDue(task(),{render:()=>false,record:async()=>{recordCalled=true;}});
check('D12 a card rejected as a duplicate does not record another prompt', hiddenPresentation.shown===false && recordCalled===false);

const worked = F.adapt(task(), { outcome:'worked', report:'All five handoffs had an owner.', kind:'self_report' });
const failed = F.adapt(task(), { outcome:'did_not_work', report:'Three still had no owner.', kind:'metric', measure:'3 of 5' });
const unknown = F.adapt(task(), { outcome:'unknown', report:'I did some of it.', kind:'self_report' });
check('E1 reports and verified evidence remain distinctly attributed', worked.ok && worked.value.evidence.attribution==='user_reported' && F.adapt(task(), { outcome:'worked', report:'Artifact checked.', kind:'document', independentlyVerified:true }).value.evidence.attribution==='independently_verified');
check('E2 outcome adaptation supports, rejects or stays inconclusive', worked.value.verdict==='supported' && failed.value.verdict==='rejected' && unknown.value.verdict==='inconclusive');
check('E3 one positive self-report never becomes causality or mastery', /does not prove causality or mastery/i.test(worked.value.summary));
check('E4 a negative result is not called user failure', /not a personal failure/i.test(failed.value.summary));

const stores={tasks:[],attempts:[],reminders:[],cancelled:[]};
const client=F.createClient({ getUserId:()=>USER,
  insertTask:async p=>{ const saved={id:'task-'+(stores.tasks.length+1),...p}; stores.tasks.push(saved); return saved; },
  updateTask:async(id,p)=>{ const i=stores.tasks.findIndex(x=>x.id===id); if(i<0)return null; stores.tasks[i]={...stores.tasks[i],...p}; return stores.tasks[i]; },
  insertAttempt:async p=>{ const saved={id:'attempt-'+(stores.attempts.length+1),...p}; stores.attempts.push(saved); return saved; },
  enqueueReminder:async(t,a)=>{stores.reminders.push({task:t.id,at:a.checkInAt});},
  cancelReminder:async t=>{stores.cancelled.push(t.id);}
});
check('L1 approved action persists and optional reminder is scheduled once', (await client.approve({ ...proposal, checkInConsent:true, checkInAt:LATER }, { approved:true, now:NOW, id:'client' })).state==='ok' && stores.tasks.length===1 && stores.reminders.length===1);
check('L2 missing consent persists nothing', (await client.approve(proposal, { approved:false, now:NOW })).state==='invalid' && stores.tasks.length===1);
check('L3 another owner cannot change or report the action', (await client.change({ ...task(), user_id:'other' }, { cancel:true }, NOW)).state==='forbidden' && (await client.recordOutcome({ ...task(), user_id:'other' }, { outcome:'worked',report:'x' }, NOW)).state==='forbidden');
check('L4 postponing replaces the reminder without failing the action', (await client.change(stores.tasks[0], { checkInConsent:true, checkInAt:'2026-11-25T10:00:00Z' }, '2026-11-22T11:00:00Z')).state==='ok' && stores.tasks[0].status==='in_progress' && stores.cancelled.length===1 && stores.reminders.length===2);
check('L4b removing a check-in keeps the agreed action active', (await client.change(stores.tasks[0], { checkInConsent:false, checkInAt:null }, '2026-11-22T11:05:00Z')).state==='ok' && stores.tasks[0].status==='in_progress' && stores.tasks[0].scheduled_for===null && stores.tasks[0].action_payload.followThrough.checkInConsent===false);
check('L5 evidence is persisted and adaptation completes the task', (await client.recordOutcome(stores.tasks[0], { outcome:'worked', report:'All five recorded.', kind:'self_report' }, '2026-11-25T10:05:00Z')).state==='ok' && stores.attempts.length===1 && stores.tasks[0].status==='reviewed' && stores.attempts[0].verdict==='supported');
const cancelApproval=await client.approve(proposal,{approved:true,now:NOW,id:'cancel'});
check('L6 user can cancel and cancelled commitments reject later evidence', (await client.change(cancelApproval.task,{cancel:true},'2026-11-22T12:00:00Z')).task.status==='cancelled' && (await client.recordOutcome(stores.tasks.at(-1),{outcome:'worked',report:'x'},NOW)).state==='inactive');

const reminderFailureStores={tasks:[]};
const reminderFailureClient=F.createClient({ getUserId:()=>USER,
  insertTask:async p=>{ const saved={id:'saved-before-reminder',...p}; reminderFailureStores.tasks.push(saved); return saved; },
  updateTask:async()=>null, insertAttempt:async()=>null,
  enqueueReminder:async()=>{ throw new Error('queue unavailable'); }, cancelReminder:async()=>true
});
const reminderFailure=await reminderFailureClient.approve({ ...proposal, checkInConsent:true, checkInAt:LATER }, { approved:true, now:NOW, id:'reminder-failure' });
check('L7 a reminder failure never makes a persisted action look unsaved', reminderFailure.state==='ok' && reminderFailure.reminderState==='error' && reminderFailureStores.tasks.length===1);

let partialAttempt=null;
const partialClient=F.createClient({ getUserId:()=>USER,
  insertTask:async()=>null, updateTask:async()=>null,
  insertAttempt:async p=>{partialAttempt={id:'partial-attempt',...p};return partialAttempt;},
  cancelReminder:async()=>true
});
const partial=await partialClient.recordOutcome(task(),{outcome:'mixed',report:'The result was mixed.',kind:'self_report'},'2026-11-25T10:05:00Z');
check('L8 a task-update failure is reported as partial instead of false success', partial.state==='partial' && partialAttempt && partialAttempt.client_ref===task().client_ref+':outcome' && /evidence was saved/i.test(partial.error));

const inactiveClient=F.createClient({getUserId:()=>USER,updateTask:async()=>{throw new Error('must not update');},insertTask:async()=>null,insertAttempt:async()=>null});
check('L9 reviewed and cancelled actions cannot be modified', (await inactiveClient.change(task({status:'reviewed'}),{action:'Rewrite it.'},NOW)).state==='inactive' && (await inactiveClient.change(task({status:'cancelled'}),{cancel:true},NOW)).state==='inactive');
const overdue=task({action_payload:{followThrough:{...task().action_payload.followThrough,checkInAt:'2026-11-21T10:00:00.000Z'}}});
check('L10 an overdue action can be edited without forcing an unrelated reschedule', F.amendedTask(overdue,{action:'Document the next six handoffs in one template.'},'2026-11-24T10:00:00.000Z').ok && !F.amendedTask(overdue,{checkInConsent:true,checkInAt:'2026-11-23T10:00:00.000Z'},'2026-11-24T10:00:00.000Z').ok);

let dedupeInsertCount=0;
const dedupeTask=task({id:'dedupe-existing',client_ref:'follow-through:same-approval'});
const dedupeClient=F.createClient({getUserId:()=>USER,listTasks:async()=>[dedupeTask],insertTask:async()=>{dedupeInsertCount++;return null;}});
const dedupeResult=await dedupeClient.approve(proposal,{approved:true,now:NOW,id:'same-approval'});
check('L11 persisted approval retries return the existing action without inserting', dedupeResult.state==='ok' && dedupeResult.duplicate===true && dedupeResult.task.id==='dedupe-existing' && dedupeInsertCount===0);

let concurrentInsertCount=0;
let releaseInsert;
const concurrentClient=F.createClient({getUserId:()=>USER,insertTask:p=>new Promise(resolve=>{concurrentInsertCount++;releaseInsert=()=>resolve({id:'concurrent',...p});})});
const firstApproval=concurrentClient.approve(proposal,{approved:true,now:NOW,id:'concurrent-approval'});
const secondApproval=concurrentClient.approve(proposal,{approved:true,now:NOW,id:'concurrent-approval'});
await new Promise(resolve=>setTimeout(resolve,0)); releaseInsert();
const concurrentResults=await Promise.all([firstApproval,secondApproval]);
check('L12 concurrent double approval uses one persistence operation', concurrentInsertCount===1 && concurrentResults.every(result=>result.state==='ok'&&result.task.id==='concurrent'));

check('L13 atomic operation metadata is stable for a retry and changes with task version', (()=>{
  const patch={title:'A revised action'};
  const first=F.operationMeta('change',task({follow_through_version:4}),patch,USER);
  const retry=F.operationMeta('change',task({follow_through_version:4}),patch,USER);
  const newer=F.operationMeta('change',task({follow_through_version:5}),patch,USER);
  return first.expectedVersion===4&&first.operationId===retry.operationId&&first.operationId!==newer.operationId;
})());

let capturedChangeMeta=null;
const versionedClient=F.createClient({getUserId:()=>USER,changeAtomic:async(t,p,a,meta)=>{capturedChangeMeta=meta;return{task:{...t,...p,follow_through_version:meta.expectedVersion+1},reminder:null};}});
const versionedChange=await versionedClient.change(task({follow_through_version:7,action_payload:{followThrough:{...task().action_payload.followThrough,checkInConsent:false,checkInAt:null}}}),{action:'Use the shared handoff template.'},NOW);
check('L14 versioned changes pass the current database version and a stable operation id', versionedChange.state==='ok'&&capturedChangeMeta.expectedVersion===7&&/^change:/.test(capturedChangeMeta.operationId));

const conflictClient=F.createClient({getUserId:()=>USER,changeAtomic:async()=>({conflict:true,error:'follow-through version conflict'})});
const conflict=await conflictClient.change(task(),{action:'A stale edit must not win.'},NOW);
check('L15 database version conflicts are exposed instead of reported as saved', conflict.state==='conflict'&&/version conflict/i.test(conflict.error));

let capturedReviewMeta=null;
const reviewMetaClient=F.createClient({getUserId:()=>USER,recordOutcomeAtomic:async(t,a,p,meta)=>{capturedReviewMeta=meta;return{task:{...t,...p,follow_through_version:meta.expectedVersion+1},attempt:{...a,id:'review-meta'}};}});
const reviewMetaResult=await reviewMetaClient.recordOutcome(task({follow_through_version:9}),{outcome:'mixed',report:'Two of five improved.',kind:'metric',measure:'2 of 5'},LATER);
check('L16 outcome reviews carry the current version and a retry-stable operation id',reviewMetaResult.state==='ok'&&capturedReviewMeta.expectedVersion===9&&/^review:/.test(capturedReviewMeta.operationId));

const lostChangeMetas=[];
const lostChangeClient=F.createClient({getUserId:()=>USER,changeAtomic:async(t,p,a,meta)=>{lostChangeMetas.push(meta);return{error:'response lost'};}});
await lostChangeClient.change(task({follow_through_version:4}),{cancel:true},'2026-11-22T12:00:00Z');
await lostChangeClient.change(task({follow_through_version:4}),{cancel:true},'2026-11-22T12:05:00Z');
check('L17 a response-lost change retry ignores generated cancellation timestamps',lostChangeMetas.length===2&&lostChangeMetas[0].operationId===lostChangeMetas[1].operationId);

const lostReviewMetas=[];
const lostReviewClient=F.createClient({getUserId:()=>USER,recordOutcomeAtomic:async(t,a,p,meta)=>{lostReviewMetas.push(meta);return{error:'response lost'};}});
await lostReviewClient.recordOutcome(task({follow_through_version:5}),{outcome:'mixed',report:'Two of five improved.',kind:'metric',measure:'2 of 5'},LATER);
await new Promise(resolve=>setTimeout(resolve,2));
await lostReviewClient.recordOutcome(task({follow_through_version:5}),{outcome:'mixed',report:'Two of five improved.',kind:'metric',measure:'2 of 5'},LATER);
check('L18 a response-lost outcome retry ignores generated evidence timestamps',lostReviewMetas.length===2&&lostReviewMetas[0].operationId===lostReviewMetas[1].operationId);

let concurrentAtomicCount=0,releaseAtomic;
const concurrentAtomicClient=F.createClient({getUserId:()=>USER,approveAtomic:(p,a,meta)=>new Promise(resolve=>{concurrentAtomicCount++;releaseAtomic=()=>resolve({task:{id:'atomic-concurrent',follow_through_version:1,...p},reminder:{id:'one-reminder'},meta});})});
const atomicOne=concurrentAtomicClient.approve({...proposal,checkInConsent:true,checkInAt:LATER},{approved:true,now:NOW,id:'atomic-concurrent-approval'});
const atomicTwo=concurrentAtomicClient.approve({...proposal,checkInConsent:true,checkInAt:LATER},{approved:true,now:NOW,id:'atomic-concurrent-approval'});
await new Promise(resolve=>setTimeout(resolve,0));releaseAtomic();
const atomicPair=await Promise.all([atomicOne,atomicTwo]);
check('L19 simultaneous duplicate atomic approvals share one RPC operation',concurrentAtomicCount===1&&atomicPair.every(result=>result.state==='ok'&&result.task.id==='atomic-concurrent'));

for (const [status, expected] of [['pending','ok'],['sending','unchanged'],['sent','unchanged'],['failed','error'],['cancelled','error']]) {
  const stateClient=F.createClient({getUserId:()=>USER,changeAtomic:async(t,p)=>({task:{...t,...p,follow_through_version:(t.follow_through_version||1)+1},reminder:{status}})});
  const stateResult=await stateClient.change(task(),{action:'Edit text without changing the schedule.'},NOW);
  check(`L20 reminder state ${status} retains its delivery semantics`,stateResult.state==='ok'&&stateResult.reminderState===expected);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
