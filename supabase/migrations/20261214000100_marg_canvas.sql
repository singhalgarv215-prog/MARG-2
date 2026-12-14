-- MARG Canvas private, owner-scoped artifact storage. Additive and intentionally unexecuted.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marg-created-files','marg-created-files',false,10485760,array[
  'application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','text/plain',
  'text/markdown','application/json'
]) on conflict (id) do nothing;

create table if not exists public.marg_artifacts (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  artifact_type text not null check (artifact_type in ('document','sheet','text','data')),
  title text not null check (char_length(title) between 1 and 180),
  source_conversation_id text,
  source_message_id text,
  status text not null default 'active' check (status='active'),
  current_version_id uuid,
  current_format text check (current_format in ('pdf','docx','xlsx','csv','txt','md','json')),
  current_filename text,
  current_byte_size bigint check (current_byte_size between 1 and 10485760),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,user_id)
);

create table if not exists public.marg_artifact_versions (
  id uuid primary key,
  artifact_id uuid not null,
  user_id uuid not null,
  version_number integer not null check (version_number > 0),
  format text not null check (format in ('pdf','docx','xlsx','csv','txt','md','json')),
  filename text not null check (char_length(filename) between 1 and 124),
  mime_type text not null,
  byte_size bigint not null check (byte_size between 1 and 10485760),
  storage_path text not null,
  structured_content jsonb not null,
  verification jsonb not null default '[]'::jsonb,
  restored_from_version_id uuid,
  created_at timestamptz not null default now(),
  unique (artifact_id,version_number),
  unique (id,artifact_id,user_id),
  foreign key (artifact_id,user_id) references public.marg_artifacts(id,user_id) on delete cascade,
  foreign key (restored_from_version_id,artifact_id,user_id) references public.marg_artifact_versions(id,artifact_id,user_id)
);

alter table public.marg_artifacts
  add constraint marg_artifacts_current_version_fk
  foreign key (current_version_id,id,user_id)
  references public.marg_artifact_versions(id,artifact_id,user_id)
  deferrable initially deferred;

create index if not exists marg_artifacts_owner_updated_idx on public.marg_artifacts(user_id,updated_at desc);
create index if not exists marg_artifact_versions_owner_artifact_idx on public.marg_artifact_versions(user_id,artifact_id,version_number desc);

alter table public.marg_artifacts enable row level security;
alter table public.marg_artifact_versions enable row level security;
create policy marg_artifacts_owner_all on public.marg_artifacts for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy marg_artifact_versions_owner_all on public.marg_artifact_versions for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);

create or replace function public.marg_set_current_artifact_version(p_artifact_id uuid,p_version_id uuid)
returns void language plpgsql security invoker set search_path=public as $$
declare v public.marg_artifact_versions;
begin
  select * into v from public.marg_artifact_versions where id=p_version_id and artifact_id=p_artifact_id and user_id=auth.uid();
  if not found then raise exception 'artifact version not found'; end if;
  update public.marg_artifacts set current_version_id=v.id,current_format=v.format,current_filename=v.filename,current_byte_size=v.byte_size,title=coalesce(title,'File'),updated_at=now()
  where id=p_artifact_id and user_id=auth.uid();
  if not found then raise exception 'artifact not found'; end if;
end $$;
revoke all on function public.marg_set_current_artifact_version(uuid,uuid) from public,anon;
grant execute on function public.marg_set_current_artifact_version(uuid,uuid) to authenticated;

create policy marg_created_files_owner_insert on storage.objects for insert to authenticated
with check (bucket_id='marg-created-files' and (storage.foldername(name))[1]=auth.uid()::text);
create policy marg_created_files_owner_select on storage.objects for select to authenticated
using (bucket_id='marg-created-files' and (storage.foldername(name))[1]=auth.uid()::text);
create policy marg_created_files_owner_delete on storage.objects for delete to authenticated
using (bucket_id='marg-created-files' and (storage.foldername(name))[1]=auth.uid()::text);
