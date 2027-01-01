-- Chat settings (pin, unread, archive, name, goal): one row per chat, readable and writable only by its owner.
create table if not exists public.marg_chat_prefs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  thread_id text not null check (length(thread_id) between 1 and 160),
  data jsonb not null check (pg_column_size(data) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (user_id, thread_id)
);

alter table public.marg_chat_prefs enable row level security;
revoke all on public.marg_chat_prefs from anon;
grant select, insert, update, delete on public.marg_chat_prefs to authenticated;

drop policy if exists marg_chat_prefs_owner on public.marg_chat_prefs;
create policy marg_chat_prefs_owner on public.marg_chat_prefs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
