-- Additive local migration proposal. Do not apply without backup and approval.
alter table public.personal_memory_settings
  add column if not exists excluded_conversation_ids text[] not null default '{}',
  add column if not exists excluded_goal_ids uuid[] not null default '{}';

create table if not exists public.adult_self_confirmations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  confirmed_at timestamptz,
  withdrawn_at timestamptz,
  wording_version text not null check (length(wording_version) between 1 and 80),
  updated_at timestamptz not null default now(),
  check (confirmed_at is not null or withdrawn_at is not null)
);
alter table public.adult_self_confirmations enable row level security;
revoke all on public.adult_self_confirmations from anon,authenticated;
grant select on public.adult_self_confirmations to authenticated;
drop policy if exists adult_self_confirmations_own on public.adult_self_confirmations;
create policy adult_self_confirmations_own on public.adult_self_confirmations for select to authenticated using ((select auth.uid())=user_id);

create or replace function public.configure_personal_memory_controls(
  p_capture_mode text,p_use_enabled boolean,p_excluded_conversation_ids text[] default '{}',p_excluded_goal_ids uuid[] default '{}'
) returns public.personal_memory_settings language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); saved public.personal_memory_settings;
begin
  if u is null then raise exception 'authentication required'; end if;
  if p_capture_mode not in ('explicit_only','off') then raise exception 'invalid capture mode'; end if;
  if cardinality(coalesce(p_excluded_conversation_ids,'{}'))>200 or cardinality(coalesce(p_excluded_goal_ids,'{}'))>100 then raise exception 'exclusion limit exceeded'; end if;
  if exists(select 1 from unnest(coalesce(p_excluded_conversation_ids,'{}')) value where length(value)<1 or length(value)>100) then raise exception 'invalid conversation id'; end if;
  if exists(select 1 from unnest(coalesce(p_excluded_goal_ids,'{}'::uuid[])) goal_id where not exists(select 1 from public.goals g where g.id=goal_id and g.user_id=u)) then raise exception 'goal not owned'; end if;
  insert into public.personal_memory_settings(user_id,capture_mode,use_enabled,excluded_conversation_ids,excluded_goal_ids,updated_at)
  values(u,p_capture_mode,p_use_enabled,coalesce(p_excluded_conversation_ids,'{}'),coalesce(p_excluded_goal_ids,'{}'),now())
  on conflict(user_id) do update set capture_mode=excluded.capture_mode,use_enabled=excluded.use_enabled,excluded_conversation_ids=excluded.excluded_conversation_ids,excluded_goal_ids=excluded.excluded_goal_ids,updated_at=now()
  returning * into saved; return saved;
end $$;

-- Enforce capture controls at the authoritative write boundary as well as in
-- the browser client. The source conversation reference is meaningful only
-- for user-message capture; goal exclusions apply to goal-scoped memories.
create or replace function public.remember_personal_memory(p_item jsonb) returns public.personal_memories
language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); inserted public.personal_memories; existing public.personal_memories; settings public.personal_memory_settings; k text; state text:='active'; source_ref text; requested_goal uuid;
begin
  if u is null or p_item->>'assertion'<>'explicit' or p_item->'source'->>'kind' not in ('user_message','user_import') then raise exception 'explicit user memory required'; end if;
  select * into settings from public.personal_memory_settings where user_id=u;
  if found and (settings.capture_mode='off' or settings.use_enabled=false) then raise exception 'memory capture disabled'; end if;
  source_ref:=p_item->'source'->>'ref';
  requested_goal:=nullif(p_item->'scope'->>'goalId','')::uuid;
  if found and p_item->'source'->>'kind'='user_message' and source_ref=any(settings.excluded_conversation_ids) then raise exception 'conversation excluded from memory'; end if;
  if found and requested_goal is not null and requested_goal=any(settings.excluded_goal_ids) then raise exception 'goal excluded from memory'; end if;
  if private.personal_memory_account_stage(u)<>'established' then raise exception 'memory capture unavailable during first use'; end if;
  if p_item->>'sensitivity'<>'ordinary' and p_item->>'consent'<>'granted' then raise exception 'sensitive consent required'; end if;
  if exists(select 1 from public.personal_memory_tombstones where user_id=u and memory_id=(p_item->>'id')::uuid and expires_at>now()) then raise exception 'deleted memory id cannot be reused'; end if;
  k:=concat_ws('|',u::text,p_item->'scope'->>'kind',coalesce(p_item->'scope'->>'goalId','-'),lower(p_item->'claim'->>'subject'),lower(p_item->'claim'->>'predicate'));
  perform pg_advisory_xact_lock(hashtextextended(k,0));
  select * into existing from public.personal_memories where user_id=u and conflict_key=k and status in ('active','conflicted') order by created_at desc limit 1 for update;
  if found and lower(existing.value_text)=lower(p_item->'claim'->>'value') then return existing; end if;
  if found then state:='conflicted'; update public.personal_memories set status='conflicted' where user_id=u and conflict_key=k and status='active'; end if;
  insert into public.personal_memories(id,user_id,scope_kind,goal_id,category,subject_key,predicate,value_text,summary,assertion_kind,confidence,sensitivity,consent_status,status,conflict_key,source_kind,source_ref,source_observed_at,created_at,last_confirmed_at,expires_at,freshness_days,domains,task_kinds,risk_contexts,allow_on_first_use,metadata)
  values((p_item->>'id')::uuid,u,p_item->'scope'->>'kind',requested_goal,p_item->>'category',p_item->'claim'->>'subject',p_item->'claim'->>'predicate',p_item->'claim'->>'value',p_item->'claim'->>'summary','explicit',(p_item->>'confidence')::numeric,p_item->>'sensitivity',p_item->>'consent',state,k,p_item->'source'->>'kind',source_ref,(p_item->'source'->>'observedAt')::timestamptz,(p_item->>'createdAt')::timestamptz,(p_item->>'lastConfirmedAt')::timestamptz,nullif(p_item->>'expiresAt','')::timestamptz,nullif(p_item->>'freshnessDays','')::integer,array(select jsonb_array_elements_text(coalesce(p_item->'appliesTo'->'domains','[]'))),array(select jsonb_array_elements_text(coalesce(p_item->'appliesTo'->'tasks','[]'))),array(select jsonb_array_elements_text(coalesce(p_item->'appliesTo'->'riskContexts','[]'))),coalesce((p_item->>'allowOnFirstUse')::boolean,false),coalesce(p_item->'metadata','{}')) returning * into inserted;
  insert into public.personal_memory_sources(memory_id,user_id,source_kind,source_ref,observed_at) values(inserted.id,u,inserted.source_kind,inserted.source_ref,inserted.source_observed_at);
  return inserted;
end $$;

create or replace function public.clear_all_personal_memories() returns integer language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); removed integer;
begin
  if u is null then raise exception 'authentication required'; end if;
  perform id from public.personal_memories where user_id=u order by id for update;
  insert into public.personal_memory_tombstones(memory_id,user_id,deleted_at,expires_at)
    select id,u,now(),now()+interval '90 days' from public.personal_memories where user_id=u
    on conflict(memory_id,user_id) do update set deleted_at=excluded.deleted_at,expires_at=excluded.expires_at;
  delete from public.personal_memories where user_id=u; get diagnostics removed=row_count; return removed;
end $$;

create or replace function public.set_adult_self_confirmation(p_confirmed boolean,p_wording_version text)
returns public.adult_self_confirmations language plpgsql security definer set search_path='' as $$
declare u uuid:=(select auth.uid()); saved public.adult_self_confirmations;
begin
  if u is null then raise exception 'authentication required'; end if;
  if length(coalesce(p_wording_version,'')) not between 1 and 80 then raise exception 'invalid wording version'; end if;
  insert into public.adult_self_confirmations(user_id,confirmed_at,withdrawn_at,wording_version,updated_at)
  values(u,case when p_confirmed then now() end,case when not p_confirmed then now() end,p_wording_version,now())
  on conflict(user_id) do update set confirmed_at=case when p_confirmed then coalesce(public.adult_self_confirmations.confirmed_at,now()) else public.adult_self_confirmations.confirmed_at end,withdrawn_at=case when p_confirmed then null else now() end,wording_version=excluded.wording_version,updated_at=now()
  returning * into saved; return saved;
end $$;

revoke all on function public.configure_personal_memory_controls(text,boolean,text[],uuid[]),public.clear_all_personal_memories(),public.set_adult_self_confirmation(boolean,text) from public,anon,authenticated;
grant execute on function public.configure_personal_memory_controls(text,boolean,text[],uuid[]),public.clear_all_personal_memories(),public.set_adult_self_confirmation(boolean,text) to authenticated;
