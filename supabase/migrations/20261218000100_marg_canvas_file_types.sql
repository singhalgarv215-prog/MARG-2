-- MARG Canvas: allow the file types added after the first Canvas migration (decks, research reports,
-- reel planning packs, image briefs) and the pptx format. Additive and intentionally unexecuted.
-- Run AFTER 20261214000100_marg_canvas.sql. Safe to run more than once. It only widens three CHECK
-- constraints and one storage allow-list; it does not touch any row, policy or file.
-- Web pages (type 'app', format 'html') are never saved to the library, so they are not added.
do $$
declare c record;
begin
  for c in
    select con.conname, con.conrelid::regclass as rel
    from pg_constraint con
    where con.contype = 'c'
      and (
        (con.conrelid = 'public.marg_artifacts'::regclass
          and (pg_get_constraintdef(con.oid) like '%artifact_type%' or pg_get_constraintdef(con.oid) like '%current_format%'))
        or (con.conrelid = 'public.marg_artifact_versions'::regclass
          and pg_get_constraintdef(con.oid) like '%format%')
      )
  loop
    execute format('alter table %s drop constraint %I', c.rel, c.conname);
  end loop;
end $$;

alter table public.marg_artifacts
  add constraint marg_artifacts_artifact_type_check
  check (artifact_type in ('document','sheet','text','data','report','deck','reelpack','imagebrief'));
alter table public.marg_artifacts
  add constraint marg_artifacts_current_format_check
  check (current_format in ('pdf','docx','xlsx','pptx','csv','txt','md','json'));
alter table public.marg_artifact_versions
  add constraint marg_artifact_versions_format_check
  check (format in ('pdf','docx','xlsx','pptx','csv','txt','md','json'));

update storage.buckets
set allowed_mime_types = array[
  'application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/csv','text/plain','text/markdown','application/json'
]
where id = 'marg-created-files';
