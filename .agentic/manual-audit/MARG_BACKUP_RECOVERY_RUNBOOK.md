# MARG Operator-Managed Backup and Recovery Runbook

**Production project:** Marg (`kduqtrumhveteyjkyltf`, `ap-south-1`)  
**Plan:** Supabase Free  
**Backup format:** encrypted logical PostgreSQL archive plus encrypted Storage objects  
**Never store backup artifacts or keys in the Git repository.**

## 1. What this workflow produces

For one shared `MARG_BACKUP_ID`, the tools create two independent packages outside the repository:

```text
MARG_BACKUP_ROOT/
├── database/<backup-id>/
│   ├── manifest.json
│   └── artifacts/
│       ├── database.dump.margenc
│       └── roles.sql.margenc
└── storage/<backup-id>/
    ├── manifest.json
    └── artifacts/
        ├── storage-catalog.json.margenc
        └── blobs/<opaque-sha256>.margenc
```

The plaintext manifests contain timestamps, counts, encrypted-file checksums and encryption metadata, but no Storage object paths. Each manifest is authenticated with HMAC-SHA256. All database content, role definitions, Storage object bytes, bucket configuration and original object paths are encrypted with AES-256-GCM.

Database and Storage are separate because Supabase database backups contain only Storage metadata, not the object bytes.

## 2. Prerequisites

### Required tools

- PostgreSQL 17 or newer: `pg_dump`, `pg_restore`, `pg_dumpall`, `psql`.
- Node.js 22 or newer. This workspace has a bundled Node 24 executable at:
  `/Users/garvsinghal/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node`

The current machine does **not** have the PostgreSQL tools installed. Install PostgreSQL 17 client tools through an approved package source before trying a production database backup. The Supabase CLI is not required by these scripts.

### Required secure locations

Choose two locations outside the repository:

1. An encrypted backup destination with adequate capacity and mode `700`.
2. A key location on a different encrypted medium or credential store, also outside the repository.

The scripts reject a backup root or key inside the Git checkout. The key file must have mode `600` and contain exactly 32 random bytes (or a supported 32-byte hex/base64 representation).

Generate a key only after choosing the secure external key destination:

```bash
NODE=/Users/garvsinghal/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node
REPO=/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main
"$NODE" "$REPO/scripts/backup-crypto.mjs" generate-key \
  --out /absolute/secure/key-location/marg-production-backup.key \
  --repository-root "$REPO"
```

Do not keep the only copy of the key beside the backup. Losing the key makes every backup unrecoverable.

## 3. Configure credentials without exposing them

Do not paste credentials into chat, shell history, source files or repository `.env` files.

Recommended database setup:

- Store the database password in a mode-`600` libpq password file outside the repository.
- Point `PGPASSFILE` to that file.
- Put a password-free direct or session-pooler PostgreSQL URL in `MARG_PRODUCTION_DATABASE_URL`.
- The URL must contain the production project reference so the script can reject an accidental project mismatch.

Recommended Storage setup:

```bash
read -s MARG_SUPABASE_SERVICE_ROLE_KEY
export MARG_SUPABASE_SERVICE_ROLE_KEY
```

This reads the value without placing it in shell history. Clear it after the run. The service-role key is used only by the local operator script to enumerate and download Storage bytes; it must never enter browser code or Git.

Required non-secret and secret environment variables:

```bash
export MARG_BACKUP_ROOT=/absolute/encrypted/backup/destination
export MARG_BACKUP_KEY_FILE=/absolute/secure/key-location/marg-production-backup.key
export MARG_BACKUP_NODE=/Users/garvsinghal/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node
export MARG_BACKUP_PROJECT_REF=kduqtrumhveteyjkyltf
export MARG_SUPABASE_URL=https://kduqtrumhveteyjkyltf.supabase.co
export MARG_PRODUCTION_DATABASE_URL='postgresql://approved-user@approved-production-host:5432/postgres'
export PGPASSFILE=/absolute/secure/path/.pgpass
```

The scripts do not print credential values.

## 4. Create a migration-grade backup

For a backup immediately before Goals/Journey migration, first stop or block application writes and confirm that the write freeze is effective. Then use one shared ID:

```bash
export MARG_BACKUP_ID="marg-prod-pre-goals-$(date -u +%Y%m%dT%H%M%SZ)"
export MARG_BACKUP_CUTOFF_KIND=application-write-freeze
export MARG_REQUIRE_WRITE_FREEZE=1
export MARG_BACKUP_EXECUTE=I_UNDERSTAND_THIS_READS_PRODUCTION_DATA
```

Run the database component:

```bash
cd /Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main
/bin/bash scripts/backup-database.sh
```

Run the Storage component while writes remain frozen:

```bash
"$MARG_BACKUP_NODE" scripts/backup-storage.mjs
```

The Storage exporter:

- paginates every bucket and every directory;
- recursively follows folder entries;
- rejects duplicate paths and repeated pages;
- downloads and encrypts each object without retaining a plaintext object file;
- validates downloaded byte counts when Storage metadata supplies a size;
- inventories Storage again after export; and
- fails the entire package if the before/after inventory fingerprints differ.

Do not resume writes until both packages report successful manifest verification and the output directories have been copied to the approved off-site location.

After the run:

```bash
unset MARG_SUPABASE_SERVICE_ROLE_KEY MARG_PRODUCTION_DATABASE_URL MARG_BACKUP_EXECUTE
```

## 5. Verify an existing package

Run this for each component manifest:

```bash
"$MARG_BACKUP_NODE" scripts/backup-crypto.mjs verify-manifest \
  --manifest "$MARG_BACKUP_ROOT/database/$MARG_BACKUP_ID/manifest.json" \
  --key-file "$MARG_BACKUP_KEY_FILE" \
  --repository-root "$PWD"

"$MARG_BACKUP_NODE" scripts/backup-crypto.mjs verify-manifest \
  --manifest "$MARG_BACKUP_ROOT/storage/$MARG_BACKUP_ID/manifest.json" \
  --key-file "$MARG_BACKUP_KEY_FILE" \
  --repository-root "$PWD"
```

Verification checks the manifest HMAC, encrypted size and SHA-256, AES-GCM authentication tag, decrypted size and plaintext SHA-256. It does not retain decrypted data.

## 6. Database recovery rehearsal

Never rehearse against production.

1. Create a new disposable Supabase project under separate approval and cost confirmation.
2. Do not point MARG, Cloudflare, Vercel or DNS at it.
3. Do not deploy `send-web-push` or copy production notification/provider secrets.
4. Configure the target to prevent outbound effects. Treat `pg_net`, `pg_cron`, Vault secrets, webhooks and notification queue processing as hazardous.
5. Decrypt into a mode-`700` temporary directory outside the repository:

   ```bash
   "$MARG_BACKUP_NODE" scripts/backup-crypto.mjs decrypt \
     --in "$MARG_BACKUP_ROOT/database/$MARG_BACKUP_ID/artifacts/database.dump.margenc" \
     --out /secure/temporary/restore/database.dump \
     --key-file "$MARG_BACKUP_KEY_FILE" \
     --repository-root "$PWD"

   "$MARG_BACKUP_NODE" scripts/backup-crypto.mjs decrypt \
     --in "$MARG_BACKUP_ROOT/database/$MARG_BACKUP_ID/artifacts/roles.sql.margenc" \
     --out /secure/temporary/restore/roles.sql \
     --key-file "$MARG_BACKUP_KEY_FILE" \
     --repository-root "$PWD"
   ```

6. Inspect the archive inventory without displaying row data:

   ```bash
   pg_restore --list /secure/temporary/restore/database.dump > /secure/temporary/restore/archive.list
   ```

7. Create a reviewed restore list. Exclude or defer outbound-capable material (`cron`, `net`, production Vault data, webhooks and notification-processing triggers) until the target is isolated. A full custom archive intentionally preserves these definitions; restoring them blindly is unsafe.
8. Do not blindly execute the entire roles file against Supabase-managed roles. Review it and restore only MARG-specific custom roles. Role passwords are intentionally absent and must be set independently if any are needed.
9. Restore the reviewed pre-data, data and post-data sections to the **disposable target only** with PostgreSQL 17 tools. Use `--exit-on-error` for each reviewed phase. Do not use `--clean` against an initialized Supabase project without Supabase support and an approved destructive plan.
10. Reapply and verify only the intended grants, RLS policies and functions. Supabase-managed schemas already exist in a new project, so name conflicts must be reviewed rather than ignored wholesale.
11. Run catalog parity, row-count, FK, RLS, Auth login and application smoke checks without paid model calls or notifications.

Because the target connection and archive inventory are not available until a real backup exists, the final `pg_restore --use-list` command must be generated from that reviewed archive. A generic destructive restore command is deliberately not embedded here.

## 7. Storage recovery rehearsal

1. Keep the disposable project's application and notification integrations disconnected.
2. Decrypt `storage-catalog.json.margenc` into a secure temporary location.
3. Recreate bucket settings from the encrypted catalog.
4. For each catalog object, decrypt its opaque `encrypted_blob` and stream it to the catalog's bucket and `object_path` using an admin credential for the disposable project.
5. Use `upsert: false` for the first rehearsal so pre-existing objects cause a visible failure instead of silent overwrite.
6. After upload, enumerate the target with pagination and compare:
   - bucket count and configuration;
   - object count;
   - path set;
   - object size; and
   - SHA-256 after downloading from the target.
7. Do not declare recovery successful if only `storage.objects` metadata exists. The actual bytes must pass checksum comparison.

The current task implements and dummy-tests export, encryption and verification. A target-specific Storage restore executor is intentionally not run because no disposable target or target admin credential was authorized.

## 8. Recovery acceptance checklist

- [ ] Database and Storage manifests share the approved backup ID.
- [ ] Both use `application-write-freeze` cutoff metadata.
- [ ] Both manifest HMACs and every artifact checksum/authentication tag verify.
- [ ] Backup key has an independently recoverable copy.
- [ ] Encrypted packages have an off-site copy.
- [ ] Disposable database restore completes with reviewed exclusions.
- [ ] Auth, RLS, grants, functions and row counts pass.
- [ ] Storage bucket/object counts, paths, sizes and hashes pass.
- [ ] No outbound cron, network, push or webhook action fires.
- [ ] Restore time and required manual settings are recorded.
- [ ] Production remains untouched throughout rehearsal.

Goals/Journey migration remains **NO-GO** until this checklist is evidenced.

