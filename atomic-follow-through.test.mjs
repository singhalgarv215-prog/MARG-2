import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const F=require('./marg-follow-through.js');
const {validateDisposableTarget}=require('./scripts/validate-disposable-database-target.cjs');
const sql=fs.readFileSync('supabase/migrations/20261130000200_atomic_follow_through.sql','utf8');
const rollback=fs.readFileSync('supabase/migrations/20261130000200_atomic_follow_through.rollback.sql','utf8');
const postAuditSql=fs.readFileSync('supabase/tests/atomic_follow_through_post_audit.sql','utf8');
const lockHolderSql=fs.readFileSync('supabase/tests/atomic_follow_through_lock_holder.sql','utf8');
const lockProbeSql=fs.readFileSync('supabase/tests/atomic_follow_through_lock_probe.sql','utf8');
const pgRunner=fs.readFileSync('supabase/tests/run_atomic_follow_through_postgres.sh','utf8');
const targetValidator=fs.readFileSync('scripts/validate-disposable-database-target.cjs','utf8');
const appSource=fs.readFileSync('marg-app.js','utf8');
let passed=0;
function check(name,fn){try{fn();passed++;console.log('PASS',name);}catch(error){console.error('FAIL',name,'\n ',error.message);process.exitCode=1;}}
async function asyncCheck(name,fn){try{await fn();passed++;console.log('PASS',name);}catch(error){console.error('FAIL',name,'\n ',error.message);process.exitCode=1;}}

check('A1 migration ordering names the exact goals prerequisite',()=>{
  assert.ok('20261104000100_goals_foundation.sql'<'20261130000200_atomic_follow_through.sql');
  assert.match(sql,/requires 20261104000100_goals_foundation\.sql/);
  assert.match(sql,/requires 20261106000100_prerollout_hardening\.sql/);
  assert.match(sql,/mentor_tasks_archived_guard/);
  assert.match(sql,/mentor_tasks_goal_owner_fk/);
  assert.match(sql,/mentor_task_attempts_goal_owner_fk/);
});
check('A2 queue uniqueness is a checked prerequisite',()=>assert.match(sql,/push_notification_queue_user_id_dedupe_key_key/));
check('A3 queue UPDATE remains unavailable to authenticated table clients',()=>{
  assert.doesNotMatch(sql,/grant\s+update[^;]*push_notification_queue/i);
  assert.match(sql,/security definer/g);
  assert.match(sql,/dedupe_key not like 'follow-through:%'/);
});
check('A4 privileged RPCs are explicitly authenticated and tightly granted',()=>{
  assert.ok((sql.match(/if u is null then raise exception 'authentication required'/g)||[]).length>=4);
  assert.match(sql,/revoke all on function public\.approve_follow_through_action[\s\S]*from public,anon/);
  assert.match(sql,/grant execute on function public\.approve_follow_through_action[\s\S]*to authenticated/);
  assert.match(sql,/revoke all on function private\.claim_follow_through_operation[\s\S]*from public,anon,authenticated/);
});
check('A5 goal ownership is checked in addition to the composite FK',()=>assert.match(sql,/public\.goals where id=g and user_id=u and archived_at is null/));
check('A6 stable operations are globally unique and owner-bound',()=>{
  assert.match(sql,/operation_id text primary key/);
  assert.match(sql,/op\.user_id<>p_user/);
  assert.match(sql,/operation identifier unavailable/);
});
check('A7 retries compare their canonical request and return the stored result',()=>{
  assert.match(sql,/op\.request_payload<>p_request/);
  assert.match(sql,/jsonb_build_object\('replay',true,'result',op\.result_payload\)/);
});
check('A8 expired operation identifiers are rejected and never deleted for reuse',()=>{
  assert.match(sql,/op\.expires_at<=now\(\)/);
  assert.doesNotMatch(sql,/delete from private\.follow_through_operations/);
});
check('A9 optimistic concurrency uses compare-and-increment updates',()=>{
  assert.match(sql,/savepoint marg_atomic_follow_through_migration;\s*set local lock_timeout = '5s';/i);
  assert.ok(sql.indexOf("set local lock_timeout = '5s'")<sql.indexOf("lock table public.mentor_tasks in access exclusive mode"));
  assert.match(sql,/revoke all on function private\.claim_follow_through_operation[\s\S]*release savepoint marg_atomic_follow_through_migration;\s*$/i);
  assert.doesNotMatch(sql,/^\s*(?:begin|commit);/mi);
  assert.doesNotMatch(sql,/set\s+(?:session\s+)?lock_timeout(?!\s*=\s*'5s')/i);
  assert.match(sql,/lock table public\.mentor_tasks in access exclusive mode[\s\S]*disable trigger mentor_tasks_archived_guard[\s\S]*update public\.mentor_tasks set follow_through_version=1[\s\S]*action_payload \? 'followThrough';[\s\S]*enable trigger mentor_tasks_archived_guard/);
  assert.match(sql,/exception when others then[\s\S]*enable trigger mentor_tasks_archived_guard[\s\S]*raise/);
  assert.match(sql,/follow_through_version<>p_expected_version/g);
  assert.ok((sql.match(/follow_through_version=follow_through_version\+1/g)||[]).length>=2);
  assert.match(sql,/errcode='40001'/g);
});
check('A10 status transitions are allowlisted in the database',()=>{
  assert.match(sql,/old\.status='ready' and next_status in \('ready','in_progress','cancelled'\)/);
  assert.match(sql,/old\.status='in_progress' and next_status in \('in_progress','cancelled'\)/);
  assert.match(sql,/old\.status not in \('ready','in_progress','evidence_ready'\)/);
});
check('A11 queue writes, task writes and operation completion share each RPC transaction',()=>{
  assert.match(sql,/insert into public\.mentor_tasks[\s\S]*insert into public\.push_notification_queue[\s\S]*complete_follow_through_operation/);
  assert.match(sql,/update public\.mentor_tasks[\s\S]*update public\.push_notification_queue[\s\S]*complete_follow_through_operation/);
});
check('A12 reminder upserts retain one row per owned dedupe key',()=>{
  assert.ok((sql.match(/on conflict\(user_id,dedupe_key\) do update/g)||[]).length>=2);
});
check('A13 outcome attempts are stable and conflicting reuse is rejected',()=>{
  assert.match(sql,/on conflict\(user_id,client_ref\) do nothing returning \* into a/);
  assert.match(sql,/outcome reference conflicts with another attempt/);
});
check('A14 direct Data API writes cannot mutate follow-through task state',()=>{
  assert.match(sql,/not \(action_payload \? 'followThrough'\)/g);
  assert.match(sql,/not \(behaviour_data \? 'followThroughEvidence'\)/g);
});
check('A15 rollback restores policies and removes only Batch 2 structures',()=>{
  assert.match(rollback,/drop table if exists private\.follow_through_operations/);
  assert.match(rollback,/drop column if exists follow_through_version/);
  assert.match(rollback,/create policy mentor_tasks_update_own/);
  assert.match(rollback,/savepoint marg_atomic_follow_through_rollback;[\s\S]*set local lock_timeout = '5s';[\s\S]*lock table public\.mentor_tasks[\s\S]*release savepoint marg_atomic_follow_through_rollback/);
});
check('A16 reminder edits preserve delivery lifecycle unless the schedule changes',()=>{
  assert.match(sql,/reminder_schedule_changed:=old\.scheduled_for is distinct from t\.scheduled_for/);
  assert.match(sql,/if reminder_schedule_changed or p_reminder is null or t\.status='cancelled'/);
  assert.match(sql,/not reminder_schedule_changed then[\s\S]*status='pending'[\s\S]*scheduled_for=\(p_reminder->>'scheduled_for'\)::timestamptz/);
  assert.match(sql,/reminder delivery is in progress; retry rescheduling after delivery settles/);
  assert.doesNotMatch(sql,/on conflict\(user_id,dedupe_key\) do update set title=excluded\.title,body=excluded\.body,target_path=excluded\.target_path,scheduled_for=excluded\.scheduled_for,status='pending'/);
  assert.match(sql,/rescheduled reminder key conflicts with delivered history/);
  assert.match(sql,/status in \('sending','sent'\)[\s\S]*scheduled_for is distinct from \(p_reminder->>'scheduled_for'\)::timestamptz/);
});
check('A17 prompt metadata is a narrow ISO timestamp update that does not advance task version',()=>{
  const prompt=sql.slice(sql.indexOf('create function public.prompt_follow_through_action'));
  assert.match(prompt,/jsonb_set\(action_payload,'\{followThrough,lastPromptedAt\}',to_jsonb\(now\(\)\),true\)/);
  assert.doesNotMatch(prompt,/follow_through_version=follow_through_version\+1/);
  assert.match(prompt,/where id=old\.id and user_id=u and follow_through_version=p_expected_version/);
});
check('A18 rollback and task-delete operation-history loss are explicit',()=>{
  assert.match(rollback,/DANGER: destructive rollback/);
  assert.match(rollback,/permanently destroys idempotency\/replay[\s\S]*history/);
  assert.match(sql,/operations_task_owner_fk[\s\S]*references public\.mentor_tasks\(user_id,id\) on delete cascade/);
  assert.match(sql,/deleting a task also removes its operation/);
});
check('A19 disposable PostgreSQL cases cover archived backfill and reminder lifecycle states',()=>{
  assert.match(postAuditSql,/active and archived follow-through rows are both versioned/);
  assert.match(postAuditSql,/text edit does not re-fire or rewrite a sent reminder/);
  assert.match(postAuditSql,/text edit never resets or rewrites sending/);
  assert.match(postAuditSql,/text edit keeps pending and updates unsent copy/);
  assert.match(postAuditSql,/changed schedule cancels old pending and creates one new pending reminder/);
  assert.match(postAuditSql,/failed task update cannot partially change reminders/);
  assert.match(postAuditSql,/text edit does not recreate a deleted reminder/);
  assert.match(postAuditSql,/text edit preserves failed delivery history/);
  assert.match(postAuditSql,/text edit preserves cancelled delivery history/);
  assert.match(postAuditSql,/postponing after sent preserves history and creates one pending replacement/);
  assert.match(postAuditSql,/text edit updates the existing revision-bound pending reminder/);
  assert.match(postAuditSql,/reschedule fails closed while the old reminder is claimed/);
  assert.match(postAuditSql,/reschedule succeeds after claimed delivery settles/);
  assert.match(postAuditSql,/prompt metadata does not increment task version/);
  assert.match(postAuditSql,/all changes rolled back/);
});

function applicationCacheHarness(initialTasks) {
  const start=appSource.indexOf('function followThroughCacheVersion(');
  const stop=appSource.indexOf('async function followThroughRpc(',start);
  assert.ok(start>0&&stop>start,'application cache implementation must be extractable');
  const sandbox={mentorExecutionLoop:{tasks:(initialTasks||[]).map(task=>({...task})),attempts:[]},currentUser:{id:'user-one'},margExecutionLoopRefreshGeneration:1,margPersistenceScope:()=>({kind:'goal',goalId:'goal-one'}),margTrustedNowMs:()=>Date.parse('2026-12-01T12:00:00Z'),Date,Number,Object,String,Array,console};
  vm.createContext(sandbox);
  vm.runInContext(appSource.slice(start,stop),sandbox,{filename:'marg-app-follow-through-cache.js'});
  return {
    sandbox,
    cache(result){return vm.runInContext('cacheAtomicFollowThrough(__result)',Object.assign(sandbox,{__result:result}));},
    reconcile(tasks,context){return vm.runInContext('reconcileFollowThroughRefresh(__tasks,__context)',Object.assign(sandbox,{__tasks:tasks,__context:context}));},
    context(){return vm.runInContext('createFollowThroughRefreshContext(followThroughRefreshScope())',sandbox);},
    setGoal(goalId){sandbox.margPersistenceScope=()=>goalId==null?({kind:'general',goalId:null}):({kind:'goal',goalId});},
    bumpGeneration(){sandbox.margExecutionLoopRefreshGeneration+=1;}
  };
}

const cachedV4={id:'task-cache-one',client_ref:'follow-through:cache-one',user_id:'user-one',goal_id:'goal-one',follow_through_version:4,status:'reviewed',updated_at:'2026-12-01T10:00:00Z',action_payload:{followThrough:{status:'reviewed',lastPromptedAt:'2026-12-01T09:00:00Z'}}};
const cacheHarness=applicationCacheHarness([cachedV4]);
check('A20 delayed version 3 cannot replace cached version 4 substantive state',()=>{
  const returned=cacheHarness.cache({task:{...cachedV4,follow_through_version:3,status:'in_progress',updated_at:'2026-12-01T09:30:00Z',action_payload:{followThrough:{status:'active',lastPromptedAt:'2026-12-01T11:00:00Z'}}}});
  const kept=cacheHarness.sandbox.mentorExecutionLoop.tasks[0];
  assert.equal(kept.follow_through_version,4);assert.equal(kept.status,'reviewed');assert.equal(kept.action_payload.followThrough.status,'reviewed');
  assert.equal(returned.task.follow_through_version,4);assert.equal(returned.task.status,'reviewed');
  assert.equal(kept.action_payload.followThrough.lastPromptedAt,'2026-12-01T09:00:00Z');
});
check('A21 repeated stale responses cannot regress the cache or returned UI task',()=>{
  const returned=cacheHarness.cache({task:{...cachedV4,follow_through_version:2,status:'in_progress',updated_at:'2026-12-01T08:00:00Z'}});
  assert.equal(cacheHarness.sandbox.mentorExecutionLoop.tasks[0].follow_through_version,4);
  assert.equal(cacheHarness.sandbox.mentorExecutionLoop.tasks[0].status,'reviewed');
  assert.equal(returned.task.follow_through_version,4);
});
check('A22 a legitimate version 5 response replaces version 4',()=>{
  const returned=cacheHarness.cache({task:{...cachedV4,follow_through_version:'5',status:'reviewed',title:'New authoritative title',updated_at:'2026-12-01T12:00:00Z'}});
  assert.equal(cacheHarness.sandbox.mentorExecutionLoop.tasks[0].follow_through_version,'5');
  assert.equal(cacheHarness.sandbox.mentorExecutionLoop.tasks[0].title,'New authoritative title');
  assert.equal(returned.task.title,'New authoritative title');
});
check('A23 malformed or missing versions cannot overwrite an established versioned task',()=>{
  cacheHarness.cache({task:{...cachedV4,follow_through_version:'5x',status:'in_progress',updated_at:'2026-12-01T13:00:00Z'}});
  cacheHarness.cache({task:{...cachedV4,follow_through_version:undefined,status:'in_progress',updated_at:'2026-12-01T14:00:00Z'}});
  const kept=cacheHarness.sandbox.mentorExecutionLoop.tasks[0];
  assert.equal(kept.follow_through_version,'5');assert.equal(kept.status,'reviewed');assert.equal(kept.title,'New authoritative title');
});
check('A24 first-time and legacy versionless tasks are not silently discarded',()=>{
  const legacy=applicationCacheHarness([]);
  legacy.cache({task:{id:'legacy-task',client_ref:'legacy-ref',user_id:'user-one',status:'ready',updated_at:'2026-12-01T09:00:00Z'}});
  legacy.cache({task:{id:'legacy-task',client_ref:'legacy-ref',user_id:'user-one',status:'in_progress',updated_at:'2026-12-01T10:00:00Z'}});
  assert.equal(legacy.sandbox.mentorExecutionLoop.tasks.length,1);assert.equal(legacy.sandbox.mentorExecutionLoop.tasks[0].status,'in_progress');
});
check('A24b ambiguous versionless responses retain the first observed state',()=>{
  const legacy=applicationCacheHarness([{id:'legacy-ambiguous',client_ref:'legacy-ambiguous',user_id:'user-one',status:'ready'}]);
  const returned=legacy.cache({task:{id:'legacy-ambiguous',client_ref:'legacy-ambiguous',user_id:'user-one',status:'cancelled'}});
  assert.equal(legacy.sandbox.mentorExecutionLoop.tasks[0].status,'ready');assert.equal(returned.task.status,'ready');
});
check('A24c malformed, negative, fractional and unsafe versions cannot win',()=>{
  const harness=applicationCacheHarness([cachedV4]);
  for(const version of [-1,1.5,Number.MAX_SAFE_INTEGER+1,'-1','1.5','9007199254740992']) harness.cache({task:{...cachedV4,follow_through_version:version,status:'cancelled',updated_at:'2026-12-02T00:00:00Z'}});
  assert.equal(harness.sandbox.mentorExecutionLoop.tasks[0].follow_through_version,4);assert.equal(harness.sandbox.mentorExecutionLoop.tasks[0].status,'reviewed');
});
check('A24d malformed and far-future prompt timestamps are removed before caching',()=>{
  const harness=applicationCacheHarness([]);
  harness.cache({task:{id:'timestamp-task',client_ref:'timestamp-task',user_id:'user-one',goal_id:'goal-one',follow_through_version:1,updated_at:'2026-12-01T00:00:00Z',scheduled_for:'2099-01-01T00:00:00Z',action_payload:{followThrough:{checkInConsent:true,checkInAt:'2099-01-01T00:00:00Z',lastPromptedAt:'2099-01-01T00:00:00Z'}}}});
  assert.equal(harness.sandbox.mentorExecutionLoop.tasks[0].action_payload.followThrough.lastPromptedAt,undefined);
  assert.equal(harness.sandbox.mentorExecutionLoop.tasks[0]._followThroughScheduleRepair.reason,'invalid_or_unreasonable');
});
check('A25 another task or goal identity is not blocked by the first task version',()=>{
  cacheHarness.cache({task:{id:'task-cache-two',client_ref:'follow-through:cache-two',user_id:'user-one',goal_id:'goal-one',follow_through_version:1,status:'in_progress'}});
  cacheHarness.cache({task:{id:'task-cache-three',client_ref:'follow-through:cache-one',user_id:'user-one',goal_id:'goal-two',follow_through_version:1,status:'ready'}});
  cacheHarness.cache({task:{id:'task-cache-one',client_ref:'follow-through:cache-one',user_id:'user-one',goal_id:'goal-other',follow_through_version:1,status:'ready'}});
  cacheHarness.cache({task:{id:'task-cache-one',client_ref:'follow-through:cache-one',user_id:'user-two',goal_id:'goal-one',follow_through_version:1,status:'ready'}});
  assert.equal(cacheHarness.sandbox.mentorExecutionLoop.tasks.length,5);
  assert.ok(cacheHarness.sandbox.mentorExecutionLoop.tasks.some(task=>task.id==='task-cache-two'));
  assert.ok(cacheHarness.sandbox.mentorExecutionLoop.tasks.some(task=>task.id==='task-cache-three'));
  assert.ok(cacheHarness.sandbox.mentorExecutionLoop.tasks.some(task=>task.id==='task-cache-one'&&task.goal_id==='goal-other'));
  assert.ok(cacheHarness.sandbox.mentorExecutionLoop.tasks.some(task=>task.id==='task-cache-one'&&task.user_id==='user-two'));
});
check('A25b full refresh and direct insert/update paths share the monotonic cache helper',()=>{
  const load=appSource.slice(appSource.indexOf('async function loadMentorExecutionLoop()'),appSource.indexOf('function getUserScopedKey('));
  assert.match(load,/collections\[responseIndex\]==='tasks'[\s\S]*reconcileFollowThroughRefresh\(loadedCollection,refreshContext\)/);
  const writes=appSource.slice(appSource.indexOf('async function insertFollowThroughTask'),appSource.indexOf('async function insertFollowThroughAttempt'));
  assert.ok((writes.match(/cacheFollowThroughTask\(saved\)/g)||[]).length>=2);
});
check('A25d a successful scoped refresh prunes stale rows and rejects other scopes',()=>{
  const stale={...cachedV4,goal_id:'goal-one'};
  const harness=applicationCacheHarness([stale]);
  const context=harness.context();
  assert.equal(harness.reconcile([{...stale,id:'task-current',client_ref:'task-current'},{...stale,id:'task-other-goal',client_ref:'task-other-goal',goal_id:'goal-two'},{...stale,id:'task-other-user',client_ref:'task-other-user',user_id:'user-two'}],context),true);
  assert.deepEqual(Array.from(harness.sandbox.mentorExecutionLoop.tasks,task=>task.id),['task-current']);
});
check('A25e a write newer than the GET start survives an older refresh snapshot',()=>{
  const harness=applicationCacheHarness([]),context=harness.context();
  harness.cache({task:{...cachedV4,goal_id:'goal-one',follow_through_version:5,id:'task-local-new',client_ref:'task-local-new'}});
  assert.equal(harness.reconcile([],context),true);
  assert.equal(harness.sandbox.mentorExecutionLoop.tasks[0].id,'task-local-new');
});
check('A25e2 an unstamped direct write after refresh start survives an older snapshot',()=>{
  const harness=applicationCacheHarness([]),context=harness.context();
  harness.sandbox.mentorExecutionLoop.tasks.push({...cachedV4,id:'direct-new',client_ref:'direct-new',goal_id:'goal-one'});
  assert.equal(harness.reconcile([],context),true);
  assert.equal(harness.sandbox.mentorExecutionLoop.tasks[0].id,'direct-new');
});
check('A25e3 an unstamped direct mutation after refresh start survives an older snapshot',()=>{
  const harness=applicationCacheHarness([{...cachedV4,id:'direct-existing',client_ref:'direct-existing',goal_id:'goal-one'}]),context=harness.context();
  harness.sandbox.mentorExecutionLoop.tasks[0].status='in_progress';
  assert.equal(harness.reconcile([],context),true);
  assert.equal(harness.sandbox.mentorExecutionLoop.tasks[0].status,'in_progress');
});
check('A25e4 invalid refresh shapes do not masquerade as an authoritative empty list',()=>{
  const harness=applicationCacheHarness([{...cachedV4,goal_id:'goal-one'}]),context=harness.context();
  assert.equal(harness.reconcile({data:[]},context),false);
  assert.equal(harness.sandbox.mentorExecutionLoop.tasks.length,1);
  const legitimate=harness.context();assert.equal(harness.reconcile([],legitimate),true);assert.equal(harness.sandbox.mentorExecutionLoop.tasks.length,0);
});
check('A25f a late response from the previous goal cannot contaminate the new goal',()=>{
  const harness=applicationCacheHarness([]),goalAContext=harness.context();
  harness.setGoal('goal-two');harness.bumpGeneration();
  assert.equal(harness.reconcile([{...cachedV4,goal_id:'goal-one'}],goalAContext),false);
  const goalBContext=harness.context();
  assert.equal(harness.reconcile([{...cachedV4,id:'task-goal-b',client_ref:'task-goal-b',goal_id:'goal-two'}],goalBContext),true);
  assert.deepEqual(Array.from(harness.sandbox.mentorExecutionLoop.tasks,task=>task.goal_id),['goal-two']);
});
check('A25c trigger restoration preserves origin, replica and always modes and rejects disabled mode',()=>{
  assert.match(sql,/tgenabled in \('O','R','A'\)/);
  assert.match(sql,/original_trigger_mode='R'[\s\S]*enable replica trigger mentor_tasks_archived_guard/);
  assert.match(sql,/original_trigger_mode='A'[\s\S]*enable always trigger mentor_tasks_archived_guard/);
  assert.match(sql,/mentor_tasks_archived_guard is not enabled/);
});
check('A26 disposable two-session SQL material exercises timeout rollback and trigger preservation',()=>{
  assert.match(lockHolderSql,/begin;[\s\S]*lock table public\.mentor_tasks in row exclusive mode;[\s\S]*MARG_LOCK_HOLDER_READY[\s\S]*pg_sleep\(20\)[\s\S]*rollback;/i);
  assert.match(lockProbeSql,/VERBOSITY verbose[\s\S]*20261130000200_atomic_follow_through\.sql/i);
  assert.match(pgRunner,/grep -q '55P03'/);
  assert.match(pgRunner,/holder was absent when timeout was observed/i);
  assert.match(pgRunner,/case "\$original_trigger_mode" in O\|R\|A/);
  assert.match(pgRunner,/MARG_DISPOSABLE_DATABASE_CONFIRM/);
  assert.match(pgRunner,/MARG_DISPOSABLE_DATABASE_NAME/);
  assert.match(pgRunner,/validate-disposable-database-target\.cjs/);
  assert.match(pgRunner,/actual_database[^\n]*MARG_DISPOSABLE_DATABASE_NAME/);
  assert.match(pgRunner,/server_address[^\n]*MARG_DISPOSABLE_SERVER_ADDRESS/);
  assert.match(pgRunner,/applied_trigger_mode[^\n]*original_trigger_mode/);
  assert.match(pgRunner,/rollback_state[^\n]*rolled_back/);
  assert.match(pgRunner,/reapplied_trigger_mode[^\n]*original_trigger_mode/);
  assert.match(pgRunner,/20261130000200_atomic_follow_through\.rollback\.sql/);
  assert.match(pgRunner,/20261130000200_atomic_follow_through\.sql"/);
  assert.match(pgRunner,/for trigger_mode in O R A/);
  assert.match(pgRunner,/trigger-mode matrix did not preserve/);
});
check('A26c parsed target validation rejects hosted, encoded and redirecting URLs before psql',()=>{
  const base={MARG_DISPOSABLE_DATABASE_NAME:'marg_atomic_test_local'};
  assert.equal(validateDisposableTarget({...base,DISPOSABLE_DATABASE_URL:'postgresql://tester@localhost:5432/marg_atomic_test_local'}).local,true);
  for(const url of [
    'postgresql://tester@db.kduqtrumhveteyjkyltf.supabase.co/marg_atomic_test_local',
    'postgresql://tester@db.%73upabase.co/marg_atomic_test_local',
    'postgresql://tester@localhost/marg_atomic_test_local?host=db.kduqtrumhveteyjkyltf.supabase.co',
    'postgresql://kduqtrumhveteyjkyltf@localhost/marg_atomic_test_local',
    'postgresql://tester@localhost/postgres'
  ]) assert.throws(()=>validateDisposableTarget({...base,DISPOSABLE_DATABASE_URL:url}));
  assert.match(targetValidator,/domainToASCII/);assert.match(targetValidator,/TARGET_OVERRIDE_PARAMS/);
});
check('A26d unsafe target exits before the configured psql executable is invoked',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'marg-target-gate-')),mock=path.join(directory,'psql-mock'),marker=path.join(directory,'invoked');
  try{
    fs.writeFileSync(mock,'#!/bin/sh\n: > "$MARG_PSQL_MARKER"\nexit 99\n',{mode:0o700});
    const child=spawnSync('bash',['supabase/tests/run_atomic_follow_through_postgres.sh'],{cwd:process.cwd(),encoding:'utf8',env:{...process.env,NODE_BIN:process.execPath,PSQL_BIN:mock,MARG_PSQL_MARKER:marker,DISPOSABLE_DATABASE_URL:'postgresql://tester@localhost/marg_atomic_test_guard?host=db.kduqtrumhveteyjkyltf.supabase.co',MARG_ALLOW_DISPOSABLE_DB_TESTS:'yes',MARG_DISPOSABLE_DATABASE_CONFIRM:'DESTROYABLE_LOCAL_TEST_DATABASE',MARG_DISPOSABLE_DATABASE_NAME:'marg_atomic_test_guard'}});
    assert.equal(child.status,2);assert.equal(fs.existsSync(marker),false);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
check('A26b disposable SQL runner accepts only the deliberate fixture rollback marker',()=>{
  assert.match(pgRunner,/run_rollback_suite\(\)/);
  assert.match(pgRunner,/suite_status == 0[\s\S]*rollback suite unexpectedly committed/);
  assert.match(pgRunner,/grep -qF "\$result_marker"/);
  assert.match(pgRunner,/grep -qE '[^']*FAIL/);
  assert.match(pgRunner,/ATOMIC FOLLOW-THROUGH TEST RESULTS \(all changes rolled back\)/);
  assert.match(pgRunner,/ATOMIC FOLLOW-THROUGH POST-AUDIT RESULTS \(all changes rolled back\)/);
});
check('A27 postponing a delivered or claimed reminder creates a revised queue identity',()=>{
  const start=appSource.indexOf('function followThroughReminderKey('),stop=appSource.indexOf('function followThroughCacheVersion(',start);
  const sandbox={simpleStableHash:value=>'h'+String(value).length,cleanReminderText:value=>value,encodeURIComponent};
  vm.createContext(sandbox);vm.runInContext(appSource.slice(start,stop),sandbox);
  const task={id:'task-reminder',client_ref:'follow-through:reminder'},action={action:'Review the handoff',checkInConsent:true,checkInAt:'2026-12-04T10:00:00.000Z'};
  sandbox.task=task;sandbox.action=action;
  const original=vm.runInContext('followThroughReminderPayload(task,action,null)',sandbox);
  const postponed=vm.runInContext("followThroughReminderPayload(task,action,'change-operation-2')",sandbox);
  assert.equal(original.scheduled_for,postponed.scheduled_for);
  assert.notEqual(original.dedupe_key,postponed.dedupe_key);
  assert.match(postponed.dedupe_key,/:r/);
  const change=appSource.slice(appSource.indexOf('async function changeFollowThroughAtomic'),appSource.indexOf('async function recordFollowThroughOutcomeAtomic'));
  assert.match(change,/var previous=[\s\S]*scheduleChanged=[\s\S]*scheduleChanged\?meta\.operationId:null/);
});
check('A28 trusted server time is bounded, expires, and never accepts extreme skew',()=>{
  const start=appSource.indexOf('var margServerClockOffsetMs='),stop=appSource.indexOf('async function authenticatedSupabaseFetchRaw',start);
  let now=Date.parse('2026-12-01T12:00:00.500Z');
  class FakeDate extends Date{static now(){return now;}}
  const sandbox={Date:FakeDate,Number,String};vm.createContext(sandbox);vm.runInContext(appSource.slice(start,stop),sandbox);
  sandbox.response={headers:{get:name=>name==='date'?new Date(now+5000).toUTCString():null}};
  assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()-100,Date.now()+100)',sandbox),true);
  assert.ok(Math.abs(vm.runInContext('margTrustedNowMs()',sandbox)-(now+4500))<20);
  now+=31*60*1000;
  assert.equal(vm.runInContext('margTrustedNowMs()',sandbox),now);
  sandbox.response={headers:{get:name=>name==='date'?new Date(now+25*60*60*1000).toUTCString():null}};
  assert.equal(vm.runInContext('margObserveServerClock(response,Date.now(),Date.now()+10)',sandbox),false);
});
check('A29 equivalent timestamp formats compare by instant and avoid false repair/reschedule',()=>{
  const harness=applicationCacheHarness([]);
  harness.cache({task:{id:'equivalent-time',client_ref:'equivalent-time',user_id:'user-one',goal_id:'goal-one',follow_through_version:1,updated_at:'2026-12-01T00:00:00Z',scheduled_for:'2026-12-02T10:00:00.000Z',action_payload:{followThrough:{checkInConsent:true,checkInAt:'2026-12-02T15:30:00+05:30'}}}});
  assert.equal(harness.sandbox.mentorExecutionLoop.tasks[0]._followThroughScheduleRepair,undefined);
  assert.equal(vm.runInContext("sameFollowThroughInstant('2026-12-02T10:00:00Z','2026-12-02T15:30:00+05:30')",harness.sandbox),true);
});
check('A30 stale, cached and less-accurate server-time observations cannot overwrite a good sample',()=>{
  const start=appSource.indexOf('var margServerClockOffsetMs='),stop=appSource.indexOf('async function authenticatedSupabaseFetchRaw',start);
  let now=Date.parse('2026-12-01T12:00:00.500Z');class FakeDate extends Date{static now(){return now;}}
  const sandbox={Date:FakeDate,Number,String};vm.createContext(sandbox);vm.runInContext(appSource.slice(start,stop),sandbox);
  const response=(date,age=null)=>({headers:{get:name=>name==='date'?new Date(date).toUTCString():name==='age'?age:null}});
  sandbox.response=response(now+5000);assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()-50,Date.now()+50)',sandbox),true);
  const accepted=vm.runInContext('margServerClockOffsetMs',sandbox);
  sandbox.response=response(now+6000);assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()-100,Date.now())',sandbox),false);
  sandbox.response=response(now+5000,'30');assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()+100,Date.now()+200)',sandbox),false);
  sandbox.response=response(now+20*60*1000);assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()+300,Date.now()+400)',sandbox),false);
  assert.equal(vm.runInContext('margServerClockOffsetMs',sandbox),accepted);
});
check('A31 a bad first server clock sample cannot lock out a later good sample',()=>{
  const start=appSource.indexOf('var margServerClockOffsetMs='),stop=appSource.indexOf('async function authenticatedSupabaseFetchRaw',start);
  let now=Date.parse('2026-12-03T10:00:00.500Z');class FakeDate extends Date{static now(){return now;}}
  const sandbox={Date:FakeDate,Number,String};vm.createContext(sandbox);vm.runInContext(appSource.slice(start,stop),sandbox);
  const response=(date,age=null)=>({headers:{get:name=>name==='date'?new Date(date).toUTCString():name==='age'?age:null}});
  sandbox.response=response(now-2*60*60*1000);
  assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()-50,Date.now()+50)',sandbox),false);
  sandbox.response=response(now);
  assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()+100,Date.now()+200)',sandbox),true);
  assert.ok(Math.abs(vm.runInContext('margServerClockOffsetMs',sandbox))<2000);
  sandbox.response=response(now-2*60*60*1000);
  assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()+300,Date.now()+400)',sandbox),false);
  assert.ok(Math.abs(vm.runInContext('margServerClockOffsetMs',sandbox))<2000);
  sandbox.response=response(now,'10');
  assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()+500,Date.now()+600)',sandbox),false);
});
check('A31b cached Date values cannot corroborate a large clock offset, while advancing skewed samples can',()=>{
  const start=appSource.indexOf('var margServerClockOffsetMs='),stop=appSource.indexOf('async function authenticatedSupabaseFetchRaw',start);
  let now=Date.parse('2026-12-04T10:00:00.500Z');class FakeDate extends Date{static now(){return now;}}
  const sandbox={Date:FakeDate,Number,String};vm.createContext(sandbox);vm.runInContext(appSource.slice(start,stop),sandbox);
  const response=(date,age=null)=>({headers:{get:name=>name==='date'?new Date(date).toUTCString():name==='age'?age:null}});
  const cachedDate=now-2*60*60*1000;
  sandbox.response=response(cachedDate);assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()-50,Date.now()+50)',sandbox),false);
  now+=3000;
  sandbox.response=response(cachedDate);assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()-50,Date.now()+50)',sandbox),false);
  now+=3000;
  sandbox.response=response(now);assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()-50,Date.now()+50)',sandbox),true);
  assert.ok(Math.abs(vm.runInContext('margServerClockOffsetMs',sandbox))<2000,'cached stale dates must not become trusted');

  const skewed={Date:FakeDate,Number,String};vm.createContext(skewed);vm.runInContext(appSource.slice(start,stop),skewed);
  now=Date.parse('2026-12-04T11:00:00.500Z');
  skewed.response=response(now+10*60*1000);assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()-50,Date.now()+50)',skewed),false);
  now+=6000;
  skewed.response=response(now+10*60*1000);assert.equal(vm.runInContext('margObserveServerClock(response,Date.now()-50,Date.now()+50)',skewed),true);
  assert.ok(Math.abs(vm.runInContext('margServerClockOffsetMs',skewed)-10*60*1000)<2000,'two advancing samples should learn genuine skew');
});
check('A32 reminder reschedule locks delivery rows and documents stuck-sending recovery',()=>{
  const change=sql.slice(sql.indexOf('create function public.change_follow_through_action'),sql.indexOf('create function public.review_follow_through_action'));
  assert.match(change,/select[\s\S]*from public\.push_notification_queue[\s\S]*for update/);
  assert.match(sql,/add column(?: if not exists)? claimed_at timestamptz/i);
  assert.match(sql,/before update of status on public\.push_notification_queue/i);
  assert.match(sql,/new\.claimed_at\s*:=\s*now\(\)/i);
  assert.match(sql,/coalesce\(claimed_at,\s*updated_at\)\s*<=\s*now\(\)-interval '15 minutes'/i);
  assert.match(rollback,/drop trigger if exists[^;]+on public\.push_notification_queue/i);
  assert.match(rollback,/drop function if exists private\.[a-z0-9_]+\(\)/i);
  assert.match(rollback,/drop column if exists claimed_at/i);
  assert.match(postAuditSql,/row lock|concurrent claim|stuck sending|lease/i);
  assert.match(postAuditSql,/claimed_at\s*=\s*null/i);
  assert.match(postAuditSql,/text-only[^\n]+status/i);
});
check('A33 every shell-level refusal is exercised before any psql invocation',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'marg-target-refusals-')),mock=path.join(directory,'psql-mock'),marker=path.join(directory,'invoked');
  try{
    fs.writeFileSync(mock,'#!/bin/sh\n: > "$MARG_PSQL_MARKER"\nexit 99\n',{mode:0o700});
    const common={...process.env,NODE_BIN:process.execPath,PSQL_BIN:mock,MARG_PSQL_MARKER:marker,DISPOSABLE_DATABASE_URL:'postgresql://tester@localhost/marg_atomic_test_guard',MARG_ALLOW_DISPOSABLE_DB_TESTS:'yes',MARG_DISPOSABLE_DATABASE_CONFIRM:'DESTROYABLE_LOCAL_TEST_DATABASE',MARG_DISPOSABLE_DATABASE_NAME:'marg_atomic_test_guard'};
    for(const remove of ['MARG_ALLOW_DISPOSABLE_DB_TESTS','MARG_DISPOSABLE_DATABASE_CONFIRM','MARG_DISPOSABLE_DATABASE_NAME']){
      fs.rmSync(marker,{force:true});const env={...common};delete env[remove];
      const child=spawnSync('bash',['supabase/tests/run_atomic_follow_through_postgres.sh'],{cwd:process.cwd(),encoding:'utf8',env});
      assert.notEqual(child.status,0);assert.equal(fs.existsSync(marker),false,remove+' refusal invoked psql');
    }
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

const USER='user-one',NOW='2026-11-30T10:00:00.000Z',LATER='2026-12-01T10:00:00.000Z';
const proposal={problem:'Reduce recurring handoff delay.',action:'Record five handoffs.',expectedResult:'Missing owners become visible.',measure:'Missing-owner count',checkInConsent:true,checkInAt:LATER};
const payload=F.taskPayload(USER,proposal,{approved:true,now:NOW,id:'stable-approval'}).value;
check('B1 identical logical operations produce identical application operation IDs',()=>{
  const a=F.operationMeta('approve',null,{client_ref:payload.client_ref},USER);
  const b=F.operationMeta('approve',null,{client_ref:payload.client_ref},USER);
  assert.equal(a.operationId,b.operationId);
  assert.ok(a.operationId.length>=16&&a.operationId.length<=180);
});
check('B2 operation IDs are owner-scoped before reaching the database',()=>{
  assert.notEqual(F.operationMeta('approve',null,{client_ref:payload.client_ref},USER).operationId,F.operationMeta('approve',null,{client_ref:payload.client_ref},'user-two').operationId);
});
await asyncCheck('B3 stale database conflicts are not converted into success',async()=>{
  const client=F.createClient({getUserId:()=>USER,changeAtomic:async()=>({conflict:true,error:'follow-through version conflict'})});
  const task={id:'task-one',user_id:USER,status:'in_progress',follow_through_version:3,...payload};
  const result=await client.change(task,{action:'Record six handoffs.'},NOW);
  assert.equal(result.state,'conflict');
});
await asyncCheck('B4 atomic approval errors never fall through to ordinary writes',async()=>{
  let ordinary=0;
  const client=F.createClient({getUserId:()=>USER,approveAtomic:async()=>({error:'queue failed'}),insertTask:async()=>{ordinary++;}});
  const result=await client.approve(proposal,{approved:true,now:NOW,id:'queue-failure'});
  assert.equal(result.state,'error');assert.equal(ordinary,0);
});

await new Promise(resolve=>setTimeout(resolve,0));
if(!process.exitCode)console.log(`RESULT ${passed} atomic follow-through checks passed (static SQL contract + mocked application paths; no PostgreSQL execution)`);
