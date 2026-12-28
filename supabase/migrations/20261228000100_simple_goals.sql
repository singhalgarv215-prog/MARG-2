-- Simple goals: one row per goal, readable and writable only by its owner.
create table if not exists public.simple_goals (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null check (pg_column_size(data) <= 20000),
  updated_at timestamptz not null default now()
);
create index if not exists simple_goals_user_idx on public.simple_goals (user_id);

alter table public.simple_goals enable row level security;
revoke all on public.simple_goals from anon;
grant select, insert, update, delete on public.simple_goals to authenticated;

drop policy if exists simple_goals_owner on public.simple_goals;
create policy simple_goals_owner on public.simple_goals
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
