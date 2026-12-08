#!/bin/sh
set -eu

# Execute only against an isolated local database whose schema includes the
# baseline and 20261130000100_general_personal_memory.sql. The two psql clients
# prove that a second correction cannot overwrite the first after waiting on
# its semantic-slot lock.
: "${MARG_LOCAL_TEST_DATABASE_URL:?Set MARG_LOCAL_TEST_DATABASE_URL to an isolated local Postgres URL}"
case "$MARG_LOCAL_TEST_DATABASE_URL" in
  *localhost*|*127.0.0.1*|*%2Ftmp%2F*) ;;
  *) echo "Refusing non-local database URL" >&2; exit 2 ;;
esac

PSQL=${PSQL:-psql}
user_id='d1000000-0000-4000-8000-000000000004'
memory_id='15000000-0000-4000-8000-000000000001'
first_id='15000000-0000-4000-8000-000000000002'
second_id='15000000-0000-4000-8000-000000000003'
runtime_dir=$(mktemp -d)
trap 'rm -rf "$runtime_dir"' EXIT HUP INT TERM

"$PSQL" "$MARG_LOCAL_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 <<SQL
do \$\$ begin if (select count(*) from auth.users)>50 then raise exception 'refusing database that looks like production'; end if; end \$\$;
insert into auth.users(id,aud,role,email) values('$user_id','authenticated','authenticated','memory-concurrency@marg-test.invalid');
insert into public.engagement_events(user_id,event_type,session_key,idempotency_key,metadata) values('$user_id','onboarding_completed','memory-concurrent','memory-concurrent-onboard','{}');
set role authenticated;
select set_config('request.jwt.claims','{"sub":"$user_id","role":"authenticated"}',false);
select public.remember_personal_memory(jsonb_build_object('id','$memory_id','scope',jsonb_build_object('kind','general','goalId',''),'category','preference','claim',jsonb_build_object('subject','user','predicate','budget','value','5000','summary','Budget is 5000'),'assertion','explicit','confidence',1,'sensitivity','ordinary','consent','not_required','status','active','source',jsonb_build_object('kind','user_message','ref','concurrency-source','observedAt',now()),'createdAt',now(),'lastConfirmedAt',now(),'freshnessDays',30,'appliesTo',jsonb_build_object('domains',jsonb_build_array('planning'),'tasks',jsonb_build_array('recommendation'),'riskContexts','[]'::jsonb),'allowOnFirstUse',false,'metadata','{}'::jsonb));
SQL

cat >"$runtime_dir/first.sql" <<SQL
begin; set role authenticated; select set_config('request.jwt.claims','{"sub":"$user_id","role":"authenticated"}',false);
select public.correct_personal_memory(array['$memory_id']::uuid[],jsonb_build_object('id','$first_id','scope',jsonb_build_object('kind','general','goalId',''),'category','preference','claim',jsonb_build_object('subject','user','predicate','budget','value','6000','summary','Budget is 6000'),'assertion','explicit','confidence',1,'sensitivity','ordinary','consent','not_required','status','active','source',jsonb_build_object('kind','user_correction','ref','first-correction','observedAt',now()),'createdAt',now(),'lastConfirmedAt',now(),'freshnessDays',30,'appliesTo',jsonb_build_object('domains',jsonb_build_array('planning'),'tasks',jsonb_build_array('recommendation'),'riskContexts','[]'::jsonb),'allowOnFirstUse',false,'supersedesId','$memory_id','metadata','{}'::jsonb));
select pg_sleep(2); commit;
SQL
cat >"$runtime_dir/second.sql" <<SQL
set role authenticated; select set_config('request.jwt.claims','{"sub":"$user_id","role":"authenticated"}',false);
select public.correct_personal_memory(array['$memory_id']::uuid[],jsonb_build_object('id','$second_id','scope',jsonb_build_object('kind','general','goalId',''),'category','preference','claim',jsonb_build_object('subject','user','predicate','budget','value','7000','summary','Budget is 7000'),'assertion','explicit','confidence',1,'sensitivity','ordinary','consent','not_required','status','active','source',jsonb_build_object('kind','user_correction','ref','second-correction','observedAt',now()),'createdAt',now(),'lastConfirmedAt',now(),'freshnessDays',30,'appliesTo',jsonb_build_object('domains',jsonb_build_array('planning'),'tasks',jsonb_build_array('recommendation'),'riskContexts','[]'::jsonb),'allowOnFirstUse',false,'supersedesId','$memory_id','metadata','{}'::jsonb));
SQL

"$PSQL" "$MARG_LOCAL_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$runtime_dir/first.sql" >"$runtime_dir/first.out" 2>&1 &
first_pid=$!
sleep 0.25
if "$PSQL" "$MARG_LOCAL_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$runtime_dir/second.sql" >"$runtime_dir/second.out" 2>&1; then
  echo "FAIL: concurrent correction silently succeeded" >&2
  wait "$first_pid" || true
  exit 1
fi
wait "$first_pid"
"$PSQL" "$MARG_LOCAL_TEST_DATABASE_URL" -Atqc "select case when count(*) filter(where status='active')=1 and bool_or(id='$first_id') then 'PASS' else 'FAIL' end from public.personal_memories where user_id='$user_id';" | grep -qx PASS
"$PSQL" "$MARG_LOCAL_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -c "delete from auth.users where id='$user_id';" >/dev/null
echo "PASS concurrent corrections serialize and the losing correction changes nothing"
