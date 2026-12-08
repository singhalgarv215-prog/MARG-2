#!/usr/bin/env bash
set -euo pipefail

# Disposable PostgreSQL integration runner. It never chooses a database URL.
# The explicit opt-in and low-user-count guard are deliberate safety barriers.
: "${DISPOSABLE_DATABASE_URL:?Set DISPOSABLE_DATABASE_URL for an isolated disposable database}"
if [[ "${MARG_ALLOW_DISPOSABLE_DB_TESTS:-}" != "yes" ]]; then
  echo "Refusing to run: set MARG_ALLOW_DISPOSABLE_DB_TESTS=yes for a disposable database." >&2
  exit 2
fi
if [[ "${MARG_DISPOSABLE_DATABASE_CONFIRM:-}" != "DESTROYABLE_LOCAL_TEST_DATABASE" ]]; then
  echo "Refusing to run: MARG_DISPOSABLE_DATABASE_CONFIRM must explicitly identify a destroyable test database." >&2
  exit 2
fi
: "${MARG_DISPOSABLE_DATABASE_NAME:?Set MARG_DISPOSABLE_DATABASE_NAME to the exact disposable database name}"
if [[ ! "$MARG_DISPOSABLE_DATABASE_NAME" =~ ^marg_(disposable|atomic_test)_[A-Za-z0-9_]+$ ]]; then
  echo "Refusing to run: disposable database name must use the marg_disposable_* or marg_atomic_test_* prefix." >&2
  exit 2
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
node_bin="${NODE_BIN:-node}"
# Parse and normalize the complete target before invoking psql. This rejects
# encoded/IDNA hosted names and libpq query parameters that can redirect the
# connection independently of the visible URL host.
"$node_bin" "$root/scripts/validate-disposable-database-target.cjs"
psql_bin="${PSQL_BIN:-psql}"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/marg-atomic-pg.XXXXXX")"
holder_pid=""
cleanup() {
  if [[ -n "$holder_pid" ]] && kill -0 "$holder_pid" 2>/dev/null; then kill "$holder_pid" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT INT TERM

# The database behavior suites deliberately raise one final exception so the
# surrounding psql -1 transaction rolls every synthetic fixture back. Treat
# only that exact, fully reported rollback as success; any assertion failure,
# missing marker, or unexpected zero exit remains a hard failure.
run_rollback_suite() {
  local sql_file="$1"
  local result_marker="$2"
  local log_file="$3"
  local suite_status

  set +e
  "$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -1 -v ON_ERROR_STOP=1 \
    -f "$sql_file" >"$log_file" 2>&1
  suite_status=$?
  set -e

  if (( suite_status == 0 )); then
    echo "FAIL: rollback suite unexpectedly committed: $sql_file" >&2
    exit 10
  fi
  if ! grep -qF "$result_marker" "$log_file"; then
    echo "FAIL: rollback suite did not reach its expected completion marker: $sql_file" >&2
    sed -n '1,40p' "$log_file" >&2
    exit 11
  fi
  if grep -qE '(^|[[:space:]])FAIL([[:space:]]|:)' "$log_file"; then
    echo "FAIL: rollback suite reported a failed assertion: $sql_file" >&2
    sed -n '1,80p' "$log_file" >&2
    exit 12
  fi
  if ! grep -qF 'PASS ' "$log_file"; then
    echo "FAIL: rollback suite reported no passing assertions: $sql_file" >&2
    exit 13
  fi
}

"$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 <<'SQL' >"$tmp/preflight"
select current_database();
select coalesce(inet_server_addr()::text,'local-socket');
select count(*) from auth.users;
select case when to_regclass('public.mentor_tasks') is not null then 'mentor_tasks_ok' else 'missing' end;
select coalesce((select tgenabled::text from pg_trigger where tgrelid='public.mentor_tasks'::regclass and tgname='mentor_tasks_archived_guard' and not tgisinternal),'missing');
SQL
actual_database="$(sed -n '1p' "$tmp/preflight")"
server_address="$(sed -n '2p' "$tmp/preflight")"
user_count="$(sed -n '3p' "$tmp/preflight")"
original_trigger_mode="$(sed -n '5p' "$tmp/preflight")"
if [[ "$actual_database" != "$MARG_DISPOSABLE_DATABASE_NAME" ]]; then
  echo "Refusing to run: connected database does not match MARG_DISPOSABLE_DATABASE_NAME." >&2
  exit 3
fi
if [[ "$server_address" != "local-socket" && "$server_address" != "127.0.0.1" && "$server_address" != "::1" ]]; then
  if [[ "${MARG_ALLOW_REMOTE_DISPOSABLE_DB:-}" != "yes" || -z "${MARG_DISPOSABLE_SERVER_ADDRESS:-}" || "$server_address" != "$MARG_DISPOSABLE_SERVER_ADDRESS" ]]; then
    echo "Refusing to run: remote databases require an exact server-address allowlist and explicit remote-disposable opt-in." >&2
    exit 3
  fi
fi
if [[ ! "$user_count" =~ ^[0-9]+$ ]] || (( user_count > 50 )); then
  echo "Refusing to run: disposable database guard failed." >&2
  exit 3
fi
if [[ "$(sed -n '4p' "$tmp/preflight")" != "mentor_tasks_ok" ]]; then
  echo "Refusing to run: prerequisite schema is absent." >&2
  exit 3
fi
case "$original_trigger_mode" in O|R|A) ;; *) echo "Refusing to run: archived-goal guard is missing or disabled before the test." >&2; exit 3;; esac

"$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -f "$root/supabase/tests/atomic_follow_through_lock_holder.sql" >"$tmp/holder.log" 2>&1 &
holder_pid=$!
holder_ready="f"
for _ in {1..100}; do
  kill -0 "$holder_pid" 2>/dev/null || { echo "Lock holder exited before becoming ready." >&2; exit 4; }
  holder_ready="$("$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -c "select exists(select 1 from pg_locks where relation='public.mentor_tasks'::regclass and mode='RowExclusiveLock' and granted)")"
  [[ "$holder_ready" == "t" ]] && break
  sleep 0.1
done
[[ "$holder_ready" == "t" ]] || { echo "Lock holder did not acquire the expected database lock." >&2; exit 4; }

set +e
"$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -1 \
  -f "$root/supabase/tests/atomic_follow_through_lock_probe.sql" >"$tmp/probe.log" 2>&1
probe_status=$?
set -e
if (( probe_status == 0 )); then
  echo "FAIL: real migration unexpectedly acquired the lock." >&2
  exit 5
fi
if ! grep -q '55P03' "$tmp/probe.log"; then
  echo "FAIL: real migration did not report expected SQLSTATE 55P03." >&2
  sed -n '1,30p' "$tmp/probe.log" >&2
  exit 6
fi
kill -0 "$holder_pid" 2>/dev/null || { echo "FAIL: holder was absent when timeout was observed." >&2; exit 7; }

"$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 <<'SQL' >"$tmp/after-timeout"
select coalesce((select tgenabled::text from pg_trigger where tgrelid='public.mentor_tasks'::regclass and tgname='mentor_tasks_archived_guard' and not tgisinternal),'missing');
select case when exists(select 1 from information_schema.columns where table_schema='public' and table_name='mentor_tasks' and column_name='follow_through_version') then 'partial' else 'rolled_back' end;
SQL
trigger_mode="$(sed -n '1p' "$tmp/after-timeout")"
[[ "$trigger_mode" == "$original_trigger_mode" ]] || { echo "FAIL: archived-goal guard mode changed after timeout." >&2; exit 8; }
[[ "$(sed -n '2p' "$tmp/after-timeout")" == "rolled_back" ]] || { echo "FAIL: timeout left partial migration state." >&2; exit 9; }

wait "$holder_pid"
holder_pid=""

# Apply, exercise real RPC/schema cases, rollback, and reapply. Every migration
# file runs under psql -1 so SAVEPOINT and transaction-local timeouts are real.
"$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -1 -v ON_ERROR_STOP=1 -f "$root/supabase/migrations/20261130000200_atomic_follow_through.sql"
applied_trigger_mode="$("$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -c "select coalesce((select tgenabled::text from pg_trigger where tgrelid='public.mentor_tasks'::regclass and tgname='mentor_tasks_archived_guard' and not tgisinternal),'missing')")"
[[ "$applied_trigger_mode" == "$original_trigger_mode" ]] || { echo "FAIL: successful migration did not restore the original trigger mode." >&2; exit 14; }
run_rollback_suite \
  "$root/supabase/tests/atomic_follow_through_integrity.sql" \
  'ATOMIC FOLLOW-THROUGH TEST RESULTS (all changes rolled back)' \
  "$tmp/integrity.log"
run_rollback_suite \
  "$root/supabase/tests/atomic_follow_through_post_audit.sql" \
  'ATOMIC FOLLOW-THROUGH POST-AUDIT RESULTS (all changes rolled back)' \
  "$tmp/post-audit.log"
"$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -1 -v ON_ERROR_STOP=1 -f "$root/supabase/migrations/20261130000200_atomic_follow_through.rollback.sql"
rollback_state="$("$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -c "select case when exists(select 1 from information_schema.columns where table_schema='public' and table_name='mentor_tasks' and column_name='follow_through_version') then 'partial' else 'rolled_back' end")"
[[ "$rollback_state" == "rolled_back" ]] || { echo "FAIL: rollback left the versioned schema partially present." >&2; exit 15; }
"$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -1 -v ON_ERROR_STOP=1 -f "$root/supabase/migrations/20261130000200_atomic_follow_through.sql"
reapplied_trigger_mode="$("$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -c "select coalesce((select tgenabled::text from pg_trigger where tgrelid='public.mentor_tasks'::regclass and tgname='mentor_tasks_archived_guard' and not tgisinternal),'missing')")"
[[ "$reapplied_trigger_mode" == "$original_trigger_mode" ]] || { echo "FAIL: migration reapplication did not restore the original trigger mode." >&2; exit 16; }

# Exercise all three valid PostgreSQL trigger modes. Each migration run must
# restore the exact pre-run mode; this is intentionally limited to an already
# validated disposable target.
for trigger_mode in O R A; do
  case "$trigger_mode" in
    O) trigger_command="enable trigger mentor_tasks_archived_guard" ;;
    R) trigger_command="enable replica trigger mentor_tasks_archived_guard" ;;
    A) trigger_command="enable always trigger mentor_tasks_archived_guard" ;;
  esac
  "$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -c "alter table public.mentor_tasks $trigger_command"
  "$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -1 -v ON_ERROR_STOP=1 -f "$root/supabase/migrations/20261130000200_atomic_follow_through.sql"
  observed_mode="$("$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -c "select tgenabled::text from pg_trigger where tgrelid='public.mentor_tasks'::regclass and tgname='mentor_tasks_archived_guard' and not tgisinternal")"
  [[ "$observed_mode" == "$trigger_mode" ]] || { echo "FAIL: trigger-mode matrix did not preserve $trigger_mode." >&2; exit 17; }
done
case "$original_trigger_mode" in
  O) restore_command="enable trigger mentor_tasks_archived_guard" ;;
  R) restore_command="enable replica trigger mentor_tasks_archived_guard" ;;
  A) restore_command="enable always trigger mentor_tasks_archived_guard" ;;
esac
"$psql_bin" "$DISPOSABLE_DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -c "alter table public.mentor_tasks $restore_command"

echo "PASS: real migration SQLSTATE 55P03, rollback safety, apply, integrity, rollback, and reapply verified."
