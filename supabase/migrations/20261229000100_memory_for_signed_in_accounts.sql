-- Nothing in the app ever marked an account as 'established', so no one could
-- save a memory. A signed-in account with a confirmed email now counts.
-- Memory is still saved only when the person asks, and they can turn it off.
create or replace function private.personal_memory_account_stage(p_user_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case when exists (
    select 1 from public.personal_memory_account_stages
    where user_id=p_user_id and stage='established'
      and established_at<=now()
      and evidence_kind in ('trusted_onboarding','trusted_backfill')
      and length(evidence_ref)>0
  ) or exists (
    select 1 from auth.users
    where id=p_user_id and email_confirmed_at is not null and coalesce(is_anonymous,false)=false
  ) then 'established' else 'first_use' end
$$;
