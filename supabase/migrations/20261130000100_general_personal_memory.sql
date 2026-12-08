-- General-purpose personal memory foundation. Additive; no legacy backfill.
-- Apply only after review and backup. All access is owner-scoped by auth.uid().
create table public.personal_memory_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  capture_mode text not null default 'explicit_only' check (capture_mode in ('explicit_only','off')),
  use_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.personal_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope_kind text not null check (scope_kind in ('general','goal')),
  goal_id uuid,
  category text not null check (category in ('personal_fact','preference','skill','knowledge','experience','interest','objective','commitment','decision','constraint')),
  subject_key text not null check (length(subject_key) between 1 and 160),
  predicate text not null check (length(predicate) between 1 and 120),
  value_text text not null check (length(value_text) between 1 and 1200),
  summary text not null check (length(summary) between 1 and 1600),
  assertion_kind text not null check (assertion_kind in ('explicit','inferred')),
  confidence numeric not null check (confidence between 0 and 1),
  sensitivity text not null default 'ordinary' check (sensitivity in ('ordinary','health','financial','legal','identity','precise_location')),
  consent_status text not null default 'not_required' check (consent_status in ('not_required','pending','granted','denied')),
  status text not null default 'active' check (status in ('active','conflicted','superseded')),
  conflict_key text not null check (length(conflict_key) between 3 and 500),
  supersedes_id uuid,
  source_kind text not null check (source_kind in ('user_message','user_correction','user_import','goal_record','legacy_profile','model_inference')),
  source_ref text not null check (length(source_ref) between 1 and 220),
  source_observed_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_confirmed_at timestamptz not null default now(),
  expires_at timestamptz,
  freshness_days integer check (freshness_days is null or freshness_days between 1 and 3650),
  domains text[] not null default '{}', task_kinds text[] not null default '{}', risk_contexts text[] not null default '{}',
  allow_on_first_use boolean not null default false,
  metadata jsonb not null default '{}' check (jsonb_typeof(metadata)='object'),
  unique (id,user_id),
  constraint personal_memory_goal_scope check ((scope_kind='general' and goal_id is null) or (scope_kind='goal' and goal_id is not null)),
  constraint personal_memory_goal_owner foreign key (goal_id,user_id) references public.goals(id,user_id) on delete cascade,
  constraint personal_memory_time_order check (last_confirmed_at >= created_at),
  -- Pending and denied rows remain manageable, but a row whose type requires
  -- consent may never claim that consent is not required.
  constraint personal_memory_consent_type check (
    not ((sensitivity<>'ordinary' or source_kind='model_inference') and consent_status='not_required')
  )
);
create index personal_memories_owner_scope_idx on public.personal_memories(user_id,scope_kind,goal_id,status);
create index personal_memories_conflict_idx on public.personal_memories(user_id,conflict_key) where status in ('active','conflicted');
create or replace function private.validate_personal_memory_row() returns trigger language plpgsql set search_path='' as $$
begin
  if new.created_at>now()+interval '5 minutes' or new.last_confirmed_at>now()+interval '5 minutes' or new.source_observed_at>now()+interval '5 minutes' then raise exception 'future memory timestamp'; end if;
  if tg_op='UPDATE' and (new.user_id,new.scope_kind,new.goal_id,new.category,new.subject_key,new.predicate,new.value_text,new.sensitivity,new.source_kind,new.source_ref,new.source_observed_at,new.freshness_days,new.domains,new.task_kinds,new.risk_contexts,new.allow_on_first_use)
    is distinct from (old.user_id,old.scope_kind,old.goal_id,old.category,old.subject_key,old.predicate,old.value_text,old.sensitivity,old.source_kind,old.source_ref,old.source_observed_at,old.freshness_days,old.domains,old.task_kinds,old.risk_contexts,old.allow_on_first_use) then raise exception 'protected memory facet changed'; end if;
  if tg_op='UPDATE' and old.status='superseded' and new.status<>'superseded' then raise exception 'superseded memory cannot be revived'; end if;
  return new;
end $$;
create trigger personal_memories_validate before insert or update on public.personal_memories for each row execute function private.validate_personal_memory_row();

create table public.personal_memory_sources (
  id uuid primary key default gen_random_uuid(), memory_id uuid not null, user_id uuid not null references auth.users(id) on delete cascade,
  source_kind text not null, source_ref text not null, observed_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (memory_id,user_id) references public.personal_memories(id,user_id) on delete cascade
);
create table public.personal_memory_grants (
  memory_id uuid not null, user_id uuid not null references auth.users(id) on delete cascade, goal_id uuid not null,
  created_at timestamptz not null default now(), primary key(memory_id,goal_id),
  foreign key(memory_id,user_id) references public.personal_memories(id,user_id) on delete cascade,
  foreign key(goal_id,user_id) references public.goals(id,user_id) on delete cascade
);
create table public.personal_memory_tombstones (
  memory_id uuid not null, user_id uuid not null references auth.users(id) on delete cascade,
  deleted_at timestamptz not null default now(), expires_at timestamptz not null default (now()+interval '90 days'),
  primary key(memory_id,user_id)
);

-- Establishment is trusted server evidence, not a browser-declared event. No
-- browser role receives table privileges or an insert/update RPC. A reviewed
-- server/backfill path may write one auditable row after onboarding has been
-- independently validated.
create table public.personal_memory_account_stages (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stage text not null check (stage='established'),
  established_at timestamptz not null default now(),
  evidence_kind text not null check (evidence_kind in ('trusted_onboarding','trusted_backfill')),
  evidence_ref text not null check (length(evidence_ref) between 1 and 220)
);

-- Account deletion must be able to cascade without a child-row trigger trying
-- to recreate a tombstone for the auth.users row being deleted. User-initiated
-- forgetting is therefore only available through the RPCs below, which create
-- tombstones before deleting the memory rows in the same transaction.

create or replace function private.personal_memory_account_stage(p_user_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case when exists (
    select 1 from public.personal_memory_account_stages
    where user_id=p_user_id and stage='established'
      and established_at<=now()
      and evidence_kind in ('trusted_onboarding','trusted_backfill')
      and length(evidence_ref)>0
  ) then 'established' else 'first_use' end
$$;
revoke all on function private.personal_memory_account_stage(uuid) from public,anon,authenticated;

alter table public.personal_memory_settings enable row level security;
alter table public.personal_memories enable row level security;
alter table public.personal_memory_sources enable row level security;
alter table public.personal_memory_grants enable row level security;
alter table public.personal_memory_tombstones enable row level security;
alter table public.personal_memory_account_stages enable row level security;
revoke all on public.personal_memory_settings,public.personal_memories,public.personal_memory_sources,public.personal_memory_grants,public.personal_memory_tombstones,public.personal_memory_account_stages from anon,authenticated;
-- The browser can read only owner-scoped rows. Every mutation goes through a
-- narrowly validated RPC; ordinary clients cannot bypass capture, provenance,
-- consent, correction, grant or deletion policy with direct table writes.
grant select on public.personal_memory_settings,public.personal_memories,public.personal_memory_sources,public.personal_memory_grants,public.personal_memory_tombstones to authenticated;

create policy personal_memory_settings_own on public.personal_memory_settings for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy personal_memories_own on public.personal_memories for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy personal_memory_sources_own on public.personal_memory_sources for select to authenticated using ((select auth.uid())=user_id);
create policy personal_memory_sources_insert_own on public.personal_memory_sources for insert to authenticated with check ((select auth.uid())=user_id);
create policy personal_memory_grants_own on public.personal_memory_grants for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy personal_memory_tombstones_own on public.personal_memory_tombstones for select to authenticated using ((select auth.uid())=user_id);
create policy personal_memory_tombstones_insert_own on public.personal_memory_tombstones for insert to authenticated with check ((select auth.uid())=user_id);

-- Atomic explicit capture: sensitive rows require explicit consent and the
-- server identifies duplicates/conflicts before the memory can be retrieved.
create or replace function public.get_personal_memory_account_stage() returns text
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=(select auth.uid());
begin
  if u is null then raise exception 'authentication required'; end if;
  return private.personal_memory_account_stage(u);
end $$;

create or replace function public.configure_personal_memory(p_capture_mode text,p_use_enabled boolean) returns public.personal_memory_settings
language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); saved public.personal_memory_settings;
begin
  if u is null then raise exception 'authentication required'; end if;
  if p_capture_mode not in ('explicit_only','off') or p_use_enabled is null then raise exception 'invalid memory settings'; end if;
  insert into public.personal_memory_settings(user_id,capture_mode,use_enabled,updated_at)
  values(u,p_capture_mode,p_use_enabled,now())
  on conflict(user_id) do update set capture_mode=excluded.capture_mode,use_enabled=excluded.use_enabled,updated_at=excluded.updated_at
  returning * into saved;
  return saved;
end $$;

create or replace function public.set_personal_memory_consent(p_memory_id uuid,p_consent_status text) returns public.personal_memories
language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); target public.personal_memories;
begin
  if u is null then raise exception 'authentication required'; end if;
  if p_consent_status not in ('granted','denied') then raise exception 'invalid consent status'; end if;
  select * into target from public.personal_memories where id=p_memory_id and user_id=u for update;
  if not found then raise exception 'memory not found'; end if;
  if target.sensitivity='ordinary' and target.source_kind<>'model_inference' then raise exception 'memory does not require consent'; end if;
  update public.personal_memories set consent_status=p_consent_status where id=target.id and user_id=u returning * into target;
  return target;
end $$;

create or replace function public.set_personal_memory_grant(p_memory_id uuid,p_goal_id uuid,p_enabled boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid());
begin
  if u is null or p_enabled is null then raise exception 'authentication required or invalid grant'; end if;
  if not exists(select 1 from public.personal_memories where id=p_memory_id and user_id=u and scope_kind='general' and status in ('active','conflicted')) then raise exception 'shareable memory not found'; end if;
  if not exists(select 1 from public.goals where id=p_goal_id and user_id=u) then raise exception 'owned goal not found'; end if;
  if p_enabled then
    insert into public.personal_memory_grants(memory_id,user_id,goal_id) values(p_memory_id,u,p_goal_id) on conflict do nothing;
  else
    delete from public.personal_memory_grants where memory_id=p_memory_id and user_id=u and goal_id=p_goal_id;
  end if;
  return p_enabled;
end $$;

create or replace function public.remember_personal_memory(p_item jsonb) returns public.personal_memories
language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); inserted public.personal_memories; existing public.personal_memories; k text; state text:='active';
begin
  if u is null or p_item->>'assertion'<>'explicit' or p_item->'source'->>'kind' not in ('user_message','user_import') then raise exception 'explicit user memory required'; end if;
  if exists(select 1 from public.personal_memory_settings where user_id=u and capture_mode='off') then raise exception 'memory capture disabled'; end if;
  if private.personal_memory_account_stage(u)<>'established' then raise exception 'memory capture unavailable during first use'; end if;
  if p_item->>'sensitivity'<>'ordinary' and p_item->>'consent'<>'granted' then raise exception 'sensitive consent required'; end if;
  if exists(select 1 from public.personal_memory_tombstones where user_id=u and memory_id=(p_item->>'id')::uuid and expires_at>now()) then raise exception 'deleted memory id cannot be reused'; end if;
  k:=concat_ws('|',u::text,p_item->'scope'->>'kind',coalesce(p_item->'scope'->>'goalId','-'),lower(p_item->'claim'->>'subject'),lower(p_item->'claim'->>'predicate'));
  perform pg_advisory_xact_lock(hashtextextended(k,0));
  select * into existing from public.personal_memories where user_id=u and conflict_key=k and status in ('active','conflicted') order by created_at desc limit 1 for update;
  if found and lower(existing.value_text)=lower(p_item->'claim'->>'value') then return existing; end if;
  if found then state:='conflicted'; update public.personal_memories set status='conflicted' where user_id=u and conflict_key=k and status='active'; end if;
  insert into public.personal_memories(id,user_id,scope_kind,goal_id,category,subject_key,predicate,value_text,summary,assertion_kind,confidence,sensitivity,consent_status,status,conflict_key,source_kind,source_ref,source_observed_at,created_at,last_confirmed_at,expires_at,freshness_days,domains,task_kinds,risk_contexts,allow_on_first_use,metadata)
  values((p_item->>'id')::uuid,u,p_item->'scope'->>'kind',nullif(p_item->'scope'->>'goalId','')::uuid,p_item->>'category',p_item->'claim'->>'subject',p_item->'claim'->>'predicate',p_item->'claim'->>'value',p_item->'claim'->>'summary','explicit',(p_item->>'confidence')::numeric,p_item->>'sensitivity',p_item->>'consent',state,k,p_item->'source'->>'kind',p_item->'source'->>'ref',(p_item->'source'->>'observedAt')::timestamptz,(p_item->>'createdAt')::timestamptz,(p_item->>'lastConfirmedAt')::timestamptz,nullif(p_item->>'expiresAt','')::timestamptz,nullif(p_item->>'freshnessDays','')::integer,array(select jsonb_array_elements_text(coalesce(p_item->'appliesTo'->'domains','[]'))),array(select jsonb_array_elements_text(coalesce(p_item->'appliesTo'->'tasks','[]'))),array(select jsonb_array_elements_text(coalesce(p_item->'appliesTo'->'riskContexts','[]'))),coalesce((p_item->>'allowOnFirstUse')::boolean,false),coalesce(p_item->'metadata','{}')) returning * into inserted;
  insert into public.personal_memory_sources(memory_id,user_id,source_kind,source_ref,observed_at) values(inserted.id,u,inserted.source_kind,inserted.source_ref,inserted.source_observed_at);
  return inserted;
end $$;

-- Atomic correction: server recomputes the semantic slot and preserves protected facets.
create or replace function public.correct_personal_memory(p_superseded_ids uuid[],p_item jsonb) returns public.personal_memories
language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); target public.personal_memories; inserted public.personal_memories; expected uuid[]; supplied uuid[]; new_id uuid; k text; changed integer; correction_time timestamptz; correction_metadata jsonb;
begin
  if u is null or coalesce(array_length(p_superseded_ids,1),0)=0 then raise exception 'unauthorized or empty correction'; end if;
  new_id:=(p_item->>'id')::uuid;
  if new_id=any(p_superseded_ids) or exists(select 1 from public.personal_memories where user_id=u and id=new_id) then raise exception 'correction id collision'; end if;
  select conflict_key into k from public.personal_memories where user_id=u and id=(p_item->>'supersedesId')::uuid;
  if not found then raise exception 'inactive correction target'; end if;
  perform pg_advisory_xact_lock(hashtextextended(k,0));
  select * into target from public.personal_memories where user_id=u and id=(p_item->>'supersedesId')::uuid and status in ('active','conflicted') for update;
  if not found then raise exception 'inactive correction target'; end if;
  -- Lock every row first, in a deterministic order. Aggregate only afterwards:
  -- PostgreSQL rejects FOR UPDATE on an aggregate query.
  perform id from public.personal_memories where user_id=u and conflict_key=target.conflict_key and status in ('active','conflicted') order by id for update;
  select array_agg(id order by id) into expected from public.personal_memories where user_id=u and conflict_key=target.conflict_key and status in ('active','conflicted');
  select array_agg(x order by x) into supplied from unnest(p_superseded_ids)x;
  if expected is distinct from supplied then raise exception 'incomplete correction set'; end if;
  if p_item->'source'->>'kind'<>'user_correction' then raise exception 'explicit correction source required'; end if;
  if (p_item->'scope'->>'kind')<>target.scope_kind or coalesce(p_item->'scope'->>'goalId','')<>coalesce(target.goal_id::text,'') or p_item->>'category'<>target.category or p_item->>'sensitivity'<>target.sensitivity or p_item->'claim'->>'subject'<>target.subject_key or p_item->'claim'->>'predicate'<>target.predicate then raise exception 'protected facet changed'; end if;
  if target.sensitivity<>'ordinary' and p_item->>'consent'<>'granted' then raise exception 'sensitive consent required'; end if;
  -- The database, not the device clock, owns correction lifecycle time. The
  -- supplied observed time is retained only as untrusted metadata when valid.
  correction_time:=greatest(clock_timestamp(),target.last_confirmed_at);
  correction_metadata:=target.metadata;
  if nullif(p_item->'metadata'->>'reportedCorrectionObservedAt','') is not null then
    correction_metadata:=correction_metadata || jsonb_build_object('reportedCorrectionObservedAt',p_item->'metadata'->>'reportedCorrectionObservedAt');
  end if;
  update public.personal_memories set status='superseded' where user_id=u and id=any(expected) and status in ('active','conflicted');
  get diagnostics changed=row_count;
  if changed<>cardinality(expected) then raise exception 'correction changed concurrently'; end if;
  insert into public.personal_memories(id,user_id,scope_kind,goal_id,category,subject_key,predicate,value_text,summary,assertion_kind,confidence,sensitivity,consent_status,status,conflict_key,supersedes_id,source_kind,source_ref,source_observed_at,created_at,last_confirmed_at,expires_at,freshness_days,domains,task_kinds,risk_contexts,allow_on_first_use,metadata)
  values(new_id,u,target.scope_kind,target.goal_id,target.category,target.subject_key,target.predicate,p_item->'claim'->>'value',p_item->'claim'->>'summary','explicit',1,target.sensitivity,case when target.sensitivity='ordinary' then target.consent_status else 'granted' end,'active',target.conflict_key,target.id,'user_correction',p_item->'source'->>'ref',correction_time,correction_time,correction_time,target.expires_at,target.freshness_days,target.domains,target.task_kinds,target.risk_contexts,target.allow_on_first_use,correction_metadata) returning * into inserted;
  insert into public.personal_memory_sources(memory_id,user_id,source_kind,source_ref,observed_at) values(inserted.id,u,inserted.source_kind,inserted.source_ref,inserted.source_observed_at);
  return inserted;
end $$;

create or replace function public.forget_personal_memory(p_memory_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); n integer; k text;
begin
  if u is null then raise exception 'authentication required'; end if;
  select conflict_key into k from public.personal_memories where id=p_memory_id and user_id=u;
  if not found then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(k,0));
  perform id from public.personal_memories where user_id=u and conflict_key=k order by id for update;
  insert into public.personal_memory_tombstones(memory_id,user_id,deleted_at,expires_at)
    select id,u,now(),now()+interval '90 days' from public.personal_memories where user_id=u and conflict_key=k
    on conflict(memory_id,user_id) do update set deleted_at=excluded.deleted_at,expires_at=excluded.expires_at;
  delete from public.personal_memories where user_id=u and conflict_key=k;
  get diagnostics n=row_count;
  return n>0;
end $$;

create or replace function public.clear_personal_memories(p_scope_kind text,p_goal_id uuid default null) returns integer language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); n integer;
begin
  if u is null or p_scope_kind not in ('general','goal') or (p_scope_kind='general' and p_goal_id is not null) or (p_scope_kind='goal' and p_goal_id is null) then raise exception 'invalid memory scope'; end if;
  perform id from public.personal_memories where user_id=u and scope_kind=p_scope_kind and goal_id is not distinct from p_goal_id order by id for update;
  insert into public.personal_memory_tombstones(memory_id,user_id,deleted_at,expires_at)
    select id,u,now(),now()+interval '90 days' from public.personal_memories where user_id=u and scope_kind=p_scope_kind and goal_id is not distinct from p_goal_id
    on conflict(memory_id,user_id) do update set deleted_at=excluded.deleted_at,expires_at=excluded.expires_at;
  delete from public.personal_memories where user_id=u and scope_kind=p_scope_kind and goal_id is not distinct from p_goal_id;
  get diagnostics n=row_count;
  return n;
end $$;

create or replace function public.purge_expired_personal_memory_tombstones(p_limit integer default 500) returns integer
language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); n integer;
begin
  if u is null or p_limit<1 or p_limit>2000 then raise exception 'invalid tombstone purge request'; end if;
  with expired as (
    select memory_id,user_id from public.personal_memory_tombstones
    where user_id=u and expires_at<=now() order by expires_at limit p_limit for update skip locked
  ), removed as (
    delete from public.personal_memory_tombstones t using expired e
    where t.memory_id=e.memory_id and t.user_id=e.user_id returning 1
  ) select count(*) into n from removed;
  return n;
end $$;

revoke all on function public.get_personal_memory_account_stage(),public.configure_personal_memory(text,boolean),public.set_personal_memory_consent(uuid,text),public.set_personal_memory_grant(uuid,uuid,boolean),public.remember_personal_memory(jsonb),public.correct_personal_memory(uuid[],jsonb),public.forget_personal_memory(uuid),public.clear_personal_memories(text,uuid),public.purge_expired_personal_memory_tombstones(integer) from public,anon,authenticated;
grant execute on function public.get_personal_memory_account_stage(),public.configure_personal_memory(text,boolean),public.set_personal_memory_consent(uuid,text),public.set_personal_memory_grant(uuid,uuid,boolean),public.remember_personal_memory(jsonb),public.correct_personal_memory(uuid[],jsonb),public.forget_personal_memory(uuid),public.clear_personal_memories(text,uuid),public.purge_expired_personal_memory_tombstones(integer) to authenticated;
