-- Returns to the earlier rule.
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
