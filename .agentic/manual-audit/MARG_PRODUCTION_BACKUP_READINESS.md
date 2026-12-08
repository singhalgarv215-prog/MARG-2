# MARG Production Backup and Recovery Readiness

**Audit date:** 27 November 2026  
**Production project:** Marg (`kduqtrumhveteyjkyltf`)  
**Mode:** Read-only  
**Workspace:** `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
**Branch / HEAD:** `marg-local-integration` / `e872e7296784b883a7608d388281c596d9e579ea`

## Executive verdict

**NO-GO for beginning production database migration work.**

The production Supabase organization is actually on the **Free** plan. Supabase's current backup policy provides user-restorable automated daily backups only to Pro, Team and Enterprise projects, and PITR is available only as an add-on to those paid plans. Consequently:

- there is no managed daily-backup entitlement for this project;
- PITR is unavailable and is not enabled;
- there is no user-restorable timestamp to record;
- the effective managed retention period is zero; and
- no restore rehearsal can currently be performed from a managed production backup.

The database itself is online and the platform health advisor reports no health lints, but that does not substitute for a recoverable pre-migration backup. A schema-only dump would protect DDL provenance without reading user rows, but it would not recover production data. Before the Goals/Journey migration begins, MARG needs either a verified paid-plan managed backup or a complete encrypted logical backup (roles, schema and data), a separate Storage-object backup, and a successful restore rehearsal in an isolated target.

## 1. Evidence and confidence

### 1.1 Verified account-side production evidence

The following was obtained through the authorized Supabase project connection without reading application rows:

| Evidence | Verified value | Source |
|---|---|---|
| Project identity | `Marg`, project ref `kduqtrumhveteyjkyltf` | Supabase project metadata |
| Organization | `Marg`, organization id `aldmhbnsrmqwemuocxhd` | Supabase organization metadata |
| Subscription | `plan: free`, `tier: tier_free` | Supabase organization metadata |
| Project state | `ACTIVE_HEALTHY` | Supabase project metadata |
| Region | `ap-south-1` | Supabase project metadata |
| Database | PostgreSQL 17; platform build reported as `17.6.1.121` | Supabase project metadata |
| Latest applied application migration | `20260926162346_bound_public_referral_rpc_writes` | Production migration history and catalog query |
| Managed development branches | None | Supabase branch inventory |
| Storage metadata | 1 bucket; 232 object metadata rows | Schema inventory only; no object or row content read |
| Edge Function | `send-web-push`, active, version 3 | Edge Function inventory |
| Health advisor | No health lints | Supabase health advisor |

### 1.2 Current Supabase policy evidence

Supabase states that it automatically backs up Pro, Team and Enterprise projects daily, with 7, 14 and up to 30 days of daily-backup access respectively. It recommends that Free projects create their own off-site exports. PITR is a paid-plan add-on. Database backups contain only Storage metadata, not the underlying Storage objects. See [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups).

Supabase's physical restore-to-new-project feature is also restricted to paid plans with physical backups. It transfers database schema, data, indexes, roles, permissions, Auth records and the encryption root key, but not Storage objects, Edge Functions or several project settings. See [Restore to a new project](https://supabase.com/docs/guides/platform/clone-project).

### 1.3 Evidence that could not be obtained

The connected read-only toolset does not expose the Dashboard backup inventory or the Management API backup-list endpoint. The existing authorized browser session could not be attached because the desktop browser-control integration reported an incompatible network-policy client. No access token or credential was requested or exposed.

This does not create ambiguity about entitlement: the actual organization metadata says Free, and current Supabase documentation excludes Free projects from managed daily backups and PITR. It does mean there is no separate Dashboard screenshot or backup-list API response in this audit.

## 2. Backup entitlement and current recovery window

| Question | Finding | Evidence / limitation |
|---|---|---|
| Current plan | **Free** | Verified account-side organization metadata. |
| Automated daily backups enabled | **No user-restorable managed daily backup entitlement** | Supabase provides automatic daily backups to Pro, Team and Enterprise; Free is told to export off-site. No contradictory account-side entitlement was found. |
| PITR available | **No** on the current plan | PITR is a paid-plan add-on. |
| PITR enabled | **No** | The project is Free and therefore ineligible. |
| Latest available restorable timestamp | **None available to the project owner** | No managed backup/PITR entitlement exists. |
| Backup retention period | **0 days of user-restorable managed history** | Pro starts at 7 days; this project is Free. |
| Physical-backup restore-to-new-project | **Unavailable on the current plan** | Paid plan plus physical backups required. |

This verdict concerns recoverability available to the MARG operator. Supabase may maintain internal platform safeguards, but those are not a customer backup contract and must not be treated as a migration rollback mechanism.

## 3. What a Supabase database backup covers

There is no current managed backup for MARG to inspect. For a future paid-plan physical backup, Supabase documents the following boundary:

### Included in a physical database clone/restore

- database schemas, tables, views and procedures;
- table data and indexes;
- database roles, permissions and database users;
- Auth schema user data, including password hashes and authentication records;
- the encryption root key used for Vault/encrypted columns;
- enabled database extensions as part of the binary database state; and
- selected infrastructure characteristics.

Daily backup downloads do not retain custom-role passwords; those passwords must be reset after restoration. This is separate from the role definitions themselves.

### Not sufficient or not included

- **Storage object bytes are not included.** Only `storage` database metadata is present. MARG currently has one bucket and 232 Storage object metadata rows, so a database-only restore could leave metadata pointing to missing objects.
- Edge Functions are not restored as deployed functions.
- Auth settings and API keys, Realtime settings, integrations and several project settings require reconfiguration.
- A manual Supabase CLI schema dump excludes Supabase-managed schemas such as `auth`, `storage`, and extension-created schemas by default; it is not equivalent to a physical backup.
- A binary clone starts external-capable extensions/jobs such as `pg_net`, `pg_cron` and wrappers in the restored project. Production has `pg_net` and `pg_cron` installed, so an isolated clone must be quarantined from external delivery before it is considered a safe rehearsal target.

## 4. Storage recovery requirement

Storage requires a separate backup and restore procedure. Before migration approval:

1. Inventory bucket configuration and object metadata without printing user file names into audit logs.
2. Export the actual object bytes to an encrypted, access-controlled backup destination.
3. Record object count, total bytes, version/checksum manifest where feasible, bucket policies and configuration.
4. Test restoring the objects into an isolated bucket/project and verify the database metadata-to-object mapping.
5. Keep the database backup and Storage-object snapshot tied to the same cutoff time.

No Storage objects were opened, downloaded, copied or modified during this audit.

## 5. Logical backup options and privacy boundary

### 5.1 Schema-only backup

**Yes, a logical schema backup can be created without reading unrelated user row content.** A schema-only dump reads database definitions, not table rows. It can preserve the production DDL needed to review and reconstruct tables, functions, policies, triggers and grants.

However, the default Supabase CLI `db dump`:

- excludes Supabase-managed schemas including `auth`, `storage` and extension-created schemas;
- contains no data by default; and
- contains no custom roles unless `--role-only` is run separately.

Therefore a schema-only dump is useful migration evidence, but **is not a recovery backup**. Current CLI behavior is documented in [Supabase CLI `db dump`](https://supabase.com/docs/reference/cli/supabase-db-dump).

### 5.2 Recovery-complete logical backup

A recovery-capable logical set requires, at minimum:

- a role-only dump;
- a reviewed schema dump;
- a full data dump covering the required schemas/tables;
- a separately secured Storage-object export;
- extension/settings inventory; and
- restoration instructions for non-database services.

The data dump necessarily reads production rows in order to serialize them. It should be produced by an authorized operator without interactively browsing or logging the contents, encrypted at rest, access-limited, checksummed, and retained according to an approved policy. This audit did not create any dump because the task is read-only and the Supabase CLI is not installed in this workspace.

Supabase's current CLI backup sequence is documented in [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).

## 6. Restore rehearsal in an isolated project

### Current answer

**Not from a managed physical backup on the current plan.** Restore-to-new-project requires a paid plan and an available physical backup.

### Safe future options

1. **Preferred managed path:** upgrade to a paid plan, wait for and verify a completed physical backup, then restore that backup into a new paid disposable project. This incurs cost and is a separate external mutation requiring approval.
2. **Logical rehearsal path:** create an empty disposable project, prevent outbound jobs/notifications, restore roles/schema/data through the documented logical process, separately restore Storage objects, then run parity and integrity checks. Project creation and restore are external mutations and were not performed here.

Do not use the existing production project as a restore target. Do not assume the already-existing `MARG Staging` project is disposable; it has its own state and was not modified. A physical clone must also be isolated before activation because `pg_net`/`pg_cron` jobs can begin running immediately after restoration.

## 7. Production migration provenance

### Applied production migration history

The production migration history contains five application migrations:

1. `20260923031837_backend_reliability_release`
2. `20260923032046_add_execution_loop_covering_indexes`
3. `20260926131541_add_time_mock_practice_blueprints`
4. `20260926154702_mock_history_evidence_integrity`
5. `20260926162346_bound_public_referral_rpc_writes`

The current production migration version is therefore:

`20260926162346_bound_public_referral_rpc_writes`

### Upcoming local Goals/Journey series

The repository contains, but production has not applied:

1. `20261104000100_goals_foundation.sql`
2. `20261105000100_goals_adoption_refs.sql`
3. `20261105000200_goal_ref_limits.sql`
4. `20261105000300_goal_lifecycle.sql`
5. `20261106000100_prerollout_hardening.sql`

The repository labels at least part of this series as staging-only pending production approval. The series creates and alters ownership-sensitive tables, functions, triggers, references and lifecycle behavior. It must not be applied until backup and restore gates are satisfied. The personal-memory migration remains disconnected and out of scope.

## 8. Current database health

Observed at `2026-11-27 10:19:33 UTC` through catalog-only queries:

| Check | Result |
|---|---|
| Platform project state | `ACTIVE_HEALTHY` |
| Supabase health advisor | No health lints |
| Database size | 132,623,507 bytes (about 126.5 MiB) |
| Database role | Primary (`pg_is_in_recovery() = false`) |
| Invalid indexes | 0 |
| Database conflicts since stats reset | 0 |
| Deadlocks since stats reset | 0 |
| Unvalidated constraints | 4 |

The four unvalidated constraints are:

- `public.chats.chats_user_id_auth_fkey`
- `public.checkins.checkins_user_id_auth_fkey`
- `public.profiles.profiles_user_id_auth_fkey`
- Supabase-managed `realtime.messages.messages_payload_exclusive`

This is not evidence of corruption, but the three public `NOT VALID` ownership foreign keys should be checked before layering Goals/Journey ownership relationships on top of them.

Additional current advisor findings:

- three unindexed foreign keys and eight currently unused indexes (informational performance findings);
- leaked-password protection disabled;
- seven RLS-enabled tables with no policies (some may be deliberately service/private-only and require classification); and
- exposed `SECURITY DEFINER` referral functions callable by `anon` and/or `authenticated`, which require intent and input-boundary review.

These findings are not substitutes for backup readiness. They are migration risk inputs. Advisor remediation references: [database linter](https://supabase.com/docs/guides/database/database-linter) and [password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

## 9. Recovery limitations

### Critical

1. Free plan: no managed daily backups, no PITR and no user-restorable timestamp.
2. No verified off-site logical data backup was available or created during this read-only audit.
3. Storage object bytes are outside database backups; no independent Storage backup was verified.
4. No restore rehearsal has demonstrated that schema, roles, data, Auth state and Storage can be recovered together.

### High

1. Physical clone/restore is unavailable until the organization is paid and a physical backup exists.
2. External-capable extensions (`pg_net`, `pg_cron`) make an unquarantined binary restore unsafe for rehearsal.
3. The repository's original production migration provenance ends in September, while the upcoming November migration set is local and unapplied.
4. Three application ownership FKs remain unvalidated.

### Medium

1. The Supabase CLI is not installed in the audited workspace, so no dump dry-run or restore tooling validation was possible.
2. Edge Functions and several project/Auth settings require separate recovery documentation.
3. The connected inspection surface did not expose a backup-list endpoint; entitlement was established from verified plan metadata and current policy rather than a backup inventory response.

## 10. Safest recovery procedure before Goals/Journey migration

### Gate A — choose and establish a recovery mechanism

Choose one of these before scheduling migration work:

- **Managed option:** upgrade to Pro or higher, verify the plan change, wait for a completed daily backup, record its timestamp/identifier and retention, and restore it to a separate project for rehearsal; or
- **Operator-managed option:** create encrypted off-site role, schema and full-data dumps plus a synchronized Storage-object backup, with checksums and access controls.

For the lowest data-loss risk, use a paid plan with PITR, but enabling PITR is a separately priced decision and must be explicitly approved. A paid daily backup still has up to roughly one day of recovery-point exposure.

### Gate B — freeze and inventory

1. Define a maintenance window and prevent application writes during the final backup/migration cutoff.
2. Record production project ref, latest migration version, database size, installed extensions, cron/network jobs, Edge Function version, bucket/object counts and expected table counts.
3. Record the exact Git commit and checksums of each approved migration and rollback file.
4. Confirm personal-memory schema is excluded.

### Gate C — create and validate recovery artifacts

1. Create the selected database backup after the write freeze.
2. Create the Storage-object backup at the same cutoff.
3. Encrypt, checksum and store both away from the production project.
4. Record custom roles whose passwords will require reset after a managed daily-backup restore.
5. Verify backup completion; the existence of a command exit code alone is insufficient.

### Gate D — rehearse restoration

1. Use a new isolated disposable project, never production.
2. Block outbound notifications, webhooks, `pg_net` and cron behavior before user-facing verification.
3. Restore database and Storage artifacts.
4. Run catalog parity, role/grant, RLS, Auth, row-count, object-count, FK and application smoke checks without sending notifications or calling paid providers.
5. Measure restore time and document missing manual settings.
6. Destroy the disposable environment only under separate explicit authorization and approved data-handling procedures.

### Gate E — migrate with forward recovery

1. Reconfirm the final restore point immediately before migration.
2. Apply migrations one at a time in timestamp order under separate authorization.
3. Run post-migration catalog, ownership, RLS, RPC and application-contract checks after each stage.
4. Prefer a forward corrective migration if writes have resumed. Do not run destructive rollback SQL blindly against new production data.
5. Keep the application write pause until core integrity checks pass.

## 11. Exact evidence available

- Supabase organization metadata confirming Free plan/tier.
- Supabase project metadata confirming project identity, region, status and PostgreSQL version.
- Production migration history with five applied versions and exact latest version.
- Production table/schema inventory without application-row contents.
- Installed-extension inventory.
- Health, security and performance advisor results observed on 27 November 2026.
- Catalog-only health queries for database size, primary status, invalid indexes, constraints, conflicts and deadlocks.
- Edge Function and branch inventories.
- Current Supabase documentation for plan backup entitlement, PITR, physical clone contents, Storage exclusions and logical dump behavior.

No backup file, backup identifier, restore operation, user row, Storage object, credential or secret was accessed or created.

## 12. Approval gate and verdict

Production database migration work may begin only after all of the following are evidenced:

- [ ] a recoverable database backup exists with an exact cutoff and integrity evidence;
- [ ] Storage object bytes have a separate synchronized backup;
- [ ] roles/schema/data and required settings are covered by the chosen recovery method;
- [ ] a restore rehearsal succeeds in an isolated target;
- [ ] outbound jobs and notifications are proven disabled in the rehearsal target;
- [ ] the Goals/Journey migration sequence and checksums are approved;
- [ ] the three public unvalidated ownership foreign keys are understood;
- [ ] rollback/forward-fix ownership and maintenance-window steps are documented.

**Final verdict: NO-GO for beginning production database migration work.**

The blocker is recoverability, not current database availability. The database appears operational, but MARG has no operator-accessible managed restore point on its present Free plan and no verified equivalent logical-plus-Storage recovery set.
