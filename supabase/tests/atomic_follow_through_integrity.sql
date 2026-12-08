-- Atomic follow-through database behavior test.
-- Run only against an isolated disposable database after baseline + goals +
-- 20261130000200_atomic_follow_through.sql. The deliberate final exception
-- rolls back every test user, goal, task, attempt, queue row, trigger and edit.
do $test$
declare
  ua uuid:='fa000000-0000-4000-8000-00000000000a';
  ub uuid:='fb000000-0000-4000-8000-00000000000b';
  ga uuid; tb uuid; r jsonb; task_id uuid; v bigint; n int; report text:='';
  task jsonb; reminder jsonb; patch jsonb; attempt jsonb; reviewed jsonb;
begin
  if (select count(*) from auth.users)>50 then raise exception 'refusing to run: database does not look disposable'; end if;

  create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $f$
  begin
    perform set_config('role','authenticated',true);
    perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
  end $f$;
  create or replace function pg_temp.as_admin() returns void language plpgsql as $f$
  begin perform set_config('role','postgres',true);perform set_config('request.jwt.claims','',true);end $f$;
  create or replace function pg_temp.ok(label text,condition boolean) returns void language plpgsql as $f$
  begin
    if not coalesce(condition,false) then raise exception 'FAIL %',label; end if;
    perform set_config('marg.atomic.report',coalesce(current_setting('marg.atomic.report',true),'')||'PASS '||label||E'\n',true);
  end $f$;
  create or replace function pg_temp.expect_error(label text,statement text) returns void language plpgsql as $f$
  begin
    begin execute statement; raise exception 'statement unexpectedly succeeded';
    exception when others then
      if sqlerrm='statement unexpectedly succeeded' then raise; end if;
      perform set_config('marg.atomic.report',coalesce(current_setting('marg.atomic.report',true),'')||'PASS '||label||' ['||left(sqlerrm,80)||E']\n',true);
    end;
  end $f$;

  perform pg_temp.as_admin();
  insert into auth.users(id,aud,role,email) values
    (ua,'authenticated','authenticated','atomic-a@marg-test.invalid'),
    (ub,'authenticated','authenticated','atomic-b@marg-test.invalid');
  perform pg_temp.as_user(ua);
  insert into public.goals(user_id,kind,title) values(ua,'custom','Atomic follow-through goal') returning id into ga;

  task:=jsonb_build_object(
    'goal_id',ga,'client_ref','follow-through:atomic-approval-a','title','Record five customer handoffs',
    'objective','Find where handoff ownership is missing','success_metric','Count handoffs without an owner',
    'scheduled_for','2027-01-02T10:00:00Z','started_at','2027-01-01T10:00:00Z',
    'action_payload',jsonb_build_object('followThrough',jsonb_build_object(
      'version',1,'problem','Repeated handoff delay','action','Record five customer handoffs',
      'expectedResult','Missing owners become visible','measure','Missing-owner count',
      'checkInConsent',true,'checkInAt','2027-01-02T10:00:00Z','status','active'))
  );
  reminder:=jsonb_build_object('title','Check in on your agreed action','body','Review what happened with the five handoffs.',
    'target_path','/?tab=chat&followup={TASK_ID}','scheduled_for','2027-01-02T10:00:00Z',
    'dedupe_key','follow-through:atomic-a:2027-01-02T10:00');

  r:=public.approve_follow_through_action(task,reminder,'approve:atomic-user-a:0001');
  task_id:=(r#>>'{task,id}')::uuid;v:=(r#>>'{task,follow_through_version}')::bigint;
  perform pg_temp.ok('T1 approval writes task and reminder atomically',task_id is not null and r->'reminder' is not null and v=1);
  r:=public.approve_follow_through_action(task,reminder,'approve:atomic-user-a:0001');
  select count(*) into n from public.mentor_tasks where user_id=ua and client_ref='follow-through:atomic-approval-a';
  perform pg_temp.ok('T2 lost-response retry returns one task',n=1 and (r#>>'{task,id}')::uuid=task_id);
  select count(*) into n from public.push_notification_queue where user_id=ua and dedupe_key='follow-through:atomic-a:2027-01-02T10:00';
  perform pg_temp.ok('T3 reminder retry leaves one queue row',n=1);
  perform pg_temp.expect_error('T4 same operation id with conflicting request is rejected',format(
    'select public.approve_follow_through_action(%L::jsonb,%L::jsonb,%L)',task||jsonb_build_object('title','Different action'),reminder,'approve:atomic-user-a:0001'));

  perform pg_temp.as_user(ub);
  perform pg_temp.expect_error('T5 another user cannot reuse the operation id',format(
    'select public.approve_follow_through_action(%L::jsonb,%L::jsonb,%L)',task-'goal_id',reminder,'approve:atomic-user-a:0001'));
  perform pg_temp.expect_error('T6 another user cannot change the task',format(
    'select public.change_follow_through_action(%L,%L::jsonb,null,1,%L)',task_id,'{"status":"cancelled","action_payload":{"followThrough":{"checkInConsent":false}}}','change:cross-user:0001'));
  perform pg_temp.expect_error('T7 another user cannot approve against A goal',format(
    'select public.approve_follow_through_action(%L::jsonb,null,%L)',task||jsonb_build_object('action_payload',jsonb_build_object('followThrough',jsonb_build_object('checkInConsent',false))),'approve:cross-goal:0001'));

  perform pg_temp.as_user(ua);
  patch:=jsonb_build_object('title','Record six customer handoffs','objective','Find where handoff ownership is missing',
    'success_metric','Count handoffs without an owner','scheduled_for',null,'status','in_progress',
    'action_payload',jsonb_build_object('followThrough',jsonb_build_object('version',1,'problem','Repeated handoff delay',
      'action','Record six customer handoffs','expectedResult','Missing owners become visible','measure','Missing-owner count',
      'checkInConsent',false,'checkInAt',null,'status','active')));
  r:=public.change_follow_through_action(task_id,patch,null,1,'change:atomic-user-a:0001');
  perform pg_temp.ok('T8 valid edit increments the version',(r#>>'{task,follow_through_version}')::bigint=2);
  perform pg_temp.expect_error('T9 stale edit is rejected',format(
    'select public.change_follow_through_action(%L,%L::jsonb,null,1,%L)',task_id,patch,'change:atomic-user-a:stale'));
  perform pg_temp.expect_error('T10 invalid status transition is rejected',format(
    'select public.change_follow_through_action(%L,%L::jsonb,null,2,%L)',task_id,patch||jsonb_build_object('status','reviewed'),'change:atomic-user-a:bad-status'));
  select follow_through_version into v from public.mentor_tasks where id=task_id;
  perform pg_temp.ok('T11 rejected writes leave the current version unchanged',v=2);
  perform pg_temp.expect_error('T12 direct task mutation cannot bypass RPC validation',format(
    'with changed as (update public.mentor_tasks set status=''reviewed'' where id=%L returning 1) select 1/(select count(*) from changed)',task_id));
  perform pg_temp.expect_error('T13 direct queue update remains unavailable',format(
    'update public.push_notification_queue set status=''cancelled'' where user_id=%L',ua));

  -- A forced queue failure must roll back both the task and operation ledger.
  perform pg_temp.as_admin();
  create or replace function pg_temp.fail_queue_insert() returns trigger language plpgsql as $f$ begin raise exception 'forced queue insert failure';end $f$;
  create trigger atomic_test_queue_insert before insert on public.push_notification_queue for each row execute function pg_temp.fail_queue_insert();
  perform pg_temp.as_user(ua);
  perform pg_temp.expect_error('T14 queue failure rolls back approval',format(
    'select public.approve_follow_through_action(%L::jsonb,%L::jsonb,%L)',task||jsonb_build_object('client_ref','follow-through:rollback-approval'),reminder||jsonb_build_object('dedupe_key','follow-through:rollback-approval:0001'),'approve:rollback-user-a:0001'));
  perform pg_temp.as_admin();drop trigger atomic_test_queue_insert on public.push_notification_queue;
  select count(*) into n from public.mentor_tasks where client_ref='follow-through:rollback-approval';
  perform pg_temp.ok('T15 failed approval leaves no task',n=0);
  select count(*) into n from private.follow_through_operations where operation_id='approve:rollback-user-a:0001';
  perform pg_temp.ok('T16 failed approval leaves no operation record',n=0);

  -- A forced queue cancellation failure must roll back the task cancellation.
  create or replace function pg_temp.fail_queue_cancel() returns trigger language plpgsql as $f$ begin if new.status='cancelled' then raise exception 'forced queue cancel failure';end if;return new;end $f$;
  create trigger atomic_test_queue_cancel before update on public.push_notification_queue for each row execute function pg_temp.fail_queue_cancel();
  perform pg_temp.as_user(ua);
  patch:=jsonb_build_object('status','cancelled','scheduled_for',null,'action_payload',jsonb_build_object('followThrough',jsonb_build_object(
    'version',1,'problem','Repeated handoff delay','action','Record six customer handoffs','expectedResult','Missing owners become visible',
    'measure','Missing-owner count','checkInConsent',false,'checkInAt',null,'status','cancelled')));
  perform pg_temp.expect_error('T17 queue failure rolls back cancellation',format(
    'select public.change_follow_through_action(%L,%L::jsonb,null,2,%L)',task_id,patch,'cancel:rollback-user-a:0001'));
  perform pg_temp.as_admin();drop trigger atomic_test_queue_cancel on public.push_notification_queue;
  select count(*) into n from public.mentor_tasks where id=task_id and status='in_progress' and follow_through_version=2;
  perform pg_temp.ok('T18 failed cancellation preserves task state',n=1);

  perform pg_temp.as_user(ua);
  attempt:=jsonb_build_object('client_ref','follow-through:atomic-approval-a:outcome','evidence_summary','Two of six still lacked an owner.',
    'verdict','inconclusive','completed_at','2027-01-02T10:05:00Z','behaviour_data',jsonb_build_object(
      'followThroughEvidence',jsonb_build_object('outcome','mixed','kind','metric','measure','2 of 6','attribution','user_reported','recordedAt','2027-01-02T10:05:00Z')));
  reviewed:=jsonb_build_object('completed_at','2027-01-02T10:05:00Z','action_payload',jsonb_build_object('followThrough',jsonb_build_object(
    'version',1,'problem','Repeated handoff delay','action','Record six customer handoffs','expectedResult','Missing owners become visible',
    'measure','Missing-owner count','checkInConsent',false,'checkInAt',null,'status','reviewed')));
  r:=public.review_follow_through_action(task_id,attempt,reviewed,2,'review:atomic-user-a:0001');
  perform pg_temp.ok('T19 outcome and review commit together',r->'attempt' is not null and r#>>'{task,status}'='reviewed' and (r#>>'{task,follow_through_version}')::bigint=3);
  r:=public.review_follow_through_action(task_id,attempt,reviewed,2,'review:atomic-user-a:0001');
  select count(*) into n from public.mentor_task_attempts where user_id=ua and client_ref='follow-through:atomic-approval-a:outcome';
  perform pg_temp.ok('T20 lost-response outcome retry returns one attempt',n=1 and r->'attempt' is not null);
  perform pg_temp.expect_error('T21 direct attempt insertion cannot bypass the RPC',format(
    'insert into public.mentor_task_attempts(user_id,task_id,client_ref,behaviour_data) values(%L,%L,%L,%L::jsonb)',ua,task_id,'direct-follow-through-attempt','{"followThroughEvidence":{"outcome":"worked"}}'));

  perform pg_temp.as_admin();
  update private.follow_through_operations set expires_at=now()-interval '1 second' where operation_id='review:atomic-user-a:0001';
  perform pg_temp.as_user(ua);
  perform pg_temp.expect_error('T22 expired operation identifiers cannot be replayed',format(
    'select public.review_follow_through_action(%L,%L::jsonb,%L::jsonb,2,%L)',task_id,attempt,reviewed,'review:atomic-user-a:0001'));

  report:=current_setting('marg.atomic.report',true);
  raise exception E'ATOMIC FOLLOW-THROUGH TEST RESULTS (all changes rolled back)\n%',report;
end $test$;
