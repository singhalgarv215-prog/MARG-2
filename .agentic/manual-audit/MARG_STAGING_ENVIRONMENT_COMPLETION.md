# MARG staging environment completion

**Date:** 23 November 2026  
**Workspace:** `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
**Branch / HEAD:** `marg-local-integration` / `e872e7296784b883a7608d388281c596d9e579ea`  
**Mode:** Read-only infrastructure verification. No deployment, account creation, notification delivery, provider call, schema change, migration, commit or push was performed.

## Executive decision

The staging Supabase project is healthy and its application tables are structurally compatible with the local integration, but **the complete staging application is not ready to run**.

The decisive blockers are:

1. There is no verified isolated staging Worker or verified Cloudflare deployment access.
2. `cloudflare-worker.js` currently validates bearer tokens against the production Supabase URL. Deploying it unchanged under a staging name would cross the environment boundary.
3. `marg-env.js` still supplies `https://staging-model-stub.invalid/` as the staging Worker URL, `index.html` does not inject a staging configuration, and the staging CSP allows only the staging Supabase origin.
4. No push-delivery schedule exists, and no enabled staging push subscription currently exists.
5. The staging database reports 27 applied migrations, while this checkout contains only the baseline reconstruction and five goal migrations. Security, privacy, age and push migration source provenance is incomplete.

The safe outcome of this milestone is therefore a staged execution plan, not a deployment.

## 1. Staging infrastructure architecture

```text
Isolated staging web host
  -> staging-config.local.js or deployment-injected equivalent
  -> marg-env.js validates project/key/Worker and blocks production hosts
  -> MARG frontend
       -> MARG Staging Supabase (Auth + REST + Edge Functions)
       -> isolated Cloudflare Worker (model gateway)
            -> MARG_USAGE_LEDGER Durable Object (SQLite-backed)
            -> approved model provider only after spend approval

Follow-through reminder path
  -> authenticated browser inserts owned pending queue row
  -> controlled scheduler invokes send-web-push
  -> service-only push_claim_jobs / push_release_jobs
  -> enabled subscription on an approved test device
  -> same-origin /?tab=chat&followup=<task>&thread=<thread>
```

The web host, Supabase project, Worker, Durable Object namespace, secrets, limits and notification scheduler must all be staging-specific. None may inherit production credentials or routes.

## 2. Readiness matrix

| Area | Status | Evidence / consequence |
|---|---|---|
| MARG Staging Supabase project | **Already configured** | Project is `ACTIVE_HEALTHY`, in `ap-south-1`, PostgreSQL 17.11. |
| Application tables and RLS ownership | **Already configured** | Previous catalog verification found compatible `mentor_tasks`, `mentor_task_attempts`, goals, composite ownership constraints and owner RLS. |
| `send-web-push` Edge Function | **Already configured** | Active, version 1, JWT verification enabled. POST additionally requires the cron secret digest. |
| Push claim/release privilege boundary | **Already configured** | `anon` and `authenticated` cannot execute either RPC; `service_role` can. |
| Push queue state | **Already configured, idle** | Zero pending jobs at inspection time. |
| Controlled push device | **Blocked** | Zero enabled staging push subscriptions at inspection time. |
| Push scheduler | **Blocked** | Two retention dry-run cron jobs exist; zero push-delivery cron jobs exist. |
| Staging Worker | **Blocked** | No deployed Worker identity/version could be verified; no Cloudflare CLI/account session is available in this workspace. |
| Durable Object namespace | **Ready to configure, unverified** | Local config declares `MARG_USAGE_LEDGER` and `marg-usage-ledger-v1`; account-side namespace/migration is unverified. |
| Worker emergency pause | **Ready to configure** | `MARG_GEMINI_PAUSED=1` fails model-bound requests before ledger/provider access. Must be set initially. |
| Worker staging auth | **Blocked** | Worker source contains the production Supabase URL and does not accept a staging auth URL from `env`. |
| Browser staging Supabase selection | **Partly configured** | `marg-env.js` validates the non-production project URL and publishable JWT and blocks production network hosts. |
| Browser staging Worker selection | **Blocked** | Staging Worker URL is an `.invalid` placeholder, not a deployment-provided setting. |
| Staging CSP | **Blocked** | Non-production CSP permits staging Supabase only; the future staging Worker origin is absent. |
| Staging publishable key | **Requires access/credentials** | Must be supplied only through the staging deployment/local ignored file. It was not written to this report or source. |
| Worker/provider secrets | **Requires access/credentials** | No Cloudflare account session or secret inventory was available. Values must never be placed in browser code or committed. |
| Two adult test identities | **Requires explicit approval** | Not created or inspected. |
| Paid model calls | **Requires explicit approval** | No provider request was made. Provider policy in staging still records unresolved eligibility/contractual decisions. |
| Migration provenance | **Blocked** | Applied catalog history and repository source are not fully reconciled. |

## 3. Cloudflare resources and configuration

### Current local contract

- Entry point: `cloudflare-worker.js`.
- Exported Durable Object class: `UsageLedger`.
- Binding: `MARG_USAGE_LEDGER`.
- Local lifecycle record: migration tag `marg-usage-ledger-v1` with `new_sqlite_classes: ["UsageLedger"]`.
- Current Worker name: `marg`. There is no `env.staging` block and therefore no safe staging deployment target in the local config.
- No `wrangler` CLI, Node runtime or authenticated Cloudflare session was available in the shell. The deployed Worker name, version, bindings, routes, secrets and permissions could not be verified.

Cloudflare's current environment rules matter here: variables, secrets and Durable Object bindings are non-inheritable and must be declared/configured for each named environment. A new Durable Object namespace should use SQLite storage. The existing imperative migration form is valid, although Cloudflare now recommends declarative class exports for new Workers. This milestone does not authorize changing lifecycle style.

### Required isolated staging Worker

Before any deployment, prepare and review a staging-only Wrangler environment with:

- a distinct Worker name, such as `marg-staging`;
- no production route or custom domain;
- its own `MARG_USAGE_LEDGER` binding and SQLite namespace;
- the same class name and a staging-specific first migration/version record;
- required secret declarations, with values set in Cloudflare rather than source;
- staging-only variables and limits;
- no cron trigger unless a `scheduled()` handler is deliberately added and reviewed (the current Worker has no notification scheduler role).

Do not run the current `wrangler.jsonc` directly against an authenticated account: its top-level name is `marg` and it does not prove environment isolation.

### Required secrets and non-secret settings

Secret values required or strongly recommended by the Worker:

- `GEMINI_API_KEY` — only after provider and paid-call approval.
- `MARG_GUEST_SIGNING_KEY` — stable guest budget identity.
- `MARG_LEDGER_HASH_SALT` — prevents practical reversal of hashed IPv4 ledger keys.

Required staging settings:

- a staging Supabase auth URL, after the Worker is changed to require it from `env`;
- `MARG_GEMINI_PAUSED=1` for initial infrastructure verification;
- `MARG_GUESTS_PAUSED=1` initially;
- `MARG_PRICING_ENABLED=on`;
- explicit, low staging request/token/spend ceilings;
- no grounding configuration until both provider price and a provider-enforced maximum query count are approved.

Candidate staging ceilings, pending approval: 10 requests/minute, 20 model calls/day, 100,000 tokens/day and $0.20/day per signed-in test user; 250,000 tokens/day and $0.50/day globally. Guests should remain paused. These are proposed guardrails, not deployed values.

### Provider routing and failure behavior

The Worker routes to Gemini 3.6 Flash with a controlled 3.5 Flash location fallback. It already fails closed for a missing Durable Object, missing API key, invalid pricing, missing grounding price/maximum, exhausted quotas and the emergency pause. No provider call was made here.

The staged Worker must not be unpaused until:

1. provider eligibility and data terms are approved for the intended test users;
2. the API key is confined to the staging Worker;
3. staging spend limits and provider-side alerts/caps are recorded;
4. `SERVICE_PAUSED` is verified with zero provider calls;
5. explicit approval is given for a bounded paid smoke test.

## 4. Frontend staging configuration

### What exists

`marg-env.js` provides useful fail-closed protections:

- only exact production page hosts may use built-in production endpoints;
- a non-production host must supply a staging Supabase URL and publishable key;
- the key's JWT `ref` must match the configured non-production project;
- production Supabase and Worker hosts are blocked across fetch/XHR/beacon/WebSocket/EventSource;
- staging is visibly labelled and production analytics is disabled.

### What prevents staging now

- `workerUrl` is hard-coded to an invalid placeholder.
- `index.html` does not load or receive a staging config before `marg-env.js`.
- the staging CSP permits only the staging Supabase HTTP/WebSocket origins.
- local hosts without a staging config intentionally retain legacy production behavior, so localhost is not a safe substitute for an isolated staging deployment.

### Safe final design

The deployment-injected, non-committed config should contain only:

- the verified staging Supabase URL;
- the staging **publishable** key;
- the verified isolated staging Worker endpoint.

`marg-env.js` should require and validate all three values on a staging host, reject the production Worker, reject unknown/non-HTTPS Worker URLs, and block startup if any value is absent. The real staging Worker origin must then be added only to the non-production CSP rule. Service-role keys, provider keys, cron secrets and VAPID private keys must never enter this configuration.

No fake Worker URL should be replaced until the actual isolated endpoint exists.

## 5. Test identity and isolation requirements

Two adult staging identities are required, but account creation needs explicit authorization.

Recommended setup:

1. Use two dedicated addresses controlled by the operator, not real-user accounts.
2. Confirm adult status through the staging age-gate flow; do not bypass it by editable `user_metadata`.
3. Use separate browser profiles/sessions and confirm that each sees only its own chats, goals, tasks, attempts, reminders and subscriptions.
4. Prefix deterministic test `client_ref`/dedupe values with a documented run ID.
5. Register push only on one explicitly approved test device after notification approval.

Reset must be a later, separately approved operation. It should use the exact two user UUIDs and the exact run prefix, show pre-delete counts, run in a transaction where possible, and avoid broad date- or pattern-based deletion. Account deletion should not be used as a casual reset until its cascade and audit-retention behavior are reviewed.

## 6. Notification scheduling design

### Verified behavior

The deployed staging function:

- exposes the VAPID public key only through authenticated function access;
- requires a separate cron secret for delivery;
- compares its digest with the service-only delivery configuration;
- claims up to 50 jobs through a service-only RPC using row locking;
- sends only to enabled subscriptions owned by each job's user;
- cancels jobs with no subscription;
- retries failed delivery after 15 minutes and stops after three attempts;
- disables gone subscriptions on 404/410;
- releases unstarted jobs when its execution budget is reached;
- sanitizes title/body and accepts only a same-origin relative target path.

Queue uniqueness on `(user_id, dedupe_key)` suppresses duplicate jobs. Follow-through reminder links include the task and originating thread so the application can restore chat/goal scope.

### Missing safety control

No scheduler exists, and the generic claim RPC would claim every due permitted staging job. Before enabling a recurring schedule, one of these must be true:

- staging is proven to contain only the two controlled test users and their subscriptions; or
- an additive staging-only allowlist/claim restriction is reviewed and implemented.

For the first verification, prefer a single manual invocation after a read-only preflight proves that the queue contains only one approved test job and the only enabled subscription belongs to the approved test identity/device. Do not add a recurring schedule yet.

For a later scheduler, Supabase documents `pg_cron` + `pg_net`, with authentication material stored in Vault. All three extensions are present in staging. Adding a cron job or Vault secret is a database/configuration mutation and requires explicit approval plus version-controlled provenance. The scheduler should invoke the existing function, while the function remains the sole claim/retry/delivery authority.

## 7. Migration provenance

Staging reports 27 applied migrations. The checkout contains the four baseline reconstruction files and five forward goal migrations (plus rollbacks). The following applied families are not represented by original migration source in this checkout:

- `b_*` security, sequence, upload and review hardening;
- `c_*` privacy, retention and service cleanup;
- `age_gate`;
- `push_delivery_hardening`;
- `all_age_eligibility`;
- `push_generic_default`;
- several intermediate goal-fix/adoption implementation migrations.

The catalog proves current structure, not the exact historical SQL. Recovery should therefore:

1. obtain the original reviewed SQL from the operator/change history or a trusted backup;
2. hash and review it;
3. map every catalog version/name to one source file;
4. compare a disposable reconstruction with the staging catalog;
5. record intentional drift;
6. only then establish a version-controlled staging baseline.

Do not invent historical migrations from the current catalog and present them as originals.

## 8. Security advisory classification

| Advisory | Classification | Assessment |
|---|---|---|
| 12 RLS-enabled tables without policies | **Mostly intentional service-only; document and verify** | The three `private` tables have no anon/auth/service table grants. The nine `public` tables have service-role grants but no anon/authenticated grants. This is fail-closed for browser users, not an exposed-user-data finding. Public service-only tables should still be documented and kept out of exposed schemas where practical. |
| Three anonymous `SECURITY DEFINER` referral RPCs | **Genuine review required** | They are intentionally anonymous referral entry points, have fixed search paths, and do not use `auth.uid()`. Their token/visitor validation, rate limits, write bounds and abuse controls must be independently reviewed before broader staging traffic. |
| 19 authenticated `SECURITY DEFINER` RPCs | **Mixed; mostly intentional, review required** | All have fixed search paths. The owner/privacy/age/account functions inspected contain `auth.uid()` checks; the three referral functions do not. Each privileged function still needs a provenance-backed purpose/grant register. |
| Leaked-password protection disabled | **Genuine security concern** | Enable through Auth settings before real-user staging. This is a configuration change requiring approval. [Supabase guidance](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). |
| `pg_net` installed in `public` | **Genuine hardening concern, not an immediate exploit by itself** | Review extension relocation against Supabase compatibility and migration provenance before changing it. [Advisor guidance](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public). |
| 16 unindexed foreign keys | **Performance concern** | Includes goal/chat and mentor execution tables. Measure staging query plans and add only reviewed covering indexes through a migration. It is not by itself an ownership failure. [Advisor guidance](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys). |
| `goal_events` RLS init-plan warning | **Performance concern** | Use `(select auth.uid())` in a reviewed future migration. [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security#call-functions-with-select). |
| Unused indexes | **No action from this snapshot** | Low/no staging traffic makes this signal inconclusive; do not remove indexes based on it. |
| Health advisors | **Clear** | No current health findings. |

## 9. Exact authorization required

No item below should be inferred from general permission to continue development.

1. **Cloudflare read access:** authorize an account-scoped read of Workers, versions, bindings, routes, Durable Objects, secrets *names only*, and permissions.
2. **Local staging configuration change:** authorize adding an isolated `env.staging`, making the Worker require a staging Supabase URL from `env`, and making the frontend require a real staging Worker URL. This is code/configuration work, not deployment.
3. **Cloudflare staging creation/deployment:** authorize creation/deployment of the separately named Worker and its new SQLite Durable Object namespace, initially paused and with no production route.
4. **Secret configuration:** authorize setting staging-only secrets in Cloudflare. Values must be supplied through an approved secret channel and never reported.
5. **Test identities:** authorize creation of exactly two controlled adult staging accounts.
6. **Notification test:** authorize one test-device subscription, one exact queue job and one manual delivery. This does not authorize a recurring scheduler.
7. **Paid provider smoke test:** separately approve a bounded provider call after pause/budget verification.
8. **Auth hardening:** authorize enabling leaked-password protection in staging.
9. **Migration provenance recovery:** identify the trusted source/owner for the missing migration SQL. Catalog-derived reconstruction must be labelled as reconstruction.
10. **Future scheduler:** separately authorize a version-controlled scheduler/Vault change after the one-shot notification test passes.

## 10. Safe next staging verification milestone

Proceed in gates:

1. Obtain Cloudflare read access and inventory the actual account without changing it.
2. Review the minimal local staging config patch: separate Worker name, required per-environment binding/secrets, `env`-provided staging Supabase URL, frontend `workerUrl`, and staging-only CSP.
3. Create/deploy the isolated Worker with `MARG_GEMINI_PAUSED=1`, guests paused, low budgets, no route to production and no provider call.
4. Verify Worker identity, version, DO binding/migration and pause behavior from logs.
5. Deploy the frontend only to an isolated staging hostname and verify that production endpoints are blocked.
6. Create the two approved adult test users and run ownership/isolation checks.
7. Run normal application paths with model calls still paused; verify explicit failure states.
8. If separately approved, unpause for one bounded signed-in model call and reconcile ledger reservation/settlement.
9. If separately approved, register one test push device, enqueue one job, preflight the queue and invoke delivery manually once.
10. Only after those checks pass should a controlled recurring scheduler be proposed.

## Final readiness statement

**Staging verification is not yet safe to continue as an end-to-end execution.** Database-side structure is ready for controlled use, but the Worker and browser configuration cannot currently guarantee staging isolation, and notification/provider execution lacks the required approved infrastructure. The next safe action is Cloudflare read-only inventory followed by review of a minimal staging-only configuration patch.

