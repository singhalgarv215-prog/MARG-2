# MARG Batch 2 — N1–N4 Comprehensive Remediation

Date: 2026-12-02  
Workspace: `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
Branch: `marg-local-integration`  
Baseline HEAD: `e872e7296784b883a7608d388281c596d9e579ea`

## Verdict

All locally actionable N1–N4 findings are implemented and covered by offline tests. The database migration is **not production-ready evidence** until the prepared runner passes against an authorised disposable PostgreSQL instance and backup/recovery is approved. No database or browser was accessed in this remediation.

## N1 — migration lock and rollback safety

Root cause: the previous probe substituted its own `LOCK TABLE`, did not prove SQLSTATE `55P03`, and the migration's explicit `BEGIN`/`COMMIT` could conflict with an outer migration-runner transaction. Rollback had no atomic boundary or bounded lock wait. Trigger restoration also collapsed replica/always modes to origin mode.

Fix:

- Forward and rollback files require an outer transaction through a fail-closed `SAVEPOINT`; they do not issue `BEGIN` or `COMMIT`.
- `SET LOCAL lock_timeout='5s'` stays transaction-scoped.
- The archived-goal trigger must start in `O`, `R` or `A`; disabled state fails preflight.
- Backfill records and restores the exact original trigger mode on success/failure.
- Rollback takes bounded exclusive locks and is all-or-nothing.
- The lock probe includes the real migration. `run_atomic_follow_through_postgres.sh` starts a live holder, requires nonzero probe exit plus SQLSTATE `55P03`, fails if the holder disappears or the lock is acquired, verifies trigger mode and absence of partial schema, then applies, tests, rolls back and reapplies.
- The runner additionally requires the exact destructive-test confirmation string and an exact database name with a disposable-only prefix. It rejects every Supabase-hosted URL and the known production/staging project refs, verifies the connected database name, permits remote hosts only through an exact address allowlist plus an explicit remote-disposable switch, and checks trigger mode after timeout, apply and reapply plus schema absence after rollback.

Operational retry: on `55P03`, do not retry automatically. Identify/finish the blocker, confirm the guard remains `O`/`R`/`A` and no version column exists, then rerun the entire migration in one transaction during a quiet window.

## N2 — reminder lifecycle

Root cause: reminder upserts could recreate or reactivate terminal rows, and a text-only edit could recreate a physically deleted reminder.

Fix:

- Text-only edits update only an existing pending copy; sent/sending/failed/cancelled history is preserved.
- A missing/deleted reminder is not recreated by a text edit.
- Schedule change cancels only obsolete pending rows and creates the new dedupe row.
- A postpone after `sent` or `sending` gets a revision-bound replacement key. Delivered/claimed history remains immutable while exactly one new pending reminder is created; a colliding delivered-history key aborts the atomic transaction instead of silently keeping an old time.
- Consent withdrawal, review and task cancellation cancel future pending delivery.
- Optimistic task version + operation idempotency keep concurrent/retried edits atomic.
- SQL cases cover pending, sent, sending, failed, cancelled, deleted, rescheduled, post-delivery postponement, post-claim postponement and stale-version paths.

Sender contract: no queue claimant/completion implementation exists in this repository. Claiming `pending→sending`, retry/backoff, `sending→sent/failed`, lease recovery and delivery dedupe remain external and unverified. The migration does not claim sender correctness.

## N3 — monotonic cache

Root cause: task GET refresh and direct insert/update paths bypassed the monotonic cache; versionless responses used last-response-wins; stale lower versions could inject `lastPromptedAt`.

Fix:

- RPC, full task refresh, insert and update all use the monotonic cache path. A successful scoped refresh also removes rows absent from the server snapshot.
- Identity includes owner, goal and task/client reference.
- Versions must be non-negative safe integers; missing, malformed, negative, fractional and unsafe values cannot replace versioned state.
- Lower versions never replace or contribute metadata. Equal versions require a demonstrably newer strict timestamp; versionless rows replace only with demonstrably newer timestamps. Ambiguous ordering retains current state.
- Cache APIs return the cache winner, not stale network payload.
- Invalid/far-future `lastPromptedAt` is removed before caching.
- Owner/goal scope and a refresh generation are captured before each GET. A late Goal A response cannot enter Goal B. Rows written locally after a GET began survive that older snapshot; unrelated-owner and unrelated-goal rows are discarded.

Behavioral VM tests execute the actual extracted application cache functions. These are not real-browser tests.

## N4 — timestamp correctness and repair

Root cause: `Date.parse` accepted ambiguous forms, malformed prompt metadata could suppress check-ins forever, and cache metadata lacked future bounds.

Fix:

- Parser accepts only ISO-8601 date-times with explicit `Z` or numeric offset, including fractional seconds.
- Numeric, timezone-less, impossible, malformed, invalid-offset and more-than-five-years-future schedules are rejected.
- Supabase `Date` response headers provide a bounded midpoint-adjusted clock offset for up to 30 minutes. Invalid headers, requests longer than 60 seconds and offsets over 24 hours are ignored. Follow-through writes, due selection and prompt quiet periods use that trusted time while it is fresh.
- Prompt metadata allows five minutes of clock skew. Invalid, inconsistent or more-than-five-years-future check-ins receive `_followThroughScheduleRepair` and a visible choose-new-time/cancel action; MARG does not guess a corrected timestamp. The server prompt RPC still replaces prompt metadata with `to_jsonb(now())`.
- Missing metadata remains the legitimate first prompt. Quiet-period comparison remains owner/task scoped.

V8 module/VM behavior is verified. Safari/iOS compatibility is not claimed without a real-browser run.

## Verification

Aggregate command:

```text
node scripts/run-all-local-tests.cjs
```

It discovers and runs every root `*.test.mjs` and `scripts/*.test.cjs` file in addition to the application harness. A nonzero exit, 60-second per-file timeout, missing machine-readable count, TAP failure, or incomplete numerator fails the aggregate command. SQL execution is deliberately separate:

```text
MARG_ALLOW_DISPOSABLE_DB_TESTS=yes \
MARG_DISPOSABLE_DATABASE_CONFIRM=DESTROYABLE_LOCAL_TEST_DATABASE \
MARG_DISPOSABLE_DATABASE_NAME=marg_atomic_test_example \
DISPOSABLE_DATABASE_URL='postgresql://…disposable-only…' \
supabase/tests/run_atomic_follow_through_postgres.sh
```

The SQL command was prepared but **not run** in this task. It requires an authorised disposable database with baseline/prerequisite migrations and `psql`. No production/staging URL is selected automatically.

Focused local results before aggregate finalization:

- `follow-through.test.mjs`: 52/52.
- `atomic-follow-through.test.mjs`: 41/41 (static SQL + behavioral Node VM; no PostgreSQL).
- `marg-finetuning.test.mjs`: 180/180 synthetic assertions.

Final aggregate result: **114 suites, 2,968 assertions passed**. This comprises 73 application-harness suites plus all 41 discovered standalone suites. It is local deterministic/static/mocked evidence; it is not PostgreSQL or real-browser evidence.

## Boundaries and residual blockers

No production/staging access, migration, provider call, real data, training, deployment, commit, push, reset, clean or `dist/` update occurred. The original dirty checkout was untouched. Remaining external verification: disposable PostgreSQL migration/rollback/concurrency rehearsal, real queue sender integration, real browser/Safari behavior and an approved recovery plan.
