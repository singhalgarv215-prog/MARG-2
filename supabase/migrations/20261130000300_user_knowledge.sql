-- General-purpose user files and bounded text chunks. Private Storage only.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('user-knowledge','user-knowledge',false,10485760,array['text/plain','text/markdown','text/csv','application/json','text/html','application/pdf','image/png','image/jpeg','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create table public.knowledge_files(
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  scope_kind text not null check(scope_kind in('general','goal')), goal_id uuid,
  display_name text not null check(length(display_name) between 1 and 180), mime_type text not null check(length(mime_type) between 1 and 100),
  byte_size bigint not null check(byte_size between 1 and 10485760), sha256 text not null check(sha256~'^[0-9a-f]{64}$'), storage_path text not null unique,
  processing_status text not null default 'pending' check(processing_status in('pending','ready','failed','extraction_required')),
  failure_code text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(id,user_id), unique(user_id,sha256,scope_kind,goal_id),
  check((scope_kind='general' and goal_id is null)or(scope_kind='goal' and goal_id is not null)),
  foreign key(goal_id,user_id) references public.goals(id,user_id) on delete cascade
);
create table public.knowledge_chunks(
  id uuid primary key default gen_random_uuid(), file_id uuid not null, user_id uuid not null references auth.users(id) on delete cascade,
  chunk_index integer not null check(chunk_index between 0 and 999), content text not null check(length(content) between 1 and 4000), token_count integer not null check(token_count between 1 and 2000),
  created_at timestamptz not null default now(), unique(file_id,chunk_index),
  foreign key(file_id,user_id) references public.knowledge_files(id,user_id) on delete cascade
);
create index knowledge_files_owner_scope_idx on public.knowledge_files(user_id,scope_kind,goal_id,processing_status);
create index knowledge_chunks_file_idx on public.knowledge_chunks(user_id,file_id,chunk_index);
alter table public.knowledge_files enable row level security; alter table public.knowledge_chunks enable row level security;
revoke all on public.knowledge_files,public.knowledge_chunks from anon,authenticated;
grant select,insert,update,delete on public.knowledge_files,public.knowledge_chunks to authenticated;
create policy knowledge_files_own on public.knowledge_files for all to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
create policy knowledge_chunks_own on public.knowledge_chunks for all to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);

create policy user_knowledge_storage_select on storage.objects for select to authenticated using(bucket_id='user-knowledge' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy user_knowledge_storage_insert on storage.objects for insert to authenticated with check(bucket_id='user-knowledge' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy user_knowledge_storage_update on storage.objects for update to authenticated using(bucket_id='user-knowledge' and (storage.foldername(name))[1]=(select auth.uid())::text) with check(bucket_id='user-knowledge' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy user_knowledge_storage_delete on storage.objects for delete to authenticated using(bucket_id='user-knowledge' and (storage.foldername(name))[1]=(select auth.uid())::text);
