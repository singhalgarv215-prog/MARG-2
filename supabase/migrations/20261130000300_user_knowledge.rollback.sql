drop policy if exists user_knowledge_storage_delete on storage.objects;
drop policy if exists user_knowledge_storage_update on storage.objects;
drop policy if exists user_knowledge_storage_insert on storage.objects;
drop policy if exists user_knowledge_storage_select on storage.objects;
drop table if exists public.knowledge_chunks,public.knowledge_files;
delete from storage.buckets where id='user-knowledge';
