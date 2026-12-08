revoke all on function public.configure_personal_memory_controls(text,boolean,text[],uuid[]),public.clear_all_personal_memories(),public.set_adult_self_confirmation(boolean,text) from public,anon,authenticated;
drop function if exists public.configure_personal_memory_controls(text,boolean,text[],uuid[]);
drop function if exists public.clear_all_personal_memories();
drop function if exists public.set_adult_self_confirmation(boolean,text);
drop policy if exists adult_self_confirmations_own on public.adult_self_confirmations;
drop table if exists public.adult_self_confirmations;

-- Restore the capture RPC from the preceding migration before removing the
-- exclusion columns introduced by this migration.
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
alter table public.personal_memory_settings drop column if exists excluded_conversation_ids,drop column if exists excluded_goal_ids;
