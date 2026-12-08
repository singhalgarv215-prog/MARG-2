-- Atomic follow-through persistence.
--
-- REQUIRED PREDECESSORS: 20261104000100_goals_foundation.sql adds goals plus
-- the goal_id ownership columns used below; 20261106000100_prerollout_hardening.sql
-- adds the archived-goal guard used by the bounded backfill. This file fails
-- closed when those contracts are absent; it never guesses that a deployed
-- database already has them.
--
-- The public RPCs are SECURITY DEFINER because authenticated users deliberately
-- do not receive UPDATE on push_notification_queue. Each RPC therefore repeats
-- authentication, ownership and goal checks explicitly, uses an empty
-- search_path, and is the only write path for follow-through rows. Ordinary
-- mentor tasks and ordinary notifications retain their existing RLS paths.

-- The migration runner MUST wrap this file in one transaction (the disposable
-- runner uses `psql -1`). SAVEPOINT is an executable fail-closed assertion of
-- that contract: an autocommit/file-per-statement runner stops here before any
-- schema change. The file deliberately does not issue BEGIN/COMMIT, so it can
-- neither nest nor prematurely close the Supabase runner's transaction. The
-- five-second timeout is local to that transaction, so it cannot alter a
-- pooled/session connection after the migration finishes. ACCESS EXCLUSIVE is
-- still required while the
-- archived-goal guard is disabled; if another transaction holds a conflicting
-- lock for five seconds, PostgreSQL aborts this migration instead of queuing it
-- indefinitely. The operator must inspect the blocker and retry manually in a
-- quiet window; there is deliberately no automatic retry loop.
savepoint marg_atomic_follow_through_migration;
set local lock_timeout = '5s';

do $preflight$
begin
  if to_regclass('public.goals') is null
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='mentor_tasks' and column_name='goal_id')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='mentor_task_attempts' and column_name='goal_id')
     or not exists (select 1 from pg_constraint where conname='mentor_tasks_goal_owner_fk' and conrelid='public.mentor_tasks'::regclass)
     or not exists (select 1 from pg_constraint where conname='mentor_task_attempts_goal_owner_fk' and conrelid='public.mentor_task_attempts'::regclass) then
    raise exception 'atomic follow-through requires 20261104000100_goals_foundation.sql (goals, goal_id columns and owner constraints)';
  end if;
  if to_regclass('public.push_notification_queue') is null
     or not exists (select 1 from pg_constraint where conname='push_notification_queue_user_id_dedupe_key_key' and conrelid='public.push_notification_queue'::regclass) then
    raise exception 'atomic follow-through requires the owned push queue and (user_id, dedupe_key) uniqueness contract';
  end if;
  if not exists (
    select 1 from pg_trigger
     where tgrelid='public.mentor_tasks'::regclass
       and tgname='mentor_tasks_archived_guard' and not tgisinternal
       and tgenabled in ('O','R','A')
  ) then
    raise exception 'atomic follow-through requires 20261106000100_prerollout_hardening.sql with an enabled mentor_tasks_archived_guard';
  end if;
end $preflight$;

alter table public.mentor_tasks
  add column follow_through_version bigint not null default 0,
  add constraint mentor_tasks_follow_through_version_check check (follow_through_version >= 0);
-- Existing locally persisted follow-through rows enter the versioned contract
-- at version 1; unrelated mentor tasks remain at 0. The archived-goal guard
-- correctly rejects ordinary task updates for archived goals, including this
-- one. Take an ACCESS EXCLUSIVE lock before disabling only that guard for this
-- bounded migration update. The lock prevents an application write from
-- slipping through while the trigger is disabled. The lock is attempted before
-- the trigger is changed, and the migration runner transaction covers the file. A
-- lock timeout therefore occurs with the guard still enabled. The DO exception
-- path also explicitly restores the guard for any later backfill failure; the
-- outer transaction supplies a second rollback boundary.
do $backfill$
declare original_trigger_mode "char";
begin
  execute 'lock table public.mentor_tasks in access exclusive mode';
  select tgenabled into original_trigger_mode from pg_trigger
   where tgrelid='public.mentor_tasks'::regclass and tgname='mentor_tasks_archived_guard' and not tgisinternal;
  if original_trigger_mode not in ('O','R','A') then raise exception 'mentor_tasks_archived_guard is not enabled'; end if;
  execute 'alter table public.mentor_tasks disable trigger mentor_tasks_archived_guard';
  update public.mentor_tasks set follow_through_version=1
   where action_payload ? 'followThrough';
  execute case original_trigger_mode when 'R' then 'alter table public.mentor_tasks enable replica trigger mentor_tasks_archived_guard'
                                     when 'A' then 'alter table public.mentor_tasks enable always trigger mentor_tasks_archived_guard'
                                     else 'alter table public.mentor_tasks enable trigger mentor_tasks_archived_guard' end;
exception when others then
  if original_trigger_mode='R' then execute 'alter table public.mentor_tasks enable replica trigger mentor_tasks_archived_guard';
  elsif original_trigger_mode='A' then execute 'alter table public.mentor_tasks enable always trigger mentor_tasks_archived_guard';
  else execute 'alter table public.mentor_tasks enable trigger mentor_tasks_archived_guard';
  end if;
  raise;
end $backfill$;

-- Delivery claims have a database-owned timestamp. The worker only has to
-- move a row to `sending`; this trigger stamps both the generic modification
-- time and the lease start in the same statement, so recovery does not depend
-- on an unseen worker remembering to update `updated_at` itself.
alter table public.push_notification_queue
  add column claimed_at timestamptz;

create or replace function private.stamp_push_notification_delivery_claim()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if old.status is distinct from new.status then
    new.updated_at:=now();
    if new.status='sending' then new.claimed_at:=now(); end if;
  end if;
  return new;
end $$;

drop trigger if exists push_notification_queue_claim_stamp on public.push_notification_queue;
create trigger push_notification_queue_claim_stamp
before update of status on public.push_notification_queue
for each row execute function private.stamp_push_notification_delivery_claim();

-- A global operation id cannot be replayed by a different account. Request
-- payload equality distinguishes a true retry from a conflicting reuse. Rows
-- remain after expiry so an expired identifier can never be recycled.
create table private.follow_through_operations (
  operation_id text primary key check (length(operation_id) between 16 and 180),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid,
  operation_kind text not null check (operation_kind in ('approve','change','review','prompt')),
  request_payload jsonb not null check (jsonb_typeof(request_payload)='object'),
  status text not null default 'pending' check (status in ('pending','completed')),
  result_payload jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz not null default (now() + interval '30 days'),
  -- Intentional privacy lifecycle: deleting a task also removes its operation
  -- payload/history. This sacrifices replay/audit history after task deletion,
  -- but avoids retaining a user's deleted action through this internal ledger.
  -- Changing that trade-off requires a separately reviewed retention design.
  constraint follow_through_operations_task_owner_fk foreign key (user_id,task_id)
    references public.mentor_tasks(user_id,id) on delete cascade,
  check ((status='pending' and result_payload is null and completed_at is null)
      or (status='completed' and result_payload is not null and completed_at is not null))
);
alter table private.follow_through_operations enable row level security;
revoke all on private.follow_through_operations from public,anon,authenticated;

create or replace function private.claim_follow_through_operation(
  p_user uuid,p_operation_id text,p_kind text,p_request jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare op private.follow_through_operations;
begin
  if p_user is null then raise exception 'authentication required'; end if;
  if p_operation_id is null or length(p_operation_id) not between 16 and 180 then
    raise exception 'a stable operation identifier is required';
  end if;
  if p_kind not in ('approve','change','review','prompt') then raise exception 'invalid operation kind'; end if;
  if jsonb_typeof(p_request) is distinct from 'object' then raise exception 'invalid operation request'; end if;

  insert into private.follow_through_operations(operation_id,user_id,operation_kind,request_payload)
  values(p_operation_id,p_user,p_kind,p_request)
  on conflict(operation_id) do nothing
  returning * into op;
  if found then return jsonb_build_object('replay',false); end if;

  -- A concurrent insert with the same key blocks above until it commits. The
  -- lock below then returns its completed result or rejects a conflicting use.
  select * into op from private.follow_through_operations where operation_id=p_operation_id for update;
  if not found or op.user_id<>p_user then raise exception 'operation identifier unavailable'; end if;
  if op.operation_kind<>p_kind or op.request_payload<>p_request then
    raise exception 'operation identifier conflicts with a different request';
  end if;
  if op.expires_at<=now() then raise exception 'operation identifier expired; submit a new operation identifier'; end if;
  if op.status<>'completed' or op.result_payload is null then raise exception 'operation is not replayable'; end if;
  return jsonb_build_object('replay',true,'result',op.result_payload);
end $$;

create or replace function private.complete_follow_through_operation(
  p_user uuid,p_operation_id text,p_task_id uuid,p_result jsonb
) returns void language plpgsql security invoker set search_path='' as $$
begin
  update private.follow_through_operations
     set task_id=p_task_id,status='completed',result_payload=p_result,completed_at=now()
   where operation_id=p_operation_id and user_id=p_user and status='pending';
  if not found then raise exception 'operation completion failed'; end if;
end $$;

-- Follow-through rows cannot be inserted or mutated through the generic Data
-- API. The privileged RPCs below are the sole path, so transition, version and
-- transaction checks cannot be bypassed. Ordinary rows keep their old access.
drop policy if exists mentor_tasks_insert_own on public.mentor_tasks;
drop policy if exists mentor_tasks_update_own on public.mentor_tasks;
drop policy if exists mentor_tasks_delete_own on public.mentor_tasks;
create policy mentor_tasks_insert_own on public.mentor_tasks for insert to authenticated
  with check (user_id=(select auth.uid()) and not (action_payload ? 'followThrough'));
create policy mentor_tasks_update_own on public.mentor_tasks for update to authenticated
  using (user_id=(select auth.uid()) and not (action_payload ? 'followThrough'))
  with check (user_id=(select auth.uid()) and not (action_payload ? 'followThrough'));
create policy mentor_tasks_delete_own on public.mentor_tasks for delete to authenticated
  using (user_id=(select auth.uid()) and not (action_payload ? 'followThrough'));

drop policy if exists mentor_task_attempts_insert_own on public.mentor_task_attempts;
drop policy if exists mentor_task_attempts_update_own on public.mentor_task_attempts;
drop policy if exists mentor_task_attempts_delete_own on public.mentor_task_attempts;
create policy mentor_task_attempts_insert_own on public.mentor_task_attempts for insert to authenticated
  with check (user_id=(select auth.uid())
    and not (behaviour_data ? 'followThroughEvidence')
    and not exists (select 1 from public.mentor_tasks t where t.id=mentor_task_attempts.task_id and t.user_id=mentor_task_attempts.user_id and t.action_payload ? 'followThrough'));
create policy mentor_task_attempts_update_own on public.mentor_task_attempts for update to authenticated
  using (user_id=(select auth.uid())
    and not (behaviour_data ? 'followThroughEvidence')
    and not exists (select 1 from public.mentor_tasks t where t.id=mentor_task_attempts.task_id and t.user_id=mentor_task_attempts.user_id and t.action_payload ? 'followThrough'))
  with check (user_id=(select auth.uid())
    and not (behaviour_data ? 'followThroughEvidence')
    and not exists (select 1 from public.mentor_tasks t where t.id=mentor_task_attempts.task_id and t.user_id=mentor_task_attempts.user_id and t.action_payload ? 'followThrough'));
create policy mentor_task_attempts_delete_own on public.mentor_task_attempts for delete to authenticated
  using (user_id=(select auth.uid())
    and not (behaviour_data ? 'followThroughEvidence')
    and not exists (select 1 from public.mentor_tasks t where t.id=mentor_task_attempts.task_id and t.user_id=mentor_task_attempts.user_id and t.action_payload ? 'followThrough'));

drop policy if exists push_notification_queue_insert_own on public.push_notification_queue;
drop policy if exists push_notification_queue_delete_own on public.push_notification_queue;
create policy push_notification_queue_insert_own on public.push_notification_queue for insert to authenticated
  with check (user_id=(select auth.uid()) and status='pending' and attempt_count=0 and dedupe_key not like 'follow-through:%');
create policy push_notification_queue_delete_own on public.push_notification_queue for delete to authenticated
  using (user_id=(select auth.uid()) and dedupe_key not like 'follow-through:%');

drop function if exists public.approve_follow_through_action(jsonb,jsonb);
drop function if exists public.change_follow_through_action(uuid,jsonb,jsonb);
drop function if exists public.review_follow_through_action(uuid,jsonb,jsonb);

create function public.approve_follow_through_action(
  p_task jsonb,p_reminder jsonb,p_operation_id text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=(select auth.uid()); t public.mentor_tasks; q public.push_notification_queue;
  g uuid:=nullif(p_task->>'goal_id','')::uuid; claim jsonb; result jsonb; request jsonb;
  wants_reminder boolean:=coalesce((p_task#>>'{action_payload,followThrough,checkInConsent}')::boolean,false);
begin
  if u is null then raise exception 'authentication required'; end if;
  if jsonb_typeof(p_task#>'{action_payload,followThrough}') is distinct from 'object' then raise exception 'invalid follow-through action'; end if;
  if g is not null and not exists(select 1 from public.goals where id=g and user_id=u and archived_at is null) then raise exception 'owned active goal not found'; end if;
  if wants_reminder<> (p_reminder is not null) then raise exception 'reminder consent and reminder payload must agree'; end if;
  if p_reminder is not null and coalesce(p_reminder->>'dedupe_key','') not like 'follow-through:%' then raise exception 'invalid follow-through reminder key'; end if;
  if p_reminder is not null and ((p_task->>'scheduled_for')::timestamptz is distinct from (p_reminder->>'scheduled_for')::timestamptz
      or position('followup={TASK_ID}' in coalesce(p_reminder->>'target_path',''))=0) then
    raise exception 'reminder schedule or target does not match the action';
  end if;

  request:=jsonb_build_object(
    'client_ref',p_task->>'client_ref','goal_id',p_task->>'goal_id','title',p_task->>'title',
    'objective',p_task->>'objective','success_metric',p_task->>'success_metric',
    'action',(p_task#>'{action_payload,followThrough}')-'approvedAt','reminder',p_reminder
  );
  claim:=private.claim_follow_through_operation(u,p_operation_id,'approve',request);
  if (claim->>'replay')::boolean then return claim->'result'; end if;

  insert into public.mentor_tasks(user_id,goal_id,diagnosis_id,client_ref,section,topic,task_type,title,objective,success_metric,destination,duration_minutes,artifact_ref,action_payload,scheduled_for,status,started_at,completed_at,reviewed_at,updated_at,follow_through_version)
  values(u,g,null,p_task->>'client_ref','general',null,'reflection',p_task->>'title',p_task->>'objective',p_task->>'success_metric','chat',null,null,p_task->'action_payload',(p_task->>'scheduled_for')::timestamptz,'in_progress',coalesce((p_task->>'started_at')::timestamptz,now()),null,null,now(),1)
  on conflict(user_id,client_ref) do nothing returning * into t;
  if not found then
    select * into t from public.mentor_tasks where user_id=u and client_ref=p_task->>'client_ref' for update;
    if not found or not (t.action_payload ? 'followThrough')
       or t.goal_id is distinct from g or t.title is distinct from p_task->>'title'
       or t.objective is distinct from p_task->>'objective' or t.success_metric is distinct from p_task->>'success_metric' then
      raise exception 'client reference conflicts with another task';
    end if;
  end if;

  if p_reminder is not null then
    insert into public.push_notification_queue(user_id,kind,title,body,target_path,scheduled_for,status,dedupe_key,attempt_count)
    values(u,'general',p_reminder->>'title',p_reminder->>'body',replace(p_reminder->>'target_path','{TASK_ID}',t.id::text),(p_reminder->>'scheduled_for')::timestamptz,'pending',p_reminder->>'dedupe_key',0)
    on conflict(user_id,dedupe_key) do update set
      title=case when public.push_notification_queue.status='pending' then excluded.title else public.push_notification_queue.title end,
      body=case when public.push_notification_queue.status='pending' then excluded.body else public.push_notification_queue.body end,
      target_path=case when public.push_notification_queue.status='pending' then excluded.target_path else public.push_notification_queue.target_path end,
      scheduled_for=case when public.push_notification_queue.status='pending' then excluded.scheduled_for else public.push_notification_queue.scheduled_for end,
      status=public.push_notification_queue.status,
      attempt_count=public.push_notification_queue.attempt_count,
      updated_at=case when public.push_notification_queue.status='pending' then now() else public.push_notification_queue.updated_at end
    returning * into q;
  end if;
  result:=jsonb_build_object('task',to_jsonb(t),'reminder',case when q.id is null then null else to_jsonb(q) end);
  perform private.complete_follow_through_operation(u,p_operation_id,t.id,result);
  return result;
end $$;

create function public.change_follow_through_action(
  p_task_id uuid,p_patch jsonb,p_reminder jsonb,p_expected_version bigint,p_operation_id text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=(select auth.uid()); old public.mentor_tasks; t public.mentor_tasks; q public.push_notification_queue;
  claim jsonb; result jsonb; request jsonb; normalized_patch jsonb; next_status text; next_action jsonb;
  wants_reminder boolean; reminder_schedule_changed boolean;
begin
  if u is null then raise exception 'authentication required'; end if;
  normalized_patch:=p_patch-'updated_at';
  if jsonb_typeof(normalized_patch#>'{action_payload,followThrough}')='object' then
    normalized_patch:=jsonb_set(normalized_patch,'{action_payload,followThrough}',(normalized_patch#>'{action_payload,followThrough}')-'cancelledAt',false);
  end if;
  request:=jsonb_build_object('task_id',p_task_id,'expected_version',p_expected_version,'patch',normalized_patch,'reminder',p_reminder);
  claim:=private.claim_follow_through_operation(u,p_operation_id,'change',request);
  if (claim->>'replay')::boolean then return claim->'result'; end if;

  select * into old from public.mentor_tasks
   where id=p_task_id and user_id=u and action_payload ? 'followThrough' for update;
  if not found then raise exception 'owned follow-through action not found'; end if;
  if old.follow_through_version<>p_expected_version then
    raise exception 'follow-through version conflict: expected %, current %',p_expected_version,old.follow_through_version using errcode='40001';
  end if;
  next_status:=coalesce(p_patch->>'status',old.status);
  if not ((old.status='ready' and next_status in ('ready','in_progress','cancelled'))
       or (old.status='in_progress' and next_status in ('in_progress','cancelled'))) then
    raise exception 'invalid follow-through status transition: % to %',old.status,next_status;
  end if;
  next_action:=coalesce(p_patch->'action_payload',old.action_payload);
  if jsonb_typeof(next_action->'followThrough') is distinct from 'object' then raise exception 'follow-through action payload cannot be removed'; end if;
  wants_reminder:=next_status<>'cancelled' and coalesce((next_action#>>'{followThrough,checkInConsent}')::boolean,false);
  if wants_reminder<> (p_reminder is not null) then raise exception 'reminder consent and reminder payload must agree'; end if;
  if p_reminder is not null and coalesce(p_reminder->>'dedupe_key','') not like 'follow-through:%' then raise exception 'invalid follow-through reminder key'; end if;
  if p_reminder is not null and ((p_patch->>'scheduled_for')::timestamptz is distinct from (p_reminder->>'scheduled_for')::timestamptz
      or position('followup='||p_task_id::text in coalesce(p_reminder->>'target_path',''))=0) then
    raise exception 'reminder schedule or target does not match the action';
  end if;

  -- Serialize with a delivery claim before deciding whether a schedule may be
  -- replaced. The database trigger stamps claimed_at whenever a worker changes
  -- status to `sending`; the worker need not manage a timestamp itself. A claim
  -- older than 15 minutes is a crashed-worker lease, is retained as failed
  -- history, and no longer blocks rescheduling forever.
  if old.scheduled_for is distinct from (case when p_patch ? 'scheduled_for' then (p_patch->>'scheduled_for')::timestamptz else old.scheduled_for end) then
    perform 1 from public.push_notification_queue
     where user_id=u and status in ('pending','sending')
       and target_path ~ ('([?&])followup='||old.id::text||'(&|$)')
     for update;
    update public.push_notification_queue set
      status='failed',last_error='delivery lease expired before reschedule',updated_at=now()
     where user_id=u and status='sending' and coalesce(claimed_at,updated_at)<=now()-interval '15 minutes'
       and target_path ~ ('([?&])followup='||old.id::text||'(&|$)');
    if exists(
      select 1 from public.push_notification_queue
       where user_id=u and status='sending'
         and target_path ~ ('([?&])followup='||old.id::text||'(&|$)')
    ) then
      raise exception 'reminder delivery is in progress; retry rescheduling after delivery settles' using errcode='40001';
    end if;
  end if;

  update public.mentor_tasks set
    title=coalesce(p_patch->>'title',title),objective=coalesce(p_patch->>'objective',objective),success_metric=coalesce(p_patch->>'success_metric',success_metric),
    scheduled_for=case when p_patch ? 'scheduled_for' then (p_patch->>'scheduled_for')::timestamptz else scheduled_for end,
    status=next_status,action_payload=next_action,updated_at=now(),follow_through_version=follow_through_version+1
  where id=p_task_id and user_id=u and follow_through_version=p_expected_version returning * into t;
  if not found then raise exception 'follow-through version conflict' using errcode='40001'; end if;

  reminder_schedule_changed:=old.scheduled_for is distinct from t.scheduled_for;
  -- Text-only edits leave the existing delivery lifecycle untouched. Cancel an
  -- old pending row only when its schedule is replaced or consent/action state
  -- removes the reminder. Sending/sent rows are historical delivery records.
  if reminder_schedule_changed or p_reminder is null or t.status='cancelled' then
    update public.push_notification_queue set status='cancelled',updated_at=now()
     where user_id=u and status='pending' and target_path ~ ('([?&])followup='||old.id::text||'(&|$)');
  end if;
  -- A delivered/claimed row is immutable history. A postponed action must use
  -- a fresh idempotency key for its replacement reminder; otherwise an UPSERT
  -- would appear successful while retaining the old delivery and old time.
  if reminder_schedule_changed and p_reminder is not null and exists(
    select 1 from public.push_notification_queue
     where user_id=u and dedupe_key=p_reminder->>'dedupe_key'
       and status in ('sending','sent')
       and scheduled_for is distinct from (p_reminder->>'scheduled_for')::timestamptz
  ) then
    raise exception 'rescheduled reminder key conflicts with delivered history' using errcode='23505';
  end if;
  -- Text-only edits address the actual pending row by task + schedule, rather
  -- than reconstructing its dedupe key. A prior postponement deliberately
  -- adds a revision suffix, so key reconstruction would otherwise miss it.
  -- Terminal and claimed rows remain immutable delivery history.
  if p_reminder is not null and t.status<>'cancelled' and not reminder_schedule_changed then
    update public.push_notification_queue set
      title=p_reminder->>'title',body=p_reminder->>'body',target_path=p_reminder->>'target_path',updated_at=now()
     where user_id=u and status='pending'
       and scheduled_for=(p_reminder->>'scheduled_for')::timestamptz
       and target_path ~ ('([?&])followup='||old.id::text||'(&|$)')
     returning * into q;
  end if;

  -- Only a real schedule change may create a replacement reminder. Deleted or
  -- terminal rows at an unchanged schedule are never silently recreated.
  if p_reminder is not null and t.status<>'cancelled' and reminder_schedule_changed then
    insert into public.push_notification_queue(user_id,kind,title,body,target_path,scheduled_for,status,dedupe_key,attempt_count)
    values(u,'general',p_reminder->>'title',p_reminder->>'body',p_reminder->>'target_path',(p_reminder->>'scheduled_for')::timestamptz,'pending',p_reminder->>'dedupe_key',0)
    on conflict(user_id,dedupe_key) do update set
      title=case
        when public.push_notification_queue.status in ('pending','cancelled','failed') then excluded.title
        else public.push_notification_queue.title
      end,
      body=case
        when public.push_notification_queue.status in ('pending','cancelled','failed') then excluded.body
        else public.push_notification_queue.body
      end,
      target_path=case
        when public.push_notification_queue.status in ('pending','cancelled','failed') then excluded.target_path
        else public.push_notification_queue.target_path
      end,
      scheduled_for=case
        when public.push_notification_queue.status in ('pending','cancelled','failed') then excluded.scheduled_for
        else public.push_notification_queue.scheduled_for
      end,
      status=case
        when public.push_notification_queue.status in ('pending','cancelled','failed') then 'pending'
        else public.push_notification_queue.status
      end,
      attempt_count=case
        when public.push_notification_queue.status in ('cancelled','failed') then 0
        else public.push_notification_queue.attempt_count
      end,
      updated_at=now()
    returning * into q;
  end if;
  result:=jsonb_build_object('task',to_jsonb(t),'reminder',case when q.id is null then null else to_jsonb(q) end);
  perform private.complete_follow_through_operation(u,p_operation_id,t.id,result);
  return result;
end $$;

create function public.review_follow_through_action(
  p_task_id uuid,p_attempt jsonb,p_task_patch jsonb,p_expected_version bigint,p_operation_id text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=(select auth.uid()); old public.mentor_tasks; a public.mentor_task_attempts; t public.mentor_tasks;
  claim jsonb; result jsonb; request jsonb; evidence jsonb;
begin
  if u is null then raise exception 'authentication required'; end if;
  evidence:=coalesce(p_attempt->'behaviour_data','{}'::jsonb);
  if jsonb_typeof(evidence#>'{followThroughEvidence}')='object' then
    evidence:=jsonb_set(evidence,'{followThroughEvidence}',(evidence#>'{followThroughEvidence}')-'recordedAt',false);
  end if;
  request:=jsonb_build_object('task_id',p_task_id,'expected_version',p_expected_version,'client_ref',p_attempt->>'client_ref','behaviour_data',evidence,'evidence_summary',p_attempt->>'evidence_summary','verdict',p_attempt->>'verdict');
  claim:=private.claim_follow_through_operation(u,p_operation_id,'review',request);
  if (claim->>'replay')::boolean then return claim->'result'; end if;

  select * into old from public.mentor_tasks
   where id=p_task_id and user_id=u and action_payload ? 'followThrough' for update;
  if not found then raise exception 'owned follow-through action not found'; end if;
  if old.follow_through_version<>p_expected_version then
    raise exception 'follow-through version conflict: expected %, current %',p_expected_version,old.follow_through_version using errcode='40001';
  end if;
  if old.status not in ('ready','in_progress','evidence_ready') then
    raise exception 'invalid follow-through status transition: % to reviewed',old.status;
  end if;
  if nullif(p_attempt->>'client_ref','') is null then raise exception 'stable outcome reference required'; end if;
  if jsonb_typeof(p_attempt#>'{behaviour_data,followThroughEvidence}') is distinct from 'object' then raise exception 'follow-through evidence is required'; end if;
  if jsonb_typeof(p_task_patch#>'{action_payload,followThrough}') is distinct from 'object' then raise exception 'reviewed follow-through state is required'; end if;

  insert into public.mentor_task_attempts(user_id,goal_id,task_id,client_ref,behaviour_data,evidence_summary,verdict,started_at,completed_at,reviewed_at,updated_at)
  values(u,old.goal_id,old.id,p_attempt->>'client_ref',coalesce(p_attempt->'behaviour_data','{}'::jsonb),p_attempt->>'evidence_summary',p_attempt->>'verdict',old.started_at,coalesce((p_attempt->>'completed_at')::timestamptz,now()),now(),now())
  on conflict(user_id,client_ref) do nothing returning * into a;
  if not found then
    select * into a from public.mentor_task_attempts where user_id=u and client_ref=p_attempt->>'client_ref' for update;
    if not found or a.task_id<>old.id or a.behaviour_data is distinct from coalesce(p_attempt->'behaviour_data','{}'::jsonb)
       or a.evidence_summary is distinct from p_attempt->>'evidence_summary' or a.verdict is distinct from p_attempt->>'verdict' then
      raise exception 'outcome reference conflicts with another attempt';
    end if;
  end if;

  update public.mentor_tasks set status='reviewed',completed_at=coalesce((p_task_patch->>'completed_at')::timestamptz,now()),reviewed_at=now(),
    action_payload=p_task_patch->'action_payload',updated_at=now(),follow_through_version=follow_through_version+1
   where id=old.id and user_id=u and follow_through_version=p_expected_version returning * into t;
  if not found then raise exception 'follow-through version conflict' using errcode='40001'; end if;
  update public.push_notification_queue set status='cancelled',updated_at=now()
   where user_id=u and status='pending' and target_path ~ ('([?&])followup='||old.id::text||'(&|$)');
  result:=jsonb_build_object('task',to_jsonb(t),'attempt',to_jsonb(a));
  perform private.complete_follow_through_operation(u,p_operation_id,t.id,result);
  return result;
end $$;

create function public.prompt_follow_through_action(
  p_task_id uuid,p_expected_version bigint,p_operation_id text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); old public.mentor_tasks; t public.mentor_tasks; claim jsonb; result jsonb; request jsonb;
begin
  if u is null then raise exception 'authentication required'; end if;
  request:=jsonb_build_object('task_id',p_task_id,'expected_version',p_expected_version);
  claim:=private.claim_follow_through_operation(u,p_operation_id,'prompt',request);
  if (claim->>'replay')::boolean then return claim->'result'; end if;
  select * into old from public.mentor_tasks where id=p_task_id and user_id=u and action_payload ? 'followThrough' for update;
  if not found then raise exception 'owned follow-through action not found'; end if;
  if old.follow_through_version<>p_expected_version then raise exception 'follow-through version conflict' using errcode='40001'; end if;
  if old.status not in ('ready','in_progress') then raise exception 'inactive follow-through action cannot be prompted'; end if;
  -- Prompting is delivery metadata, not a substantive user edit. Keep the task
  -- version stable so a check-in shown in another tab cannot invalidate an
  -- otherwise current edit or review. jsonb_set changes only this leaf and
  -- therefore never writes a stale client copy over concurrent action content.
  update public.mentor_tasks set
    action_payload=jsonb_set(action_payload,'{followThrough,lastPromptedAt}',to_jsonb(now()),true),
    updated_at=now()
   where id=old.id and user_id=u and follow_through_version=p_expected_version returning * into t;
  if not found then raise exception 'follow-through version conflict' using errcode='40001'; end if;
  result:=jsonb_build_object('task',to_jsonb(t));
  perform private.complete_follow_through_operation(u,p_operation_id,t.id,result);
  return result;
end $$;

revoke all on function public.approve_follow_through_action(jsonb,jsonb,text),public.change_follow_through_action(uuid,jsonb,jsonb,bigint,text),public.review_follow_through_action(uuid,jsonb,jsonb,bigint,text),public.prompt_follow_through_action(uuid,bigint,text) from public,anon;
grant execute on function public.approve_follow_through_action(jsonb,jsonb,text),public.change_follow_through_action(uuid,jsonb,jsonb,bigint,text),public.review_follow_through_action(uuid,jsonb,jsonb,bigint,text),public.prompt_follow_through_action(uuid,bigint,text) to authenticated;
revoke all on function private.claim_follow_through_operation(uuid,text,text,jsonb),private.complete_follow_through_operation(uuid,text,uuid,jsonb) from public,anon,authenticated;

release savepoint marg_atomic_follow_through_migration;
