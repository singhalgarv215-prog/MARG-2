-- Rolls back 20261218000100_marg_canvas_file_types.sql. Non-destructive: no row is deleted. The old, narrower
-- checks come back as NOT VALID, so existing deck/report/reelpack/imagebrief/pptx rows are kept and are not
-- re-checked, while new rows must use the original types and formats.
alter table public.marg_artifacts drop constraint if exists marg_artifacts_artifact_type_check;
alter table public.marg_artifacts drop constraint if exists marg_artifacts_current_format_check;
alter table public.marg_artifact_versions drop constraint if exists marg_artifact_versions_format_check;
alter table public.marg_artifacts
  add constraint marg_artifacts_artifact_type_check
  check (artifact_type in ('document','sheet','text','data')) not valid;
alter table public.marg_artifacts
  add constraint marg_artifacts_current_format_check
  check (current_format in ('pdf','docx','xlsx','csv','txt','md','json')) not valid;
alter table public.marg_artifact_versions
  add constraint marg_artifact_versions_format_check
  check (format in ('pdf','docx','xlsx','csv','txt','md','json')) not valid;
update storage.buckets
set allowed_mime_types = array[
  'application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','text/plain',
  'text/markdown','application/json'
]
where id = 'marg-created-files';
