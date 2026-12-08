-- DANGER: destructive rollback after live follow-through use.
--
-- This removes the four atomic RPCs, owner-only follow-through policy gates,
-- private.follow_through_operations and mentor_tasks.follow_through_version.
-- Dropping the private operation table permanently destroys idempotency/replay
-- history. Existing mentor_tasks, mentor_task_attempts and reminder queue rows
-- are NOT deleted or reverted; restoring the broad legacy policies makes those
-- surviving follow-through rows writable through generic table APIs again.
-- Do not run this casually after live operations. First pause writes, inventory
-- affected tasks/reminders and operation rows, take a verified backup, and
-- choose a forward-compatible repair whenever user data already exists.
--
-- The forward schema intentionally cascades an operation row when its task is
-- deleted so deleted action content is not retained in the internal ledger.
-- That also removes replay/audit history for the deleted task; changing this
-- retention trade-off needs a separately approved privacy design.

-- Like the forward migration, this rollback must run inside one transaction
-- (`psql -1` in the disposable rehearsal). SAVEPOINT fails before any change
-- if the runner does not provide that boundary. The explicit table lock has a
-- bounded timeout; any failure rolls the entire rollback back, so policies,
-- functions and columns cannot be left in a partially reverted combination.
savepoint marg_atomic_follow_through_rollback;
set local lock_timeout = '5s';
lock table public.mentor_tasks, public.mentor_task_attempts, public.push_notification_queue in access exclusive mode;

drop function if exists public.prompt_follow_through_action(uuid,bigint,text);
drop function if exists public.review_follow_through_action(uuid,jsonb,jsonb,bigint,text);
drop function if exists public.change_follow_through_action(uuid,jsonb,jsonb,bigint,text);
drop function if exists public.approve_follow_through_action(jsonb,jsonb,text);

drop trigger if exists push_notification_queue_claim_stamp on public.push_notification_queue;
drop function if exists private.stamp_push_notification_delivery_claim();
alter table public.push_notification_queue drop column if exists claimed_at;

drop policy if exists push_notification_queue_insert_own on public.push_notification_queue;
drop policy if exists push_notification_queue_delete_own on public.push_notification_queue;
create policy push_notification_queue_insert_own on public.push_notification_queue for insert to authenticated
  with check (user_id=(select auth.uid()) and status='pending' and attempt_count=0);
create policy push_notification_queue_delete_own on public.push_notification_queue for delete to authenticated
  using (user_id=(select auth.uid()));

drop policy if exists mentor_task_attempts_insert_own on public.mentor_task_attempts;
drop policy if exists mentor_task_attempts_update_own on public.mentor_task_attempts;
drop policy if exists mentor_task_attempts_delete_own on public.mentor_task_attempts;
create policy mentor_task_attempts_insert_own on public.mentor_task_attempts for insert to authenticated with check (user_id=(select auth.uid()));
create policy mentor_task_attempts_update_own on public.mentor_task_attempts for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy mentor_task_attempts_delete_own on public.mentor_task_attempts for delete to authenticated using (user_id=(select auth.uid()));

drop policy if exists mentor_tasks_insert_own on public.mentor_tasks;
drop policy if exists mentor_tasks_update_own on public.mentor_tasks;
drop policy if exists mentor_tasks_delete_own on public.mentor_tasks;
create policy mentor_tasks_insert_own on public.mentor_tasks for insert to authenticated with check (user_id=(select auth.uid()));
create policy mentor_tasks_update_own on public.mentor_tasks for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy mentor_tasks_delete_own on public.mentor_tasks for delete to authenticated using (user_id=(select auth.uid()));

drop function if exists private.complete_follow_through_operation(uuid,text,uuid,jsonb);
drop function if exists private.claim_follow_through_operation(uuid,text,text,jsonb);
drop table if exists private.follow_through_operations;
alter table public.mentor_tasks drop column if exists follow_through_version;

release savepoint marg_atomic_follow_through_rollback;
