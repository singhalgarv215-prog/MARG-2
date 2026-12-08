# MARG Backup and Recovery Implementation Report

**Date:** 27 November 2026  
**Workspace:** `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
**Production project:** Marg (`kduqtrumhveteyjkyltf`)  
**Result:** Local tooling implemented; production backup not executed.

## 1. Implemented locally

| Deliverable | File | Status |
|---|---|---|
| Database backup | `scripts/backup-database.sh` | Implemented. Creates a PostgreSQL custom-format full logical archive plus role definitions, validates the archive, encrypts both, seals and verifies a manifest. |
| Storage backup | `scripts/backup-storage.mjs` | Implemented. Paginates buckets/folders, exports actual bytes, encrypts objects immediately, creates an encrypted path/catalog mapping, repeats inventory and fails on drift. |
| Encryption/integrity | `scripts/backup-crypto.mjs` | Implemented using AES-256-GCM, HKDF-SHA256, per-file salt/IV, SHA-256, manifest HMAC and permission-checked external key files. |
| Manifest format | `scripts/backup-manifest.schema.json` | JSON Schema added for `marg-backup-manifest-v1`. |
| Recovery instructions | `.agentic/manual-audit/MARG_BACKUP_RECOVERY_RUNBOOK.md` | Implemented, including isolated database and Storage rehearsal controls. |
| Regression checks | `backup-tooling.test.mjs` | Implemented with dummy encryption, tamper detection, manifest verification and fully mocked Storage export. |

Every production execution path requires:

- an explicit confirmation value;
- the exact production project reference/origin;
- a pre-existing absolute backup destination outside Git;
- an absolute mode-`600` key file outside Git; and
- production credentials supplied only through the local process environment/libpq configuration.

Partial backup directories are deleted on failure. Final directories appear only after encryption and manifest verification succeed.

## 2. Verified with dummy data

The local suite passes seven checks:

1. AES-256-GCM encryption/decryption round trip.
2. Authentication failure after encrypted-artifact tampering.
3. Manifest HMAC plus encrypted/decrypted checksum validation.
4. Storage bucket pagination and recursive folder traversal.
5. Complete mocked Storage export of two objects, including encrypted catalog and hidden plaintext paths.
6. Database script fail-closed behavior before any production access when confirmation is absent.
7. Manifest schema coverage of encryption and checksum fields.

JavaScript syntax and Bash syntax checks also pass. The Storage test uses an in-process mock and makes no network request.

## 3. Production backup actually completed

**No.**

No production database row, Auth record or Storage object was downloaded. No backup artifact or encryption key was created for production. No restore was attempted.

Execution stopped at the intended safety boundary because the backup destination and production encryption key have not been confirmed, PostgreSQL client tools are absent, and production connection credentials are not configured in the environment.

## 4. Environment findings

| Item | Finding |
|---|---|
| `pg_dump`, `pg_restore`, `pg_dumpall`, `psql` | Missing. PostgreSQL 17 tools are required. |
| Supabase CLI | Missing; not required by the implemented workflow. |
| `age`, GPG | Missing. |
| OpenSSL | LibreSSL 3.3.6 present, but not used because the Node implementation provides authenticated AES-256-GCM consistently. |
| Node.js | Not on normal PATH; bundled Node v24.22.1 is available and supported by the scripts. |
| Production backup environment variables | None detected. Values were never queried or printed. |
| Existing backup scripts | None existed before this task. |

The database backup uses native `pg_dump` rather than Supabase CLI because Supabase CLI's default schema dump excludes managed schemas including `auth`, `storage` and extension schemas. The custom-format archive captures the accessible full database state; role definitions are separately encrypted. Custom role passwords are deliberately omitted and must be reset after recovery.

The Storage implementation follows current Supabase list/download behavior: paginated listing, folder entries distinguished from file entries, authenticated private-object download and a service-role operator credential. It does not assume database metadata equals object-byte recovery.

## 5. Still requiring operator action

1. Select and mount an encrypted backup destination outside the repository.
2. Select a separate secure key location and create/custody the 32-byte backup key.
3. Install PostgreSQL 17 client tools from an approved source.
4. Configure the production database connection using libpq/`PGPASSFILE`, without placing the password in Git or chat.
5. Load the production Storage service-role credential into the local shell without writing it to a repository file.
6. Approve a maintenance/write-freeze window.
7. Run database and Storage backups with the same backup ID.
8. Copy the encrypted packages off-site and verify them again there.
9. Authorize and fund a disposable Supabase project for a restore rehearsal.

## 6. Remaining blockers before production migrations

- No production recovery artifact exists yet.
- PostgreSQL 17 client tools are unavailable.
- No approved external backup/key destinations are configured.
- No database or Storage production credential is locally configured.
- No synchronized application write freeze has been scheduled.
- No isolated restore rehearsal has succeeded.
- No target-specific Storage restore has been executed and checksum-verified.

Goals/Journey production migration therefore remains **NO-GO**.

## 7. Exact next action

**Choose an absolute path on an encrypted disk for `MARG_BACKUP_ROOT`, and a different secure absolute path for `MARG_BACKUP_KEY_FILE`; then install PostgreSQL 17 client tools.**

Do not send either the key or production credentials in chat. Once those paths and tools exist, run the key-generation and environment-configuration steps in `MARG_BACKUP_RECOVERY_RUNBOOK.md`, confirm a write-freeze window, and only then authorize the first production read-only backup run.

