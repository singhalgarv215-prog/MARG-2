-- N1-N4 regression cases for an isolated disposable PostgreSQL database.
-- Apply baseline + goal migrations + 20261130000200_atomic_follow_through.sql
-- first. The deliberate final exception rolls back every fixture and mutation.
-- This file has not been represented as executed unless a PostgreSQL result is
-- attached separately.
do $test$
declare
  u uuid := 'fc000000-0000-4000-8000-00000000000c';
  active_goal uuid; archived_goal uuid; active_backfill uuid; archived_backfill uuid;
  task_id uuid; version bigint; result jsonb; task jsonb; reminder jsonb; patch jsonb;
  queue_status text; queue_body text; old_key text; new_key text; count_rows integer; report text := '';
begin
  if (select count(*) from auth.users) > 50 then
    raise exception 'refusing to run: database does not look disposable';
  end if;

  create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
  begin
    perform set_config('role','authenticated',true);
    perform set_config('request.jwt.claims',json_build_object('sub',uid,'role','authenticated')::text,true);
  end $f$;
  create or replace function pg_temp.as_admin() returns void language plpgsql as $f$
  begin
    perform set_config('role','postgres',true);
    perform set_config('request.jwt.claims','',true);
  end $f$;
  create or replace function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $f$
  begin
    if not coalesce(condition,false) then raise exception 'FAIL %',label; end if;
    perform set_config('marg.atomic.post_audit_report',coalesce(current_setting('marg.atomic.post_audit_report',true),'')||'PASS '||label||E'\n',true);
  end $f$;
  create or replace function pg_temp.expect_error(label text, statement text) returns void language plpgsql as $f$
  begin
    begin
      execute statement;
      raise exception 'statement unexpectedly succeeded';
    exception when others then
      if sqlerrm='statement unexpectedly succeeded' then raise; end if;
      perform set_config('marg.atomic.post_audit_report',coalesce(current_setting('marg.atomic.post_audit_report',true),'')||'PASS '||label||' ['||left(sqlerrm,80)||E']\n',true);
    end;
  end $f$;

  perform pg_temp.as_admin();
  insert into auth.users(id,aud,role,email)
  values(u,'authenticated','authenticated','atomic-post-audit@marg-test.invalid');
  perform pg_temp.as_user(u);
  insert into public.goals(user_id,kind,title) values(u,'custom','Active backfill goal') returning id into active_goal;
  insert into public.goals(user_id,kind,title) values(u,'custom','Archived backfill goal') returning id into archived_goal;

  -- Simulate pre-versioning follow-through rows. Insert while both goals are
  -- active, then archive one so the real archived-goal guard is exercised.
  perform pg_temp.as_admin();
  insert into public.mentor_tasks(user_id,goal_id,client_ref,section,task_type,title,objective,success_metric,destination,action_payload,status,follow_through_version)
  values(u,active_goal,'follow-through:backfill-active','general','reflection','Active backfill','Preserve an active goal action','All existing actions receive a version','chat','{"followThrough":{"version":1}}','in_progress',0)
  returning id into active_backfill;
  insert into public.mentor_tasks(user_id,goal_id,client_ref,section,task_type,title,objective,success_metric,destination,action_payload,status,follow_through_version)
  values(u,archived_goal,'follow-through:backfill-archived','general','reflection','Archived backfill','Preserve an archived goal action','All existing actions receive a version','chat','{"followThrough":{"version":1}}','in_progress',0)
  returning id into archived_backfill;
  update public.goals set archived_at=now() where id=archived_goal and user_id=u;
  perform pg_temp.expect_error('N1 ordinary archived-goal task updates remain guarded',format(
    'update public.mentor_tasks set follow_through_version=1 where id=%L',archived_backfill));

  -- Mirrors the migration-only bounded backfill. ACCESS EXCLUSIVE prevents a
  -- normal application write while this one guard is disabled.
  execute 'lock table public.mentor_tasks in access exclusive mode';
  execute 'alter table public.mentor_tasks disable trigger mentor_tasks_archived_guard';
  update public.mentor_tasks set follow_through_version=1
   where id in (active_backfill,archived_backfill) and action_payload ? 'followThrough';
  execute 'alter table public.mentor_tasks enable trigger mentor_tasks_archived_guard';
  select count(*) into count_rows from public.mentor_tasks
   where id in (active_backfill,archived_backfill) and follow_through_version=1;
  perform pg_temp.ok('N1 active and archived follow-through rows are both versioned',count_rows=2);

  -- Build one real atomic action/reminder and exercise delivery states through
  -- the public RPC. All writes below remain in this DO transaction.
  perform pg_temp.as_user(u);
  task:=jsonb_build_object(
    'goal_id',active_goal,'client_ref','follow-through:post-audit-reminders','title','Record five handoffs',
    'objective','Find missing handoff owners','success_metric','Count handoffs without owners',
    'scheduled_for','2027-01-02T10:00:00Z','started_at','2027-01-01T10:00:00Z',
    'action_payload',jsonb_build_object('followThrough',jsonb_build_object(
      'version',1,'problem','Repeated handoff delay','action','Record five handoffs',
      'expectedResult','Missing owners become visible','measure','Missing-owner count',
      'checkInConsent',true,'checkInAt','2027-01-02T10:00:00Z','status','active'))
  );
  old_key:='follow-through:post-audit:2027-01-02T10:00';
  reminder:=jsonb_build_object('title','Check in on your agreed action','body','Review the handoff result.',
    'target_path','/?tab=chat&followup={TASK_ID}','scheduled_for','2027-01-02T10:00:00Z','dedupe_key',old_key);
  result:=public.approve_follow_through_action(task,reminder,'approve:post-audit:0001');
  task_id:=(result#>>'{task,id}')::uuid;
  version:=(result#>>'{task,follow_through_version}')::bigint;
  reminder:=jsonb_set(reminder,'{target_path}',to_jsonb('/?tab=chat&followup='||task_id::text));

  patch:=jsonb_build_object('title','Record six handoffs','objective','Find missing handoff owners',
    'success_metric','Count handoffs without owners','scheduled_for','2027-01-02T10:00:00Z','status','in_progress',
    'action_payload',jsonb_build_object('followThrough',jsonb_build_object(
      'version',1,'problem','Repeated handoff delay','action','Record six handoffs',
      'expectedResult','Missing owners become visible','measure','Missing-owner count',
      'checkInConsent',true,'checkInAt','2027-01-02T10:00:00Z','status','active')));

  perform pg_temp.as_admin();
  update public.push_notification_queue set status='sent',attempt_count=1,sent_at=now() where user_id=u and dedupe_key=old_key;
  perform pg_temp.as_user(u);
  reminder:=jsonb_set(reminder,'{body}',to_jsonb('Review the edited handoff result.'::text));
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:text-sent:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select status,body into queue_status,queue_body from public.push_notification_queue where user_id=u and dedupe_key=old_key;
  perform pg_temp.ok('N2 text edit does not re-fire or rewrite a sent reminder',queue_status='sent' and queue_body='Review the handoff result.');

  perform pg_temp.as_admin();
  update public.push_notification_queue set status='sending' where user_id=u and dedupe_key=old_key;
  perform pg_temp.as_user(u);
  patch:=jsonb_set(patch,'{title}',to_jsonb('Record seven handoffs'::text));
  reminder:=jsonb_set(reminder,'{body}',to_jsonb('Review another edited result.'::text));
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:text-sending:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select status,body into queue_status,queue_body from public.push_notification_queue where user_id=u and dedupe_key=old_key;
  perform pg_temp.ok('N2 text edit never resets or rewrites sending',queue_status='sending' and queue_body='Review the handoff result.');

  perform pg_temp.as_admin();
  update public.push_notification_queue set status='pending' where user_id=u and dedupe_key=old_key;
  perform pg_temp.as_user(u);
  patch:=jsonb_set(patch,'{title}',to_jsonb('Record eight handoffs'::text));
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:text-pending:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select status,body into queue_status,queue_body from public.push_notification_queue where user_id=u and dedupe_key=old_key;
  perform pg_temp.ok('N2 text edit keeps pending and updates unsent copy',queue_status='pending' and queue_body='Review another edited result.');

  new_key:='follow-through:post-audit:2027-01-03T10:00';
  patch:=jsonb_set(jsonb_set(patch,'{scheduled_for}',to_jsonb('2027-01-03T10:00:00Z'::text)),
    '{action_payload,followThrough,checkInAt}',to_jsonb('2027-01-03T10:00:00Z'::text));
  reminder:=jsonb_set(jsonb_set(reminder,'{scheduled_for}',to_jsonb('2027-01-03T10:00:00Z'::text)),'{dedupe_key}',to_jsonb(new_key));
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:reschedule:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select count(*) into count_rows from public.push_notification_queue
   where user_id=u and ((dedupe_key=old_key and status='cancelled') or (dedupe_key=new_key and status='pending'));
  perform pg_temp.ok('N2 changed schedule cancels old pending and creates one new pending reminder',count_rows=2);

  -- A stale task version aborts before queue work, and operation claim + any
  -- writes share the same transaction.
  perform pg_temp.expect_error('N2 failed task update cannot partially change reminders',format(
    'select public.change_follow_through_action(%L,%L::jsonb,%L::jsonb,%L,%L)',
    task_id,patch,reminder,version-1,'change:stale-reschedule:0001'));
  select count(*) into count_rows from public.push_notification_queue where user_id=u and dedupe_key=new_key and status='pending';
  perform pg_temp.ok('N2 rejected update preserves the current reminder',count_rows=1);

  -- A retention/delivery process may physically remove a terminal reminder.
  -- A later text edit must not recreate it at the unchanged schedule.
  perform pg_temp.as_admin();
  delete from public.push_notification_queue where user_id=u and dedupe_key=new_key;
  perform pg_temp.as_user(u);
  patch:=jsonb_set(patch,'{title}',to_jsonb('Record nine handoffs'::text));
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:text-deleted:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select count(*) into count_rows from public.push_notification_queue where user_id=u and dedupe_key=new_key;
  perform pg_temp.ok('N2 text edit does not recreate a deleted reminder',count_rows=0);

  -- Terminal failed/cancelled rows are retained as delivery history and are
  -- never silently reset by a text-only edit.
  perform pg_temp.as_admin();
  insert into public.push_notification_queue(user_id,kind,title,body,target_path,scheduled_for,status,dedupe_key,attempt_count,last_error)
  values(u,'general','Check in on your agreed action','Original failed copy','/?tab=chat&followup='||task_id::text,
    '2027-01-03T10:00:00Z','failed',new_key,5,'synthetic disposable failure');
  perform pg_temp.as_user(u);
  patch:=jsonb_set(patch,'{title}',to_jsonb('Record ten handoffs'::text));
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:text-failed:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select status,body into queue_status,queue_body from public.push_notification_queue where user_id=u and dedupe_key=new_key;
  perform pg_temp.ok('N2 text edit preserves failed delivery history',queue_status='failed' and queue_body='Original failed copy');
  perform pg_temp.as_admin();
  update public.push_notification_queue set status='cancelled' where user_id=u and dedupe_key=new_key;
  perform pg_temp.as_user(u);
  patch:=jsonb_set(patch,'{title}',to_jsonb('Record eleven handoffs'::text));
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:text-cancelled:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select status,body into queue_status,queue_body from public.push_notification_queue where user_id=u and dedupe_key=new_key;
  perform pg_temp.ok('N2 text edit preserves cancelled delivery history',queue_status='cancelled' and queue_body='Original failed copy');

  -- Postponing after delivery or claim uses a new idempotency key. The old
  -- row remains immutable history and exactly one replacement becomes pending.
  task:=jsonb_build_object(
    'goal_id',active_goal,'client_ref','follow-through:post-audit-delivered-reschedule','title','Review delivered reminder',
    'objective','Verify delivered reminder rescheduling','success_metric','One replacement reminder',
    'scheduled_for','2027-02-01T10:00:00Z','started_at','2027-01-30T10:00:00Z',
    'action_payload',jsonb_build_object('followThrough',jsonb_build_object(
      'version',1,'problem','Check-in timing changed','action','Review delivered reminder',
      'expectedResult','The replacement remains visible','measure','Replacement count',
      'checkInConsent',true,'checkInAt','2027-02-01T10:00:00Z','status','active'))
  );
  old_key:='follow-through:delivered:2027-02-01T10:00:r1';
  reminder:=jsonb_build_object('title','Check in','body','Original delivered reminder.',
    'target_path','/?tab=chat&followup={TASK_ID}','scheduled_for','2027-02-01T10:00:00Z','dedupe_key',old_key);
  result:=public.approve_follow_through_action(task,reminder,'approve:delivered-reschedule:0001');
  task_id:=(result#>>'{task,id}')::uuid;version:=(result#>>'{task,follow_through_version}')::bigint;
  perform pg_temp.as_admin();
  update public.push_notification_queue set status='sent',attempt_count=1,sent_at=now() where user_id=u and dedupe_key=old_key;
  perform pg_temp.as_user(u);
  new_key:='follow-through:delivered:2027-02-02T10:00:r2';
  patch:=jsonb_build_object('scheduled_for','2027-02-02T10:00:00Z','status','in_progress',
    'action_payload',jsonb_build_object('followThrough',jsonb_build_object(
      'version',1,'problem','Check-in timing changed','action','Review delivered reminder',
      'expectedResult','The replacement remains visible','measure','Replacement count',
      'checkInConsent',true,'checkInAt','2027-02-02T10:00:00Z','status','active')));
  reminder:=jsonb_build_object('title','Check in','body','Replacement after delivery.',
    'target_path','/?tab=chat&followup='||task_id::text,'scheduled_for','2027-02-02T10:00:00Z','dedupe_key',new_key);
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:delivered-reschedule:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select count(*) into count_rows from public.push_notification_queue
   where user_id=u and ((dedupe_key=old_key and status='sent') or (dedupe_key=new_key and status='pending'));
  perform pg_temp.ok('N2 postponing after sent preserves history and creates one pending replacement',count_rows=2);

  -- The application cannot reconstruct the revision suffix on a later
  -- text-only edit. The RPC must locate the pending row by task + schedule.
  reminder:=jsonb_set(jsonb_set(reminder,'{body}',to_jsonb('Edited revision-bound reminder.'::text)),
    '{dedupe_key}',to_jsonb('follow-through:delivered:2027-02-02T10:00'::text));
  patch:=jsonb_set(patch,'{title}',to_jsonb('Review edited delivered reminder'::text));
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:revision-text:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select count(*) into count_rows from public.push_notification_queue
   where user_id=u and dedupe_key=new_key and status='pending' and body='Edited revision-bound reminder.';
  perform pg_temp.ok('N2 text edit updates the existing revision-bound pending reminder',count_rows=1);
  select count(*) into count_rows from public.push_notification_queue
   where user_id=u and dedupe_key=new_key and status='pending';
  perform pg_temp.ok('N2 text-only edit does not change reminder status',count_rows=1);
  select count(*) into count_rows from public.push_notification_queue
   where user_id=u and dedupe_key='follow-through:delivered:2027-02-02T10:00';
  perform pg_temp.ok('N2 text edit does not create an unsuffixed duplicate reminder',count_rows=0);

  perform pg_temp.as_admin();
  -- Even if a worker explicitly supplies null/old timestamp values in its
  -- status flip, the database trigger establishes a fresh claim atomically.
  update public.push_notification_queue set status='sending',claimed_at=null,updated_at=now()-interval '1 hour'
   where user_id=u and dedupe_key=new_key;
  select count(*) into count_rows from public.push_notification_queue
   where user_id=u and dedupe_key=new_key and status='sending' and claimed_at is not null
     and claimed_at>now()-interval '1 minute' and updated_at>now()-interval '1 minute';
  perform pg_temp.ok('N2 sending status flip stamps a fresh database-owned claim',count_rows=1);
  perform pg_temp.as_user(u);
  old_key:=new_key;new_key:='follow-through:delivered:2027-02-03T10:00:r3';
  patch:=jsonb_set(jsonb_set(patch,'{scheduled_for}',to_jsonb('2027-02-03T10:00:00Z'::text)),
    '{action_payload,followThrough,checkInAt}',to_jsonb('2027-02-03T10:00:00Z'::text));
  reminder:=jsonb_set(jsonb_set(reminder,'{scheduled_for}',to_jsonb('2027-02-03T10:00:00Z'::text)),'{dedupe_key}',to_jsonb(new_key));
  perform pg_temp.expect_error('N2 reschedule fails closed while the old reminder is claimed',format(
    'select public.change_follow_through_action(%L,%L::jsonb,%L::jsonb,%L,%L)',
    task_id,patch,reminder,version,'change:claimed-reschedule:0001'));
  select count(*) into count_rows from public.push_notification_queue
   where user_id=u and ((dedupe_key=old_key and status='sending') or dedupe_key=new_key);
  perform pg_temp.ok('N2 rejected claimed reschedule preserves history and creates no replacement',count_rows=1);
  perform pg_temp.as_admin();
  update public.push_notification_queue set status='sent',sent_at=now() where user_id=u and dedupe_key=old_key;
  perform pg_temp.as_user(u);
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:claimed-reschedule:0002');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select count(*) into count_rows from public.push_notification_queue
   where user_id=u and ((dedupe_key=old_key and status='sent') or (dedupe_key=new_key and status='pending'));
  perform pg_temp.ok('N2 reschedule succeeds after claimed delivery settles',count_rows=2);

  -- A worker claim is a 15-minute lease. The RPC locks the matching queue row,
  -- preserves a fresh claim, and recovers a stale crashed-worker claim as
  -- failed history before creating exactly one replacement reminder.
  perform pg_temp.as_admin();
  update public.push_notification_queue set status='sending',claimed_at=null,updated_at=now()-interval '1 hour'
   where user_id=u and dedupe_key=new_key;
  update public.push_notification_queue set claimed_at=now()-interval '16 minutes'
   where user_id=u and dedupe_key=new_key and status='sending';
  perform pg_temp.as_user(u);
  old_key:=new_key;new_key:='follow-through:delivered:2027-02-04T10:00:r4';
  patch:=jsonb_set(jsonb_set(patch,'{scheduled_for}',to_jsonb('2027-02-04T10:00:00Z'::text)),
    '{action_payload,followThrough,checkInAt}',to_jsonb('2027-02-04T10:00:00Z'::text));
  reminder:=jsonb_set(jsonb_set(reminder,'{scheduled_for}',to_jsonb('2027-02-04T10:00:00Z'::text)),'{dedupe_key}',to_jsonb(new_key));
  result:=public.change_follow_through_action(task_id,patch,reminder,version,'change:stuck-sending-recovery:0001');
  version:=(result#>>'{task,follow_through_version}')::bigint;
  select count(*) into count_rows from public.push_notification_queue
   where user_id=u and ((dedupe_key=old_key and status='failed' and last_error='delivery lease expired before reschedule')
     or (dedupe_key=new_key and status='pending'));
  perform pg_temp.ok('N2 stale sending lease becomes failed history and permits one replacement',count_rows=2);

  -- Prompt metadata remains a narrow, parseable timestamp and does not create
  -- an optimistic-concurrency conflict for a substantive edit in another tab.
  result:=public.prompt_follow_through_action(task_id,version,'prompt:post-audit:0001');
  perform pg_temp.ok('N3 prompt metadata does not increment task version',(result#>>'{task,follow_through_version}')::bigint=version);
  perform pg_temp.ok('N4 prompt timestamp parses as timestamptz',(result#>>'{task,action_payload,followThrough,lastPromptedAt}')::timestamptz is not null);

  report:=current_setting('marg.atomic.post_audit_report',true);
  raise exception E'ATOMIC FOLLOW-THROUGH POST-AUDIT RESULTS (all changes rolled back)\n%',report;
end $test$;
