-- One row for each app a person has connected. token_cipher is encrypted by the Worker with a key the database
-- does not have. Each person can reach only their own rows, and the rows go when the account is deleted.
create table if not exists public.marg_connections (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null check (provider ~ '^[a-z]{2,20}$'),
  token_cipher text not null check (length(token_cipher) <= 20000),
  connected_at timestamptz not null default now(),
  primary key (user_id, provider)
);

alter table public.marg_connections enable row level security;

drop policy if exists marg_connections_own on public.marg_connections;
create policy marg_connections_own on public.marg_connections
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.marg_connections from public, anon;
grant select, insert, update, delete on public.marg_connections to authenticated;
