-- DESTRUCTIVE DATA-LOSS ROLLBACK — DO NOT RUN AS AN ORDINARY DEPLOYMENT ROLLBACK.
-- This file drops the persistent-memory tables and permanently destroys all
-- stored personal-memory data, provenance, grants, settings and tombstones.
-- Production execution requires explicit authorization, a verified export of
-- affected data and an approved recovery plan. Prefer disabling feature access
-- while preserving data when an application rollback is sufficient.
drop function if exists public.purge_expired_personal_memory_tombstones(integer);
drop function if exists public.clear_personal_memories(text,uuid);
drop function if exists public.forget_personal_memory(uuid);
drop function if exists public.correct_personal_memory(uuid[],jsonb);
drop function if exists public.remember_personal_memory(jsonb);
drop function if exists public.set_personal_memory_grant(uuid,uuid,boolean);
drop function if exists public.set_personal_memory_consent(uuid,text);
drop function if exists public.configure_personal_memory(text,boolean);
drop function if exists public.get_personal_memory_account_stage();
drop table if exists public.personal_memory_tombstones,public.personal_memory_grants,public.personal_memory_sources,public.personal_memories,public.personal_memory_settings,public.personal_memory_account_stages;
drop function if exists private.personal_memory_account_stage(uuid);
drop function if exists private.validate_personal_memory_row();
