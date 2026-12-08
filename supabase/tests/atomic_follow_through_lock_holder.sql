-- DISPOSABLE POSTGRESQL ONLY. Do not run against production or staging.
-- Terminal A:
--   psql "$DISPOSABLE_DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -f supabase/tests/atomic_follow_through_lock_holder.sql
-- Start the probe in Terminal B while this session is sleeping.

begin;
lock table public.mentor_tasks in row exclusive mode;
\echo MARG_LOCK_HOLDER_READY
select pg_sleep(20);
rollback;
