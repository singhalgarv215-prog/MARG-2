-- Lets a signed-in person delete their own account. Rows that reference
-- auth.users go with it (see baseline/04_fk_actions.sql). With dry_run the
-- delete is tried and then undone, so the app can check it would succeed
-- before it removes any files.
create or replace function public.delete_my_account(dry_run boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  begin
    delete from auth.users where id = auth.uid();
    if dry_run then
      raise exception using errcode = 'P0099';
    end if;
  exception when sqlstate 'P0099' then
    null;
  end;
end;
$$;

revoke all on function public.delete_my_account(boolean) from public, anon;
grant execute on function public.delete_my_account(boolean) to authenticated;
