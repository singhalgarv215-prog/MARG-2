-- General personal-memory integrity tests. RUN ONLY ON AN ISOLATED LOCAL/STAGING DATABASE.
-- The block intentionally raises at the end so every test row is rolled back.
do $outer$
declare
  ua uuid := 'a1000000-0000-4000-8000-000000000001';
  ub uuid := 'b1000000-0000-4000-8000-000000000002';
  uc uuid := 'c1000000-0000-4000-8000-000000000003';
  ga uuid; gb uuid;
  m1 uuid := '11000000-0000-4000-8000-000000000001';
  m2 uuid := '11000000-0000-4000-8000-000000000002';
  m3 uuid := '11000000-0000-4000-8000-000000000003';
  m4 uuid := '11000000-0000-4000-8000-000000000004';
  mh uuid := '12000000-0000-4000-8000-000000000001';
  mg uuid := '13000000-0000-4000-8000-000000000001';
  mc1 uuid := '14000000-0000-4000-8000-000000000001';
  mc2 uuid := '14000000-0000-4000-8000-000000000002';
  saved public.personal_memories;
  n integer;
begin
  if (select count(*) from auth.users) > 50 then
    raise exception 'refusing to run personal-memory tests: auth.users looks like production';
  end if;

  create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $f$
  begin
    perform set_config('role','authenticated',true);
    perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
  end $f$;
  create or replace function pg_temp.as_admin() returns void language plpgsql as $f$
  begin
    perform set_config('role','postgres',true);
    perform set_config('request.jwt.claims','',true);
  end $f$;
  create or replace function pg_temp.note(label text,passed boolean,detail text default '') returns void language plpgsql as $f$
  begin
    perform set_config('marg.memory_results',coalesce(current_setting('marg.memory_results',true),'') ||
      case when passed then 'PASS ' else 'FAIL ' end || label || case when detail<>'' then ' ['||detail||']' else '' end || E'\n',true);
  end $f$;
  create or replace function pg_temp.expect_error(label text,statement text,contains_text text default '') returns void language plpgsql as $f$
  declare message text;
  begin
    begin
      execute statement;
      perform pg_temp.note(label,false,'unexpectedly succeeded');
    exception when others then
      get stacked diagnostics message=message_text;
      perform pg_temp.note(label,contains_text='' or position(lower(contains_text) in lower(message))>0,left(message,100));
    end;
  end $f$;
  create or replace function pg_temp.item(
    memory_id uuid,scope_name text,goal uuid,value_text text,source_name text,source_ref text,
    sensitivity_name text default 'ordinary',consent_name text default 'not_required',category_name text default 'preference',
    predicate_name text default 'budget',supersedes uuid default null
  ) returns jsonb language sql as $f$
    select jsonb_build_object(
      'id',memory_id::text,'scope',jsonb_build_object('kind',scope_name,'goalId',coalesce(goal::text,'')),
      'category',category_name,'claim',jsonb_build_object('subject','user','predicate',predicate_name,'value',value_text,'summary','User value: '||value_text),
      'assertion','explicit','confidence',1,'sensitivity',sensitivity_name,'consent',consent_name,'status','active',
      'source',jsonb_build_object('kind',source_name,'ref',source_ref,'observedAt',now()),
      'createdAt',now(),'lastConfirmedAt',now(),'freshnessDays',30,
      'appliesTo',jsonb_build_object('domains',jsonb_build_array('planning'),'tasks',jsonb_build_array('recommendation'),'riskContexts',case when sensitivity_name='ordinary' then '[]'::jsonb else jsonb_build_array(predicate_name) end),
      'allowOnFirstUse',false,'supersedesId',case when supersedes is null then null else to_jsonb(supersedes::text) end,
      'metadata',case when sensitivity_name='ordinary' then '{}'::jsonb else jsonb_build_object('safetyConflictKey',predicate_name) end
    )
  $f$;

  perform pg_temp.as_admin();
  insert into auth.users(id,aud,role,email) values
    (ua,'authenticated','authenticated','memory-a@marg-test.invalid'),
    (ub,'authenticated','authenticated','memory-b@marg-test.invalid'),
    (uc,'authenticated','authenticated','memory-c@marg-test.invalid');
  insert into public.personal_memory_account_stages(user_id,stage,evidence_kind,evidence_ref)
    values(ua,'established','trusted_onboarding','trusted-test-a'),(uc,'established','trusted_backfill','trusted-test-c');

  perform pg_temp.as_user(ua);
  insert into public.goals(user_id,kind,title) values(ua,'custom','Memory goal A') returning id into ga;
  insert into public.goals(user_id,kind,title) values(ua,'custom','Memory goal B') returning id into gb;

  -- Permission boundary and capture policy.
  perform pg_temp.expect_error('T01 direct authenticated INSERT is denied',format(
    'insert into public.personal_memories(id,user_id,scope_kind,category,subject_key,predicate,value_text,summary,assertion_kind,confidence,sensitivity,consent_status,status,conflict_key,source_kind,source_ref,source_observed_at,created_at,last_confirmed_at) values(%L,%L,''general'',''preference'',''user'',''x'',''x'',''x'',''explicit'',1,''ordinary'',''not_required'',''active'',''x|x'',''user_message'',''x'',now(),now(),now())',gen_random_uuid(),ua));
  perform public.configure_personal_memory('off',true);
  perform pg_temp.expect_error('T02 capture disabled is authoritative',format('select public.remember_personal_memory(%L::jsonb)',pg_temp.item(m1,'general',null,'5000','user_message','off-1')::text),'capture disabled');
  perform public.configure_personal_memory('explicit_only',true);

  perform pg_temp.as_user(ub);
  perform pg_temp.note('T02a no trusted onboarding evidence remains first use',public.get_personal_memory_account_stage()='first_use');
  begin
    insert into public.engagement_events(user_id,event_type,session_key,idempotency_key,metadata)
      values(ub,'onboarding_completed','forged-memory-session','forged-memory-onboard','{}');
  exception when others then
    -- Some hardened catalogs deny this insert outright. Both outcomes must
    -- remain first-use because engagement events are not authoritative.
    null;
  end;
  perform pg_temp.note('T02b a user-created onboarding event cannot self-promote',public.get_personal_memory_account_stage()='first_use');
  perform pg_temp.expect_error('T02c authenticated user cannot write trusted account stage',format(
    'insert into public.personal_memory_account_stages(user_id,stage,evidence_kind,evidence_ref) values(%L,''established'',''trusted_onboarding'',''forged'')',ub));
  perform pg_temp.expect_error('T03 first-use account cannot capture',format('select public.remember_personal_memory(%L::jsonb)',pg_temp.item(gen_random_uuid(),'general',null,'first','user_message','first-use')::text),'first use');
  perform pg_temp.as_user(ua);
  perform pg_temp.note('T03a trusted onboarding evidence establishes the account',public.get_personal_memory_account_stage()='established');
  select public.remember_personal_memory(pg_temp.item(m1,'general',null,'5000','user_message','budget-1')) into saved;
  perform pg_temp.note('T04 established account captures explicit ordinary memory',saved.id=m1);
  perform pg_temp.expect_error('T04a direct provenance INSERT is denied',format('insert into public.personal_memory_sources(memory_id,user_id,source_kind,source_ref,observed_at) values(%L,%L,''forged'',''forged'',now())',m1,ua));
  perform pg_temp.expect_error('T04b direct tombstone INSERT is denied',format('insert into public.personal_memory_tombstones(memory_id,user_id) values(%L,%L)',gen_random_uuid(),ua));
  perform pg_temp.expect_error('T04c direct settings UPDATE is denied',format('update public.personal_memory_settings set capture_mode=''off'' where user_id=%L',ua));
  perform pg_temp.expect_error('T05 sensitive capture requires consent',format('select public.remember_personal_memory(%L::jsonb)',pg_temp.item(mh,'general',null,'peanuts','user_message','health-1','health','pending','constraint','allergy')::text),'sensitive consent');
  select public.remember_personal_memory(pg_temp.item(mh,'general',null,'peanuts','user_message','health-2','health','granted','constraint','allergy')) into saved;
  perform pg_temp.note('T06 sensitive capture with explicit consent succeeds',saved.id=mh and saved.consent_status='granted');

  -- Conflicts, rollback, multi-version correction and chain forgetting.
  select public.remember_personal_memory(pg_temp.item(m2,'general',null,'9000','user_message','budget-2')) into saved;
  perform pg_temp.expect_error('T07 incomplete correction set rolls back',format('select public.correct_personal_memory(array[%L]::uuid[],%L::jsonb)',m1,pg_temp.item(m3,'general',null,'7000','user_correction','budget-3','ordinary','not_required','preference','budget',m1)::text),'incomplete correction set');
  select count(*) into n from public.personal_memories where user_id=ua and id in(m1,m2) and status='conflicted';
  perform pg_temp.note('T08 failed correction leaves both live rows unchanged',n=2,'live='||n);
  select public.correct_personal_memory(array[m1,m2],pg_temp.item(m3,'general',null,'7000','user_correction','budget-3','ordinary','not_required','preference','budget',m1)) into saved;
  perform pg_temp.note('T09 multi-row correction creates one active replacement',saved.id=m3 and saved.status='active');
  select public.correct_personal_memory(array[m3],pg_temp.item(m4,'general',null,'6500','user_correction','budget-4','ordinary','not_required','preference','budget',m3)) into saved;
  perform pg_temp.note('T10 second correction preserves the chain',saved.id=m4 and saved.supersedes_id=m3);
  perform public.forget_personal_memory(m4);
  select count(*) into n from public.personal_memories where user_id=ua and conflict_key like ua::text||'|general|-%|user|budget';
  perform pg_temp.note('T11 forgetting current memory removes every predecessor',n=0,'remaining='||n);
  select count(*) into n from public.personal_memory_tombstones where user_id=ua and memory_id in(m1,m2,m3,m4);
  perform pg_temp.note('T12 every deleted correction version has a tombstone',n=4,'tombstones='||n);

  -- Goal isolation and explicit General-to-goal grants.
  select public.remember_personal_memory(pg_temp.item(mg,'general',null,'general value','user_message','general-1')) into saved;
  select public.remember_personal_memory(pg_temp.item(gen_random_uuid(),'goal',ga,'goal A value','user_message','goal-a')) into saved;
  select public.remember_personal_memory(pg_temp.item(gen_random_uuid(),'goal',gb,'goal B value','user_message','goal-b')) into saved;
  perform pg_temp.expect_error('T12a direct scope-grant INSERT is denied',format('insert into public.personal_memory_grants(memory_id,user_id,goal_id) values(%L,%L,%L)',mg,ua,ga));
  perform public.set_personal_memory_grant(mg,ga,true);
  select count(*) into n from public.personal_memory_grants where memory_id=mg and goal_id=ga and user_id=ua;
  perform pg_temp.note('T13 General memory has only the explicit Goal A grant',n=1,'grants='||n);
  select count(*) into n from public.personal_memory_grants where memory_id=mg and goal_id=gb and user_id=ua;
  perform pg_temp.note('T14 Goal B receives no implicit grant',n=0,'grants='||n);
  perform public.set_personal_memory_grant(mg,ga,false);
  select count(*) into n from public.personal_memory_grants where memory_id=mg and goal_id=ga and user_id=ua;
  perform pg_temp.note('T15 revoked grant is removed',n=0,'grants='||n);

  perform pg_temp.as_user(ub);
  select count(*) into n from public.personal_memories where user_id=ua;
  perform pg_temp.note('T16 another authenticated owner sees none of account A',n=0,'visible='||n);
  perform set_config('role','anon',true);
  perform pg_temp.expect_error('T17 anonymous cannot invoke capture',format('select public.remember_personal_memory(%L::jsonb)',pg_temp.item(gen_random_uuid(),'general',null,'anon','user_message','anon')::text));

  -- Expiry and account-deletion lifecycle.
  perform pg_temp.as_admin();
  insert into public.personal_memory_tombstones(memory_id,user_id,deleted_at,expires_at) values(gen_random_uuid(),ua,now()-interval '100 days',now()-interval '10 days');
  perform pg_temp.as_user(ua);
  select public.purge_expired_personal_memory_tombstones(500) into n;
  perform pg_temp.note('T18 expired owner tombstones are purged audibly',n=1,'purged='||n);

  perform pg_temp.as_user(uc);
  select public.remember_personal_memory(pg_temp.item(mc1,'general',null,'old value','user_message','c-1')) into saved;
  perform public.forget_personal_memory(mc1);
  select public.remember_personal_memory(pg_temp.item(mc2,'general',null,'live value','user_message','c-2')) into saved;
  perform pg_temp.as_admin();
  begin
    delete from auth.users where id=uc;
    perform pg_temp.note('T19 account deletion with memory and tombstones does not fail',true);
  exception when others then
    perform pg_temp.note('T19 account deletion with memory and tombstones does not fail',false,left(sqlerrm,100));
  end;
  select (select count(*) from public.personal_memories where user_id=uc)+(select count(*) from public.personal_memory_tombstones where user_id=uc) into n;
  perform pg_temp.note('T20 account deletion leaves no identifiable memory lifecycle rows',n=0,'remaining='||n);

  raise exception E'PERSONAL MEMORY TEST RESULTS\n%',current_setting('marg.memory_results',true);
end $outer$;
