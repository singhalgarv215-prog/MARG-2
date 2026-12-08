# MARG Production Readiness Audit

**Audit date:** 27 November 2026 (Asia/Kolkata)  
**Workspace inspected:** `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
**Branch / HEAD:** `marg-local-integration` / `e872e7296784b883a7608d388281c596d9e579ea`  
**Audit type:** Read-only production comparison. The only file created by this audit is this report.  
**Production systems inspected:** Cloudflare Workers, Supabase and Vercel, using account-side read access where available, public production responses, repository configuration and local mock-based regression tests. No deployment, provider request, database write, migration, setting change, commit or push was performed.

## 1. Executive verdict

### **NO-GO — do not deploy the current local working tree to production yet.**

The current production application can remain online in its existing form, but the local integrated release is not production-compatible as a unit.

The decisive blockers are:

1. **Production Supabase does not contain the Goals/Journey schema and RPC contract that the current local frontend loads and calls.** The local November goal migrations are absent from production, `goals` and `chat_threads` do not exist, `chats.thread_id` does not exist, and the mentor execution tables do not have `goal_id`.
2. **The deployed Cloudflare Worker is not the current local Worker.** Production has no `MARG_USAGE_LEDGER` binding and no environment-provided Supabase URL/key, while the local Worker requires both and fails closed without them. Deploying the local source without first fixing production configuration would turn model-bound traffic into HTTP 503 failures.
3. **The Vercel production deployment is older than the local integration.** It does not contain the follow-through asset and is tied to an older application bundle. A frontend-only deployment would create an incompatible split release.
4. **The statement that production has no users is not supported by production data.** Aggregate-only inspection found 269 Auth users, 335 profiles, two enabled push subscriptions, and historical push jobs. A five-minute delivery cron is active. Production must be treated as containing real user data and live notification endpoints.
5. **The current Vercel packaging exposes repository files.** `cloudflare-worker.js` is publicly retrievable from the production web domain. There is no explicit build output/allowlist or `.vercelignore`. Deploying the larger dirty working tree in this form risks publishing additional implementation, test or audit files.

Local tests are healthy, but they prove local code behavior with mocks—not compatibility with the deployed infrastructure.

## 2. Evidence classes and limitations

| Label | Meaning |
|---|---|
| **Verified production** | Observed in the actual account dashboard/catalog, an aggregate production query, or a public production response. |
| **Verified local** | Read directly from the current working tree or demonstrated by local tests. |
| **Inferred** | Strongly supported by two or more verified facts, but the exact deployed source was not exported for byte comparison. |
| **Unknown** | Account-side setting or behavior was not available through the authorized read-only surfaces used in this audit. |

Important limitations:

- No live model-provider request was made.
- No test account action, notification, database write or production mutation was performed.
- Production catalog queries were restricted to schema metadata and aggregates; no unrelated user records were read.
- The exact bundled source of Cloudflare version `2d3eac16` was not exported. Source equality is nevertheless disproved by its verified bindings, variables and observable CORS behavior.
- The Vercel project was verified through the project dashboard already available to this task and public deployment content. The exact Vercel deployment ID and dashboard environment-variable inventory remain unverified.
- Supabase backup/PITR entitlement and the latest restorable timestamp were not verified. A migration must not begin until they are.

## 3. Repository state preserved

The original checkout `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2` was not accessed or modified.

The clean-development worktree was already intentionally dirty before this audit. The audit preserved the following state:

```text
 M cloudflare-worker.js
 M index.html
 M landing-bootstrap.js
 M marg-app.js
 M privacy.html
 M scripts/run-marg-tests.cjs
 M worker-cost-protection.md
 M worker-ledger.test.mjs
 M worker-security.test.mjs
?? .agentic/
?? follow-through.test.mjs
?? general-intelligence.test.mjs
?? local-application-integration.test.mjs
?? marg-follow-through.js
?? marg-intelligence.js
?? marg-memory-client.js
?? marg-memory-client.test.mjs
?? marg-memory.js
?? marg-memory.test.mjs
?? worker-environment.test.mjs
?? wrangler.jsonc
```

Tests did not change that list. This report adds one untracked file under `.agentic/manual-audit/`.

## 4. Verified production configuration

### 4.1 Cloudflare Worker

| Area | Verified production fact | Local expectation | Result |
|---|---|---|---|
| Worker identity | Worker `marg`; public endpoint `https://marg.singhalgarv215.workers.dev/`; active version `2d3eac16`. | `wrangler.jsonc` also names Worker `marg` and entry point `cloudflare-worker.js`. | Identity matches; implementation does not. |
| Runtime | Compatibility date `2026-05-15`; placement pinned to GCP `asia-south1`; cache disabled. | Compatibility date `2026-09-22`; smart placement. | Different runtime configuration. |
| Provider secrets | Secret names present: `ANTHROPIC_API_KEY`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `BEDROCK_API_KEY`, `GEMINI_API_KEY`. Values were not read. | Local Worker uses Gemini and requires additional non-provider configuration. | Provider key exists; provider/model behavior was not called. |
| Supabase auth config | No `MARG_SUPABASE_URL` or `MARG_SUPABASE_PUBLISHABLE_KEY` variable/secret is configured. | Both are mandatory and must be supplied together; missing/invalid config fails closed. | **Critical mismatch.** |
| Spend ledger | No `MARG_USAGE_LEDGER` binding exists. | Mandatory Durable Object binding to exported class `UsageLedger`; local migration tag `marg-usage-ledger-v1` with `new_sqlite_classes`. | **Critical mismatch.** |
| Distributed limits | `MARG_RATE_LIMITER` namespace `1001`; `MARG_IP_LIMITER` namespace `1002`. | Both bindings mandatory outside explicit development. Repository intentionally omits account IDs. | IDs are now known from production, but are not represented in tracked deployment configuration. |
| Emergency pause | No verified `MARG_GEMINI_PAUSED` or `MARG_GUESTS_PAUSED` variable. | `=1` causes fail-closed `SERVICE_PAUSED` before ledger/provider; guests can be paused separately. | Code path exists locally; operational switch is not configured or rehearsed in production. |
| Cost settings | No verified spend/pricing overrides or `MARG_LEDGER_HASH_SALT`. | Local defaults plus optional environment overrides; salt is strongly recommended. Grounded requests require explicit grounding price and maximum. | Production authoritative spend control is absent; grounding readiness is unknown. |
| CORS | Public preflight allowed `trymarg.com`, `www.trymarg.com` and `localhost:3000`; rejected `marg-five.vercel.app` and an unrelated origin. Allowed headers omit `X-Marg-Idempotency-Key` and `X-Marg-Guest-Token`. | Production permits only `trymarg.com` and `www.trymarg.com`, rejects localhost, and permits the two newer headers. | Deployed behavior is older and incompatible with local clients. |
| Observability | Worker logs and invocation logs enabled at 100%; traces/issues disabled. | Structured local request events exist. | Useful logging exists; no distributed trace coverage. |
| Triggers | No Worker cron or queue consumer configured. | None required for the model gateway. | Compatible. |

**Source conclusion:** The supplied/deployed Worker is not the current local implementation. The deployed Worker can operate without the two required Supabase environment values and without the Durable Object, allows localhost and exposes an older header contract. Those behaviors are impossible under the current local fail-closed implementation.

**Durable Object compatibility:** Local configuration introduces a SQLite-backed `UsageLedger` class. Production has no binding for it. This is not a simple code-only update: the binding, class migration and secret/config set must be established together. Cloudflare notes that rollbacks can be blocked across Durable Object class lifecycle changes and that storage resources are not rolled back with Worker code. The current version must therefore not be treated as a guaranteed one-click rollback after the new class is introduced. See [Cloudflare Worker rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).

### 4.2 Supabase production

**Verified project:** `kduqtrumhveteyjkyltf` (`Marg`), `ap-south-1`, `ACTIVE_HEALTHY`, PostgreSQL `17.6.1.121`.

This is the production project used by `marg-env.js`, `marg-app.js` and `landing-bootstrap.js`.

#### Present application structures

Production has 25 public tables, including the currently used core tables:

- `chats`, `profiles`, `checkins`, `feedback`
- `acquisition_funnel_events`, `engagement_events`, `community_interest`
- `referral_challenges`, `referral_challenge_events`
- `mentor_diagnoses`, `mentor_diagnosis_evidence`, `mentor_tasks`, `mentor_task_attempts`
- `web_push_subscriptions`, `push_notification_queue`, `push_delivery_config`
- `product_incidents`
- question/image and evaluation tables

RLS is enabled on the user-owned chat, profile, mentor, subscription and queue paths. The inspected policies restrict normal user access by authenticated ownership. The reminder queue permits a user to insert only their own pending, zero-attempt job, and has a unique `(user_id, dedupe_key)` constraint.

The existing general follow-through payload is compatible with the old mentor-task enums: `section='general'`, `task_type='reflection'`, `destination='chat'`, and `status='in_progress'` are accepted.

#### Missing structures required by the current local integration

Production does **not** have:

- `goals`
- `chat_threads`
- `goal_tombstones`
- `daily_loop_focus`
- `profile_fact_consents`
- `chats.thread_id`
- `goal_id` on the mentor diagnosis/task/evidence/attempt tables
- the goal adoption, archive, unarchive, permanent deletion, sharing and thread-linking RPC set used by the local goal modules

Only the older application RPCs such as `append_my_mock_history_v2`, `claim_referral_signup`, `get_my_referral_stats` and `record_referral_share` were found. The goal RPCs are absent.

Production migration history contains only the September 2026 reliability/mock/referral migrations. It does not contain any of the local November goal migrations.

#### Notification infrastructure

- Edge Function `send-web-push` is active at version 3 with JWT verification enabled.
- It claims due jobs, recovers jobs stuck in `sending`, retries up to three times, records failures and disables dead 404/410 subscriptions.
- Its HTTP response uses `Access-Control-Allow-Origin: *`; invocation authorization still depends on JWT or the delivery secret. The broad CORS header should be narrowed during hardening.
- Active cron jobs include morning and evening daily CAT jobs and `marg-send-web-push` every five minutes.
- Aggregate state at audit time: 269 Auth users, 335 profiles, two enabled push subscriptions, two daily-reminder-enabled subscriptions, 260 sent queue rows, 122 cancelled queue rows and zero due pending rows.

These aggregates do not prove recent human engagement, but they disprove the assumption that production is an empty disposable environment. A scheduler can still reach enabled real subscriptions.

#### Security and performance findings

- Supabase advisor reports leaked-password protection disabled. Enablement is a separate approved Auth setting change; [Supabase password guidance](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
- Seven RLS-enabled tables have no user policies. Three are in `private` and appear intentionally service-only; public evaluation/config/referral-event tables require an explicit service-only-versus-user-access review. RLS with no policy blocks Data API users rather than exposing rows, but it may also break expected application access.
- Several referral functions are `SECURITY DEFINER` and executable by `anon` or `authenticated`. Their bounded public-referral purpose must be verified function-by-function; the attribute alone is not evidence of a vulnerability.
- Three foreign keys are unindexed and several indexes are currently unused. These are performance/hardening items, not immediate launch blockers.
- No critical database-health advisor finding was returned.

#### Backups

Actual production backup/PITR status was not verified. Supabase documents plan-dependent daily backups and optional PITR; database restore does not restore deleted Storage objects. Before any production migration, record the latest restorable point and make a reviewed logical schema/data backup as appropriate. See [Supabase database backups](https://supabase.com/docs/guides/platform/backups).

### 4.3 Vercel production

| Area | Verified production fact | Local expectation | Result |
|---|---|---|---|
| Project | Team `marg1`, project `marg`, Hobby plan. | Same static web application. | Verified. |
| Domains | `www.trymarg.com` and `marg-five.vercel.app` serve production; `trymarg.com` redirects to `www`. | All three are classified as production page hosts by `marg-env.js`. | Host classification matches, but Worker CORS rejects the Vercel alias. |
| Deployed source | Public `index.html` and `marg-app.js` match Git commit `32be827151e90246789aec97450a03b78527680d` (5 Nov 2026), not the local working tree. Last-modified header observed 23 Nov 2026. | Dirty integration based on `e872e729...` plus substantial uncommitted work. | **Production is older.** |
| Environment selector | Public `marg-env.js` matches the local file. | Production endpoints remain built into browser source. | Verified. |
| Follow-through asset | `/marg-follow-through.js` is absent; the catch-all rewrite returns `index.html`. | Local `index.html` loads this file before the app bootstrap. | Not deployed. |
| Worker endpoint | Browser code uses `https://marg.singhalgarv215.workers.dev/`. | Same endpoint. | URL matches; protocol contract does not. |
| CSP | No production `Content-Security-Policy` response header was observed. `vercel.json` applies its CSP only when the Host is missing from the production-host regex. | Production needs a deliberate CSP covering Supabase and Worker. | **High hardening gap.** |
| Build | Static repository deployment; no build command, framework or output directory in `vercel.json`. | Current repo contains server, tests, migrations and audit artifacts alongside web assets. | Packaging boundary is unsafe. |
| Public files | `/cloudflare-worker.js` is publicly served and matches an older repository Worker (`260d8add...`). | Worker source should be deployed to Cloudflare, not published as a frontend asset. | **High source/package disclosure.** |
| Vercel env vars | Current static runtime does not require Vercel secrets; endpoints and the Supabase publishable key are in browser source. Dashboard variable inventory was not verified. | No server secret may enter browser output. | No required browser secret; inventory remains unknown. |

Vercel Hobby supports rollback only to the immediately previous production deployment. The previous known-good deployment must therefore be confirmed before release. A rollback changes routing to the prior immutable build; it does not rebuild changed environment variables. See [Vercel production rollback](https://vercel.com/docs/deployments/rollback-production-deployment).

## 5. Local-versus-production difference matrix

| Component | Current local implementation | Actual production | Consequence |
|---|---|---|---|
| General intelligence | `marg-intelligence.js` plus updated application orchestration; local tests pass. | Older app bundle. | Local behavior is unverified live. |
| Follow-through | Local module and app wiring present; explicit approval, due selection, evidence/adaptation and reminder queue integration. | Module absent from Vercel deployment. Existing tables can hold General tasks. | Feature is not live. |
| Goals/Journey | Goal modules are loaded by local `index.html`; app queries goal-scoped columns/RPCs. | Production schema/RPCs absent. | Core flows will error or degrade. |
| Worker auth | Mandatory environment Supabase URL + publishable key; fails closed. | Those variables are absent; deployed Worker is older. | Local Worker would return 503 until configured. |
| Worker cost protection | Mandatory atomic `MARG_USAGE_LEDGER`; distributed limiters; reservation/settlement, pause and recovery. | Rate limiters exist, ledger does not. | Production lacks the local authoritative spending boundary. |
| Worker CORS/protocol | Exact production origins; no localhost; newer guest/idempotency headers. | Localhost allowed; Vercel alias rejected; newer headers omitted. | Browser/Worker incompatibility after partial deployment. |
| Reminder delivery | Local follow-through enqueues owned, deduplicated jobs. | Edge Function and cron are active and have enabled subscriptions. | Can work, but controlled launch can reach existing devices. |
| Personal memory | Implemented/tested as schema-independent local modules but deliberately not loaded into `index.html` or live model requests. | No approved persistent-memory database foundation. | Correctly disconnected; must remain so. |
| Frontend security | Local environment guard; production CSP rule is ineffective; no artifact allowlist. | Older app and public Worker source. | Packaging/CSP changes required before release. |

## 6. Feature readiness

| Feature | Local evidence | Production evidence | Readiness |
|---|---|---|---|
| General intelligence | 40/40 focused tests; included in the full harness. | Not deployed; no live provider call performed. | **Locally ready; production unverified.** |
| Follow-through | 23/23 lifecycle tests and 11/11 app integration checks in the full harness. | Storage enums/queue compatible in General mode; JS asset absent. | **Locally ready; blocked by coordinated deployment.** |
| Goals and Journey | Contract, navigation, lifecycle, sharing and Journey suites pass locally. | Required schema, columns and RPCs absent. | **Not production-ready.** |
| Reminder delivery | Ownership, consent, dedupe and retry behavior covered locally. | Function/cron live; enabled subscriptions exist. | **Operational but unsafe to treat as an empty test channel.** |
| Personal memory | 44/44 core and 17/17 client tests pass. | Not wired; no approved persistent schema. | **Must remain disconnected.** |
| Error handling | Local Worker fails closed for missing auth config, limiter and ledger. Follow-through reports a partial outcome if evidence saves but task update fails. | Deployed Worker has older fallbacks. | **Local design improved; production differs.** |
| Partial persistence | UI does not falsely report a fully failed save after task persistence. | Task, reminder, attempt and task-review writes are separate operations. | **High reliability limitation.** |
| Usage/cost protection | Environment 9/9; ledger 22/22; security suite passed. | No Durable Object ledger/config. | **Critical production blocker.** |

## 7. Persistence and transactional risk

### Local reminder-claim contract added after this audit

The unexecuted local atomic follow-through migration now adds a database trigger on `push_notification_queue`: whenever `status` changes, the database updates `updated_at`, and a transition to `sending` also sets `claimed_at`. Rescheduling locks relevant queue rows and treats `coalesce(claimed_at, updated_at)` older than 15 minutes as an expired delivery lease. The delivery worker's minimum contract is therefore to change the owned queue row to `sending` in the same claim transaction; it does not need to manage the lease timestamp itself. This remains **static and unverified** until the migration/rollback/trigger cases run on an authorized disposable PostgreSQL database and the real delivery worker is rehearsed against the contract. It must not be inferred to be deployed from this local document.

The follow-through lifecycle currently performs separate operations:

1. Insert `mentor_tasks`.
2. Insert or cancel `push_notification_queue` jobs.
3. Insert `mentor_task_attempts` for an outcome.
4. Patch the task to `reviewed`.

Current code handles these failures honestly—for example, a reminder failure does not claim the task was unsaved, and an attempt/task mismatch is returned as `partial`. It cannot guarantee atomicity.

Before broader use, add a reviewed, additive database RPC/transaction for:

- task plus optional reminder outbox insertion;
- outcome attempt plus task state transition;
- idempotency keyed to `(user_id, client_ref)` / queue `dedupe_key`;
- retry-safe claim/delivery semantics.

This audit does not authorize or implement that schema change. For a very small controlled launch, the existing honest partial state can be monitored, but it remains a **High** risk and must not be described as transactionally complete.

## 8. Required migrations

### Required for the complete current local product

The production database needs a production-reviewed equivalent of the following local goal migration series, in order:

1. `20261104000100_goals_foundation.sql`
2. `20261105000100_goals_adoption_refs.sql`
3. `20261105000200_goal_ref_limits.sql`
4. `20261105000300_goal_lifecycle.sql`
5. `20261106000100_prerollout_hardening.sql`

These files explicitly state that they were applied to **staging only**. Their absence from production was verified. They must not be applied blindly. First:

- reconcile every statement against the production catalog and current data volume;
- verify migration provenance and checksum;
- validate RLS, grants, parent/owner constraints and existing enum/check constraints;
- run the forward and rollback logic against a production-shaped disposable database or restored copy;
- confirm a fresh production backup/restorable point;
- prepare post-migration catalog and ownership checks.

### Not required / prohibited in this release

- **Personal-memory migration:** not approved, not required and must not be applied. Memory remains disconnected.
- **Follow-through base tables:** already exist. General follow-through does not require a new table, but the transactional RPC/outbox improvement above is recommended before wider release.

## 9. Required production Worker configuration

No values are included here.

### Mandatory before deploying the local Worker

- `MARG_SUPABASE_URL` — production project URL.
- `MARG_SUPABASE_PUBLISHABLE_KEY` — production publishable/anon key paired to that URL.
- `MARG_USAGE_LEDGER` — Durable Object binding to `UsageLedger`.
- Durable Object migration tag/class compatible with the account's existing migration history; local proposal is `marg-usage-ledger-v1` / `new_sqlite_classes: ["UsageLedger"]`.
- `MARG_RATE_LIMITER` — verified production namespace ID `1001`.
- `MARG_IP_LIMITER` — verified production namespace ID `1002`.
- `MARG_ENVIRONMENT=production`.
- `MARG_LOCAL_DEVELOPMENT=off`.
- `MARG_ALLOWED_ORIGINS=https://trymarg.com,https://www.trymarg.com`.
- `GEMINI_API_KEY` — already present by name; value not inspected.

### Required operational hardening

- `MARG_LEDGER_HASH_SALT` — long random secret.
- Explicit, approved pricing and quota values after current provider-contract verification; do not copy unverified estimates into production.
- Grounding price and maximum only if grounded search is enabled.
- `MARG_GEMINI_PAUSED=1` for the first Worker deployment and smoke verification, then remove only after explicit launch approval.
- `MARG_GUESTS_PAUSED=1` initially unless guest launch and its spending pool are explicitly approved.

The production Cloudflare dashboard contains other provider secrets (Anthropic/AWS/Bedrock). They are not required by the current local Gemini Worker path and should not be copied, exposed or assumed to be fallback providers.

## 10. Risk register

### Critical

| ID | Risk | Evidence | Required resolution |
|---|---|---|---|
| C1 | Current local Goals/Journey contract is absent from production DB. | Verified production catalog/migrations versus local modules and SQL. | Review and approve a production-safe goal migration series; back up and verify it before frontend promotion. |
| C2 | Local Worker cannot run with current production bindings/config. | No Supabase env pair or `MARG_USAGE_LEDGER` in production. | Configure all required values/bindings and validate a paused version before traffic. |
| C3 | Local authoritative spending control is not deployed. | Production has rate limiters but no ledger Durable Object. | Create/migrate/bind ledger; verify reserve/settle/pause with controlled requests. |
| C4 | A partial frontend/Worker/database deployment will break the application. | Older Vercel app, older Worker protocol and older DB contract are mutually consistent only in their existing state. | Use the coordinated order in section 12; never deploy frontend first. |

### High

| ID | Risk | Evidence | Required resolution |
|---|---|---|---|
| H1 | Production is not empty and reminders can reach existing devices. | Aggregate user/subscription/queue counts and active cron. | Define controlled accounts/devices and notification exclusions; do not use existing subscribers as test targets. |
| H2 | Repository/server source is publicly packaged by Vercel. | `/cloudflare-worker.js` publicly retrievable; no output allowlist. | Introduce an explicit frontend artifact boundary before deployment. |
| H3 | Production lacks an effective CSP. | Public headers plus `vercel.json` host rule. | Add an explicit production CSP that permits only required Supabase/Worker/font/analytics endpoints. |
| H4 | Follow-through state and reminder/outcome writes are not atomic. | Local call sequence and partial-state tests. | Add reviewed transactional RPC/outbox or accept a documented, monitored limited-launch risk. |
| H5 | Emergency pause has not been configured/rehearsed in production. | Variable absent; local test only. | Deploy paused, validate zero provider calls, document operator procedure. |
| H6 | Backup and rollback viability for schema/DO lifecycle changes is unverified. | Backup dashboard not inspected; DO class is new. | Confirm restore point, migration rollback, Worker version eligibility and Hobby Vercel previous deployment. |

### Medium

- Production Worker accepts localhost and rejects the official Vercel alias.
- Production Worker omits newer guest/idempotency headers.
- `send-web-push` uses broad CORS even though invocation authorization remains protected.
- Supabase leaked-password protection is disabled.
- Service-only RLS/no-policy tables and referral `SECURITY DEFINER` grants need an explicit access-intent review.
- Worker traces are disabled.
- Supabase has several indexing advisor findings.

### Low

- Cache/placement/compatibility-date differences should be deliberately reconciled and documented.
- Historical unused indexes should be reviewed after real query telemetry, not removed during launch preparation.

## 11. Launch safety controls

### 11.1 Backup and rollback plan

Before any mutation:

1. Record production catalog, migration list, active cron jobs, Edge Function version/hash, RLS policies and aggregate queue state.
2. Verify the actual Supabase backup/PITR plan and latest restorable point. Take a reviewed logical backup if required by the plan and test restoring to a separate project where possible.
3. Record Cloudflare active version `2d3eac16`, bindings, variables and secret **names**. Confirm the prior version remains rollback-eligible.
4. Record the current Vercel production deployment and its immediately previous production deployment. On Hobby, only that immediately previous production deployment is available for instant rollback.
5. Save production smoke checks that do not call a provider: page/assets, auth configuration rejection, CORS preflight, pause response, Supabase schema/RLS probes and no due test notifications.

Rollback order after a failed release:

1. Set `MARG_GEMINI_PAUSED=1` to stop model-bound calls.
2. Route Vercel back to the immediately previous known-good deployment.
3. Roll Cloudflare back to version `2d3eac16` only if Cloudflare confirms the new Durable Object lifecycle/bindings do not block rollback. Otherwise deploy a prepared compatibility Worker that understands both contracts and remains paused.
4. Do **not** destructively roll back database schema while new writes may exist. Prefer forward-compatible remediation. Use SQL rollback only after row-impact review and backup verification.
5. Keep push delivery from sending newly created test reminders; cancel only identified test jobs through an approved operation.

### 11.2 Gemini pause procedure

The locally tested emergency path is:

1. Set Worker variable `MARG_GEMINI_PAUSED=1`.
2. Verify a model-bound request returns HTTP 503 `SERVICE_PAUSED` with zero upstream calls.
3. Confirm non-model health/static paths still behave as expected.
4. Inspect Worker invocation logs for unexpected provider attempts.
5. Remove the variable only after the incident or smoke-test condition is resolved and launch approval is explicit.

For a guest-only incident, `MARG_GUESTS_PAUSED=1` pauses guests while authenticated users continue. Neither control is a substitute for spending caps.

### 11.3 Authentication and ownership

- Local Worker authentication is safer than deployed behavior because it requires the environment's paired Supabase URL/key and never falls back to production.
- Production RLS for core user-owned paths is present and ownership-based.
- Goal composite ownership, goal-family parent consistency and lifecycle RPC permissions are not in production and remain a blocker.
- The controlled launch must use two explicitly authorized accounts to verify cross-owner denial without inspecting other user data.

## 12. Safest deployment order

This is a plan only; no step was executed.

1. **Freeze and inventory.** Capture the backups and rollback identifiers in section 11. Establish a maintenance window because production contains user and notification data.
2. **Create a release artifact boundary.** Build/allowlist only public frontend assets. Exclude Worker source, tests, migrations, audit reports and local configuration. Add and verify production CSP.
3. **Prepare database migration.** Convert the staging-labelled goal migration set into a reviewed production release, validate it against a production-shaped disposable database, verify backups, then apply only with separate explicit authorization. Run catalog/RLS/ownership post-checks.
4. **Prepare the Worker without provider traffic.** Add the production Supabase pair, both verified rate-limit bindings, the `MARG_USAGE_LEDGER` Durable Object and migration, salt, approved spend settings and both pause switches. Upload a version without routing traffic where supported and inspect its bindings.
5. **Deploy the Worker paused.** Route production to the new Worker with `MARG_GEMINI_PAUSED=1` and guests paused. Verify CORS, auth rejection/acceptance, ledger availability and no provider call.
6. **Deploy the coordinated frontend.** Promote a production build containing the same protocol version and all referenced assets. Verify that no server/test/audit files are public. Do not deploy only `index.html` or only `marg-app.js`.
7. **Controlled authenticated smoke test.** With explicit provider-call approval, unpause authenticated calls only, use one controlled adult account, make a minimal request and verify reservation/settlement and ownership. Re-pause immediately on any mismatch.
8. **Follow-through without push first.** Save/edit/cancel a no-check-in action, then record an outcome. Verify DB rows and Journey labels. Next test a check-in only with a controlled subscription/device and duplicate suppression.
9. **Observe and expand.** Monitor Worker spend/limit events, Supabase errors, partial follow-through states, notification claims and frontend errors before enabling guests or inviting users.

## 13. Test evidence

All tests used the bundled local Node.js runtime. They used mocks/fakes and local source; none called a real provider or mutated production.

| Suite | Result |
|---|---:|
| Worker environment isolation | 9 passed, 0 failed |
| Worker atomic ledger | 22 passed, 0 failed |
| Worker security | All checks passed (suite has no aggregate count) |
| Follow-through lifecycle | 23 passed, 0 failed |
| General intelligence | 40 passed, 0 failed |
| Local application integration | 8 passed, 0 failed |
| Personal-memory core | 44 passed, 0 failed |
| Personal-memory client | 17 passed, 0 failed |
| Full application harness | 62 suites; 1,455 assertions passed; 0 selected-suite failures |

Expected negative-path log lines appeared during the harness (rejected/empty generated content, simulated upstream errors and intentionally partial diagnosis fixtures). The harness still reported every selected suite passed. These logs must not be mistaken for live production evidence.

## 14. Exact blockers before deployment

A production deployment remains blocked until all of the following are true:

- [ ] Production-safe goal migrations are reviewed, backed up, approved and verified against the production catalog.
- [ ] The Worker Supabase environment pair is configured without embedding a service-role key.
- [ ] `MARG_USAGE_LEDGER` and its class migration are present and rollback implications are accepted.
- [ ] Rate limiter namespaces `1001` and `1002` are declared in the actual deployment configuration.
- [ ] Emergency pause and spending limits are configured and rehearsed while provider calls remain paused.
- [ ] Frontend/Worker CORS and header contracts agree; localhost is rejected in production.
- [ ] Vercel publishes an explicit frontend-only artifact and no longer serves Worker/server/test/audit files.
- [ ] Production CSP is defined and tested.
- [ ] Current and immediately previous Vercel deployments plus Cloudflare rollback eligibility are recorded.
- [ ] Supabase backup/PITR status and latest restore point are confirmed.
- [ ] Existing production users/subscriptions are accounted for; controlled test identities/devices are isolated.
- [ ] Notification testing cannot reach existing users.
- [ ] Personal memory remains disconnected.
- [ ] A coordinated, paused release passes no-provider smoke checks before any live model call.

## 15. Final recommendation

**NO-GO for deploying the current local working tree.**

The implementation is locally coherent and unusually well covered by regression tests. The blockers are primarily release-contract and infrastructure-provenance problems, not a need to redesign the product:

- bring production Supabase up to the reviewed Goals/Journey contract;
- deploy the fail-closed Worker with its real ledger, environment auth, limits and pause controls;
- create a safe frontend artifact boundary and CSP;
- coordinate the database, Worker and Vercel versions;
- treat existing users and push subscriptions as real.

Once the checklist in section 14 is complete, repeat this audit's production probes and conduct a separately approved, controlled smoke test. Until then, the safest action is to leave the existing production release unchanged.
> Historical production snapshot — do not use it as a statement of current local source. Local memory, follow-through and artifact wiring changed later. Its verified production observations remain historical evidence only; deployment and current production parity require a new read-only audit.
