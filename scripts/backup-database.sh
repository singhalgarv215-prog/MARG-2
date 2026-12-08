#!/usr/bin/env bash
set -euo pipefail
umask 077

PROJECT_REF="kduqtrumhveteyjkyltf"
PROJECT_REGION="ap-south-1"
REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
CRYPTO_SCRIPT="$REPOSITORY_ROOT/scripts/backup-crypto.mjs"
PARTIAL_DIR=""

fail() {
  printf 'backup-database: %s\n' "$1" >&2
  exit 1
}

cleanup() {
  if [[ -n "$PARTIAL_DIR" && -d "$PARTIAL_DIR" ]]; then
    rm -rf -- "$PARTIAL_DIR"
  fi
}
trap cleanup EXIT INT TERM HUP

require_command() {
  command -v "$1" >/dev/null 2>&1 || fail "required command is missing: $1"
}

resolve_node() {
  if [[ -n "${MARG_BACKUP_NODE:-}" ]]; then
    [[ -x "$MARG_BACKUP_NODE" ]] || fail "MARG_BACKUP_NODE is not executable"
    printf '%s\n' "$MARG_BACKUP_NODE"
    return
  fi
  if command -v node >/dev/null 2>&1; then
    command -v node
    return
  fi
  local bundled="/Users/garvsinghal/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
  [[ -x "$bundled" ]] || fail "Node.js is required; set MARG_BACKUP_NODE to an approved Node 22+ executable"
  printf '%s\n' "$bundled"
}

[[ "${MARG_BACKUP_EXECUTE:-}" == "I_UNDERSTAND_THIS_READS_PRODUCTION_DATA" ]] || \
  fail "production read confirmation is absent; set MARG_BACKUP_EXECUTE=I_UNDERSTAND_THIS_READS_PRODUCTION_DATA only after destination and key setup are approved"
[[ "${MARG_BACKUP_PROJECT_REF:-$PROJECT_REF}" == "$PROJECT_REF" ]] || fail "project reference must be $PROJECT_REF"
[[ -n "${MARG_BACKUP_ROOT:-}" ]] || fail "MARG_BACKUP_ROOT is required"
[[ "$MARG_BACKUP_ROOT" = /* ]] || fail "MARG_BACKUP_ROOT must be an absolute path"
[[ -d "$MARG_BACKUP_ROOT" ]] || fail "MARG_BACKUP_ROOT must already exist"
BACKUP_ROOT="$(cd "$MARG_BACKUP_ROOT" && pwd -P)"
case "$BACKUP_ROOT/" in
  "$REPOSITORY_ROOT/"*) fail "backup destination must be outside the Git repository" ;;
esac

[[ -n "${MARG_BACKUP_KEY_FILE:-}" ]] || fail "MARG_BACKUP_KEY_FILE is required"
[[ "$MARG_BACKUP_KEY_FILE" = /* ]] || fail "MARG_BACKUP_KEY_FILE must be an absolute path"
[[ -f "$MARG_BACKUP_KEY_FILE" ]] || fail "MARG_BACKUP_KEY_FILE must already exist"
KEY_REAL="$(cd "$(dirname "$MARG_BACKUP_KEY_FILE")" && pwd -P)/$(basename "$MARG_BACKUP_KEY_FILE")"
case "$(cd "$(dirname "$MARG_BACKUP_KEY_FILE")" 2>/dev/null && pwd -P)/" in
  "$REPOSITORY_ROOT/"*) fail "backup key must be outside the Git repository" ;;
esac
case "$KEY_REAL" in
  "$BACKUP_ROOT"|"$BACKUP_ROOT/"*) fail "backup key must be stored separately from backup artifacts" ;;
esac
[[ -n "${MARG_PRODUCTION_DATABASE_URL:-}" ]] || fail "MARG_PRODUCTION_DATABASE_URL is required"
[[ "$MARG_PRODUCTION_DATABASE_URL" == *"$PROJECT_REF"* ]] || fail "database connection does not identify the approved production project"

for tool in pg_dump pg_restore pg_dumpall psql; do require_command "$tool"; done
NODE_BIN="$(resolve_node)"
"$NODE_BIN" --version >/dev/null
"$NODE_BIN" "$CRYPTO_SCRIPT" key-info --key-file "$MARG_BACKUP_KEY_FILE" --repository-root "$REPOSITORY_ROOT" >/dev/null
MARG_VALIDATION_ROOT="$BACKUP_ROOT" MARG_VALIDATION_DATABASE_URL="$MARG_PRODUCTION_DATABASE_URL" "$NODE_BIN" --input-type=module <<'NODE'
import { statSync } from 'node:fs';
const root = statSync(process.env.MARG_VALIDATION_ROOT);
if ((root.mode & 0o077) !== 0) throw new Error('MARG_BACKUP_ROOT must not allow group or other access (use mode 700)');
const url = new URL(process.env.MARG_VALIDATION_DATABASE_URL);
if (url.password || url.searchParams.has('password')) throw new Error('database password must use PGPASSFILE, not the connection URL');
NODE

PG_DUMP_MAJOR="$(pg_dump --version | sed -E 's/.* ([0-9]+)(\..*)?$/\1/')"
[[ "$PG_DUMP_MAJOR" =~ ^[0-9]+$ ]] || fail "could not determine pg_dump major version"
[[ "$PG_DUMP_MAJOR" -ge 17 ]] || fail "pg_dump 17 or newer is required for the production PostgreSQL 17 database"

CUTOFF_KIND="${MARG_BACKUP_CUTOFF_KIND:-best-effort-live-read}"
[[ "$CUTOFF_KIND" == "best-effort-live-read" || "$CUTOFF_KIND" == "application-write-freeze" ]] || fail "invalid MARG_BACKUP_CUTOFF_KIND"
if [[ "${MARG_REQUIRE_WRITE_FREEZE:-0}" == "1" && "$CUTOFF_KIND" != "application-write-freeze" ]]; then
  fail "this run requires a confirmed application write freeze"
fi

STARTED_AT="$(date -u +'%Y-%m-%dT%H:%M:%SZ')"
DEFAULT_ID="marg-db-${PROJECT_REF}-$(date -u +'%Y%m%dT%H%M%SZ')"
BACKUP_ID="${MARG_BACKUP_ID:-$DEFAULT_ID}"
[[ "$BACKUP_ID" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{11,159}$ ]] || fail "MARG_BACKUP_ID contains unsafe characters or has an invalid length"

COMPONENT_ROOT="$BACKUP_ROOT/database"
FINAL_DIR="$COMPONENT_ROOT/$BACKUP_ID"
PARTIAL_DIR="$COMPONENT_ROOT/.partial-$BACKUP_ID-$$"
[[ ! -e "$FINAL_DIR" && ! -e "$PARTIAL_DIR" ]] || fail "backup ID already exists"
mkdir -p "$PARTIAL_DIR/artifacts"
chmod 700 "$PARTIAL_DIR" "$PARTIAL_DIR/artifacts"

SERVER_VERSION="$(psql "$MARG_PRODUCTION_DATABASE_URL" -X -A -t -v ON_ERROR_STOP=1 -c 'show server_version')"
[[ "$SERVER_VERSION" == 17.* ]] || fail "connected database is not PostgreSQL 17"
MIGRATION_VERSION="$(psql "$MARG_PRODUCTION_DATABASE_URL" -X -A -t -v ON_ERROR_STOP=1 -c "select coalesce((select version::text || '_' || name from supabase_migrations.schema_migrations order by version desc limit 1), 'none')")"
CUTOFF_START="$(psql "$MARG_PRODUCTION_DATABASE_URL" -X -A -t -v ON_ERROR_STOP=1 -c "select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")"

PLAIN_DB="$PARTIAL_DIR/database.dump"
PLAIN_ROLES="$PARTIAL_DIR/roles.sql"
pg_dump \
  --dbname="$MARG_PRODUCTION_DATABASE_URL" \
  --format=custom \
  --compress=9 \
  --serializable-deferrable \
  --no-password \
  --file="$PLAIN_DB"
pg_dumpall \
  --database="$MARG_PRODUCTION_DATABASE_URL" \
  --roles-only \
  --no-role-passwords \
  --no-password \
  --file="$PLAIN_ROLES"

MIN_DB_BYTES="${MARG_MIN_DATABASE_DUMP_BYTES:-1024}"
[[ "$MIN_DB_BYTES" =~ ^[0-9]+$ ]] || fail "MARG_MIN_DATABASE_DUMP_BYTES must be an integer"
[[ -s "$PLAIN_DB" && "$(wc -c < "$PLAIN_DB" | tr -d ' ')" -ge "$MIN_DB_BYTES" ]] || fail "database dump is empty or unexpectedly small"
[[ -s "$PLAIN_ROLES" ]] || fail "role dump is empty"
pg_restore --list "$PLAIN_DB" > "$PARTIAL_DIR/database.contents"
[[ -s "$PARTIAL_DIR/database.contents" ]] || fail "pg_restore could not enumerate the database dump"

DB_ENCRYPTED="$PARTIAL_DIR/artifacts/database.dump.margenc"
ROLES_ENCRYPTED="$PARTIAL_DIR/artifacts/roles.sql.margenc"
DB_META="$($NODE_BIN "$CRYPTO_SCRIPT" encrypt --in "$PLAIN_DB" --out "$DB_ENCRYPTED" --key-file "$MARG_BACKUP_KEY_FILE" --repository-root "$REPOSITORY_ROOT")"
ROLES_META="$($NODE_BIN "$CRYPTO_SCRIPT" encrypt --in "$PLAIN_ROLES" --out "$ROLES_ENCRYPTED" --key-file "$MARG_BACKUP_KEY_FILE" --repository-root "$REPOSITORY_ROOT")"
rm -f -- "$PLAIN_DB" "$PLAIN_ROLES" "$PARTIAL_DIR/database.contents"

CUTOFF_END="$(psql "$MARG_PRODUCTION_DATABASE_URL" -X -A -t -v ON_ERROR_STOP=1 -c "select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')")"
COMPLETED_AT="$(date -u +'%Y-%m-%dT%H:%M:%SZ')"
export DB_META ROLES_META BACKUP_ID PROJECT_REF PROJECT_REGION STARTED_AT COMPLETED_AT CUTOFF_KIND CUTOFF_START CUTOFF_END SERVER_VERSION MIGRATION_VERSION
export MANIFEST_PATH="$PARTIAL_DIR/manifest.json"
"$NODE_BIN" --input-type=module <<'NODE'
import { writeFileSync } from 'node:fs';
const db = { kind: 'postgres_custom_dump', path: 'artifacts/database.dump.margenc', ...JSON.parse(process.env.DB_META) };
const roles = { kind: 'postgres_roles_sql', path: 'artifacts/roles.sql.margenc', ...JSON.parse(process.env.ROLES_META) };
const manifest = {
  format: 'marg-backup-manifest-v1',
  backup_id: process.env.BACKUP_ID,
  component: 'database',
  project_ref: process.env.PROJECT_REF,
  region: process.env.PROJECT_REGION,
  started_at: process.env.STARTED_AT,
  completed_at: process.env.COMPLETED_AT,
  cutoff: { kind: process.env.CUTOFF_KIND, start: process.env.CUTOFF_START, end: process.env.CUTOFF_END },
  database: {
    server_version: process.env.SERVER_VERSION,
    source_migration: process.env.MIGRATION_VERSION,
    dump_format: 'PostgreSQL custom',
    role_passwords_included: false,
  },
  artifacts: [db, roles],
  summary: {
    artifact_count: 2,
    plaintext_bytes: db.plaintext_bytes + roles.plaintext_bytes,
    encrypted_bytes: db.encrypted_bytes + roles.encrypted_bytes,
  },
};
writeFileSync(process.env.MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
NODE

"$NODE_BIN" "$CRYPTO_SCRIPT" seal-manifest --manifest "$PARTIAL_DIR/manifest.json" --key-file "$MARG_BACKUP_KEY_FILE" --repository-root "$REPOSITORY_ROOT" >/dev/null
"$NODE_BIN" "$CRYPTO_SCRIPT" verify-manifest --manifest "$PARTIAL_DIR/manifest.json" --key-file "$MARG_BACKUP_KEY_FILE" --repository-root "$REPOSITORY_ROOT" >/dev/null

mkdir -p "$COMPONENT_ROOT"
mv "$PARTIAL_DIR" "$FINAL_DIR"
PARTIAL_DIR=""
trap - EXIT INT TERM HUP
printf 'Database backup completed and verified: %s\n' "$FINAL_DIR"
printf 'Backup ID: %s\n' "$BACKUP_ID"
