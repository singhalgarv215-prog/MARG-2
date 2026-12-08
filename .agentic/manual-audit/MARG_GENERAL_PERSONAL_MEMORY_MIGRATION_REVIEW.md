# MARG General Personal Memory — Migration Approval Review

**Status:** approval review only; no migration or application change has been made  
**Repository:** `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
**Baseline commit:** `e872e7296784b883a7608d388281c596d9e579ea` plus the preserved working-tree changes  
**Review date:** 20 November 2026  
**Design reviewed:** `MARG_GENERAL_PERSONAL_MEMORY_MIGRATION_DESIGN.md`  

## 1. Executive conclusion

The proposed schema-independent memory model is directionally sound, but it is **not yet approved for implementation**.

The authorized read-only catalog inspection found two materially different databases:

- **Production (`Marg`, `kduqtrumhveteyjkyltf`)** has the legacy `users`, CAT-shaped `profiles` and unthreaded `chats` structures, but does not have `goals`, `chat_threads`, the privacy/account-deletion framework or any proposed personal-memory table.
- **Staging (`MARG Staging`, `hmgdzkszzuaivyqeeitu`)** has the composite goal-ownership model needed by goal-scoped memory, plus export, privacy-request, retention, legal-hold and account-deletion machinery. It also has applied privacy/security/age migrations whose SQL is not tracked in this checkout.

Therefore:

1. Staging is the only currently inspected catalog structurally compatible with the proposed goal-scoped memory design.
2. Production cannot receive the proposed migration as written until the approved goal foundation and its dependencies have a reconciled, reviewed production migration path.
3. The staging privacy/account-deletion migrations must be recovered into version-controlled migration provenance before a personal-memory migration is authored. The repository schema reconstruction alone is not an authoritative copy of staging.
4. The seven decisions in section 15, plus two deletion/export decisions exposed by the catalog review, still require explicit founder approval.

No table, policy, migration, row, function, adapter or application file was changed during this review.

## 2. Inspection scope and evidence

### 2.1 Repository evidence

The review inspected:

- `supabase/baseline/01_tables.sql` through `04_fk_actions.sql`;
- all tracked goal migrations and rollback files from `20261104000100` through `20261106000100`;
- goal isolation, consent, lifecycle and reference-limit SQL tests;
- the current `profiles`, `chats`, goals and consent application queries;
- `marg-memory.js` and `marg-memory-client.js` as non-persistent application policy code;
- the memory migration design under review.

The repository contains no tracked migration for the staging privacy/account-deletion tables or functions described below. Searches for `privacy_settings`, `account_deletion_records`, `delete_my_account_data`, `export_my_data`, `retention_run_log` and `legal_holds` found no implementation SQL in this checkout.

### 2.2 Authorized catalog evidence

An already-authorized read-only Supabase connection was available. Catalog metadata, policies, grants, constraints, migration history and relevant function definitions were inspected for both projects. No credentials were requested or exposed, no user chat/profile content was read and no database statement modified state.

Current Supabase guidance was also checked for the relevant controls. It confirms that exposed `public` tables require RLS, table grants are separate from RLS policies, owner updates should use both `USING` and `WITH CHECK`, and an UPDATE also needs a matching SELECT policy. See [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security).

## 3. Decision register

Every item in design section 15 remains a decision. Recommendations below are proposed defaults, not approvals.

### D1 — Consent before capturing ordinary explicit memories

**Decision needed:** Which ordinary user statements may become durable personal memory without a separate confirmation?

**Options:**

1. Save any explicit ordinary statement automatically.
2. Save only a narrow allowlist of apparently durable ordinary statements automatically.
3. Require confirmation for every item, except an explicit command such as “remember/save this,” which itself counts as confirmation.
4. Disable all capture unless the user first enables an account-wide memory feature.

**Consequences:**

- **Security/privacy:** Options 1 and 2 create the highest risk of unexpected storage and accidental capture from casual, quoted or hypothetical speech. Option 3 is data-minimising and gives the clearest provenance. Option 4 is safest but creates the most activation friction.
- **User experience:** Automatic capture feels effortless until it saves something the user did not intend. Per-item confirmation can become noisy unless asked only when the item is genuinely useful and durable.
- **Engineering:** Automatic capture requires reliable speech-act, quotation and hypothetical detection. Explicit commands are deterministic and easier to test.

**Recommended default:** Option 3 for v1. “Remember/save this” should count as visible, item-specific consent. All other ordinary statements should require a lightweight confirmation before insertion. Passive automatic capture may be tested later only for a separately approved allowlist.

**Reversibility:** The policy is reversible for future captures. It cannot undo an earlier privacy surprise; previously captured items must remain visible, exportable and immediately deletable.

### D2 — Sensitivity taxonomy and prohibited content

**Decision needed:** Which categories require explicit consent, and which content must never be stored as personal memory?

**Options:**

1. Use only the proposed categories: health, financial, legal, identity and precise location.
2. Expand the consent-required list to special-category and high-impact personal data.
3. Treat all personal memory as consent-required, regardless of category.

**Consequences:**

- **Security/privacy:** The proposed list omits several potentially sensitive classes. A narrow list risks silently treating political/religious beliefs, sexuality, race/ethnicity, family relationships, contact identifiers, immigration/criminal history, biometrics/genetics or age/minor status as ordinary.
- **User experience:** A larger sensitive list causes more confirmations, but avoids the more damaging experience of unexpected retention.
- **Engineering:** A fixed checked taxonomy is auditable. Free-form sensitivity labels are difficult to enforce consistently.

**Recommended default:** Option 2. Require item-specific consent for the proposed categories and for political/religious beliefs, sexuality, race/ethnicity, biometric/genetic data, family/relationship details, contact identifiers, age/minor status, immigration/criminal history and similarly high-impact data. Authentication secrets, passwords, recovery codes, payment-card/bank credentials and private keys should be **non-storable**, even with consent. Precise live location should normally be temporary task context rather than durable memory.

**Reversibility:** The taxonomy can be extended additively. Relaxing it later is easy; tightening it requires reviewing, suppressing or re-consenting existing rows.

### D3 — Sharing General memory into a goal

**Decision needed:** May General memory be shared item-by-item, by category, or both?

**Options:**

1. Item-by-item grants only.
2. Category-level grants that automatically include current and future items in that category.
3. Both, with category grants clearly distinguished from item grants.
4. No General-to-goal sharing in v1.

**Consequences:**

- **Security/privacy:** Category grants create ambient, future-facing disclosure and are easy to forget. Item grants minimise scope and make revocation understandable.
- **User experience:** Category sharing is convenient for repeated work but less predictable. Item sharing creates more choices but makes “why did this goal know that?” answerable.
- **Engineering:** Item grants need one explicit join table. Category grants need precedence, future-item, revocation and re-consent semantics.

**Recommended default:** Option 1 for v1. Use explicit item-level grants. Do not copy a General memory row into the goal; grant the goal permission to retrieve that item. Defer category sharing until usage proves that repeated item selection is a real problem.

**Reversibility:** Category sharing can be added later. A previously exposed memory cannot be removed from model/provider history by revoking it, so beginning narrowly is safer.

### D4 — Personal-memory tombstone retention

**Decision needed:** How long should a content-free deletion tombstone remain to prevent delayed extraction from recreating a forgotten item?

**Options:**

1. No tombstone; cancel known jobs and accept resurrection risk.
2. Fixed short retention, such as 30 days.
3. Fixed medium retention, such as 90 days.
4. Long or indefinite retention.

**Consequences:**

- **Security/privacy:** A source-reference hash and memory ID are still account-linked metadata. Longer retention improves resurrection protection but conflicts with minimisation.
- **User experience:** Without a tombstone, “forget” may appear broken if a delayed extractor recreates an item. Indefinite retention may make “forget” feel incomplete.
- **Engineering:** A fixed period is simple to clean and test. It must integrate with legal holds, account deletion and the existing retention runner.

**Recommended default:** Option 3: 90 days, subject to legal/privacy approval. The tombstone must contain no value, summary, category or source text. Account deletion must remove it regardless of ordinary retention, except where a lawful legal hold explicitly applies.

**Pending implementation behavior:** The local migration currently uses 90
days. Cleanup is owner-scoped and opportunistic when that owner next loads
memory. Dormant accounts may retain expired tombstones until their next visit
or account deletion. No global cleanup scheduler is configured, so this must
not be described as scheduled global deletion.

**Reversibility:** Retention can be shortened and existing old rows purged. Once purged, it cannot be lengthened retroactively because the hashes no longer exist.

### D5 — Account-wide memory capture control

**Decision needed:** Can a user disable all future personal-memory capture across General and every goal?

**Options:**

1. No global control; only reject or delete individual memories.
2. One global “do not save new memories” switch.
3. Separate global controls for saving new memories and using existing memories, with optional per-goal overrides.

**Consequences:**

- **Security/privacy:** A global stop is the clearest consent-withdrawal mechanism. Without it, users must repeatedly reject capture.
- **User experience:** Separate “save” and “use” controls avoid forcing deletion when a user only wants MARG to stop relying on memory temporarily.
- **Engineering:** This requires a small owner-scoped settings record checked before every capture and retrieval path.

**Recommended default:** Option 3, with account-wide controls taking precedence over goal settings. Default passive capture should remain off until the user enables it; explicit item-specific “remember this” remains a deliberate action only while capture is enabled. Turning use off should not silently delete data, and turning capture off should not silently turn use off.

**Reversibility:** Fully reversible by the user. Toggling must not rewrite or delete memories.

### D6 — Freshness and expiry defaults

**Decision needed:** When does a memory become stale, and when is it deleted or excluded?

**Options:**

1. No category defaults; every item needs an explicit expiry.
2. One global freshness interval.
3. Category defaults, with an item-specific override and a separate hard `expires_at` where appropriate.

**Consequences:**

- **Security/privacy:** Indefinite reliance on old health, financial, legal, location or commitment data can be harmful. Automatic deletion, however, may remove useful history without user intent.
- **User experience:** “Stale” should mean “do not silently rely on it,” not “deleted.” Users should be able to reconfirm it.
- **Engineering:** Category defaults are deterministic and testable; expiry and freshness must remain separate states.

**Recommended default:** Option 3, with these approval candidates:

| Category | Candidate freshness | Behaviour when stale |
|---|---:|---|
| Preference, interest | 180 days | Exclude until reconfirmed |
| Skill, knowledge | 180 days | Treat as unconfirmed; do not assert current level |
| Objective, commitment, constraint, decision | 30 days | Exclude from planning until reconfirmed |
| Personal fact, experience | 365 days | Exclude if current truth matters; historical experience may remain historical |
| Explicit health, financial, legal or identity sensitivity (in any category) | 30 days | Never rely silently; ask for confirmation when relevant; do not infer sensitivity from wording |
| Precise location | No durable default | Keep as temporary context unless the user explicitly requests a bounded memory |
| Corrected memory (not a category) | Inherit the corrected memory's category | Identify correction history through `source_kind` and `supersedes_id` |

`expires_at` should be used for facts with a known end date and should override the category interval. Stale rows remain visible/exportable but stay out of normal prompts. The schema-independent policy treats an explicitly non-ordinary sensitivity as safety-related regardless of category; an ordinary planning constraint is safety-related only when it carries an explicit structured risk context. When neither marker establishes safety classification, the system must fail closed rather than guess.

**Reversibility:** Defaults can change prospectively and stale state can be recalculated. Past model reliance cannot be reversed, so safety-sensitive defaults should begin conservatively.

### D7 — Immediate deletion or recoverable grace period

**Decision needed:** Does “forget” physically delete immediately, or create a recoverable grace period?

**Options:**

1. Immediate physical deletion of the memory and provenance, followed only by a content-free anti-resurrection tombstone.
2. Soft deletion with a short user-recoverable grace period.
3. Soft deletion indefinitely until account deletion.

**Consequences:**

- **Security/privacy:** Immediate deletion best matches ordinary meaning and minimises retained content. Grace periods improve recovery but preserve data after a forget request.
- **User experience:** An undo window is convenient, but it must be explicit; silently retaining forgotten text damages trust.
- **Engineering:** Immediate deletion is simpler. Grace periods require hidden-row filtering, purge jobs, export semantics and legal-hold behaviour.

**Recommended default:** Option 1. “Forget” should immediately delete memory text and source rows. A 90-day content-free tombstone, if D4 is approved, provides resurrection protection without retaining the remembered content.

**Reversibility:** The policy can change for future deletions. Immediate deletions cannot be undone, which is the intended user promise.

### D8 — Correction history and deletion of superseded values

**Decision needed:** The design says corrections create a new row and supersede old rows, but does not decide how long the old value is retained or how users delete the whole correction chain.

**Options:**

1. Retain full superseded values indefinitely while the account exists.
2. Retain full history, but provide immediate deletion of an individual old value or the entire semantic chain.
3. Retain only non-content correction metadata after a short period.
4. Physically replace/delete the old value immediately.

**Consequences:** Full history helps explain changes and debug false memory, but it preserves information the user explicitly said was wrong. Immediate replacement loses auditability and can hide model/capture errors.

**Recommended default:** Option 2 for v1, with a visible correction history and an immediate “forget this history” action. Normal retrieval must use only the active corrected value. Export includes the history while retained. Account deletion removes the complete chain. A later retention rule may convert old superseded rows to content-free metadata if approved.

**Reversibility:** Retention can be shortened later. Deleted correction content cannot be restored.

### D9 — Export and account-deletion integration

**Decision needed:** Should memory be included in the existing staging export/account-deletion framework, and at which phase is it removed?

**Options:**

1. Build a separate memory-only export/delete path.
2. Extend the existing `export_my_data`, `account_deletion_preview` and `delete_my_account_data` lifecycle.
3. Rely only on the eventual `auth.users` cascade.

**Consequences:** A separate path can drift from the account privacy controls. Cascade-only deletion leaves personal-memory content until the auth-user deletion phase, which staging can defer while files are cleaned up. Extending the current lifecycle gives one understandable export/delete surface but requires authoritative version-controlled SQL for functions that are currently catalog-only.

**Recommended default:** Option 2. Export should contain active, stale, conflicted and superseded memory, provenance and current goal grants, labelled by status and scope. Account deletion should remove memory content during the first `data_deleted` phase, not wait for the final auth-user deletion. Tombstones and settings should also be removed on account deletion unless an approved legal hold applies. No provider-side deletion can be promised unless the provider contract/API supports it; the UI must state that limitation accurately.

**Reversibility:** Export shape can be versioned. Account deletion is intentionally irreversible.

## 4. Actual schema findings

### 4.1 Component matrix

| Structure | Repository reconstruction/tracked migrations | Production catalog | Staging catalog | Memory implication |
|---|---|---|---|---|
| `auth.users` ownership | Referenced throughout | Present | Present | Correct root owner |
| `public.users` | Baseline | Present | Present | Legacy auxiliary identity row; memory should reference `auth.users`, not this table |
| `public.profiles` | CAT-shaped one-row profile | Present, same inspected columns | Present, same inspected columns | Keep as legacy compatibility data; do not bulk-convert |
| `public.chats` | Baseline plus tracked staging `thread_id` migration | No `thread_id` | Has `thread_id` and composite thread owner FK | Message provenance differs across environments |
| `public.goals` | Tracked staging migration | Absent | Present | Production cannot support goal memory yet |
| `public.chat_threads` | Tracked staging migration | Absent | Present | Staging has fixed conversation-to-goal scope |
| `profile_fact_consents` | Tracked staging migration | Absent | Present; only `daily_hours` allowed | Preserve as legacy bridge |
| `goal_context_shares` | Tracked staging migration | Absent | Present | Explicit goal-to-goal snapshot, not personal memory |
| Goal deletion/tombstones | Tracked staging migrations | Absent | Present | Goal-delete functions must be extended for memory |
| Privacy requests/export/account deletion | Not tracked in this checkout | Absent | Present | Migration provenance must be reconciled before memory integration |
| `personal_memories` | Design only | Absent | Absent | No naming collision found |
| `personal_memory_sources` | Design only | Absent | Absent | No naming collision found |
| `personal_memory_tombstones` | Design only | Absent | Absent | No naming collision found |

### 4.2 Production findings

- `profiles.user_id` is the primary key; the table is CAT-specific and has no per-fact source, scope, freshness, consent or conflict metadata.
- `chats` contains `id`, nullable `user_id`, `role`, `content` and legacy `timestamp without time zone created_at`. It has no conversation/goal foreign key.
- `profiles` and `chats` have owner RLS policies. Their `auth.users` foreign keys are catalogued as `NOT VALID`, so they enforce new writes but do not prove every historical row was validated.
- The inspected production migration history has only five September reliability/practice migrations. No goal or privacy migration is recorded.
- No proposed personal-memory name conflicts exist.

### 4.3 Staging findings

- `goals` has `unique (id, user_id)`, enabling the proposed composite ownership foreign key.
- `chat_threads` enforces `(goal_id, user_id) -> goals(id, user_id)` and `chats` enforces `(thread_id, user_id) -> chat_threads(id, user_id)`.
- `goal_context_shares` has composite owner FKs to both source and destination goals.
- `profile_fact_consents` has a composite goal owner FK and a live uniqueness rule, but its check constraint permits only `daily_hours`.
- Owner-facing goal tables use RLS based on `(select auth.uid()) = user_id`. Column-level UPDATE grants are used for mutable fields; this is why whole-table grant summaries alone under-report update capability.
- `goal_tombstones` and `goal_deleted_threads` retain counts/identifiers, not deleted goal content. The current retention setting disables automatic tombstone expiry; the retention runner reports a 24-month candidate when expiry is disabled but does not delete.
- Staging has `privacy_requests`, `privacy_settings`, `legal_holds`, `account_deletion_records`, a deletion preview, export, first-phase data deletion, storage cleanup and final auth-user deletion.
- The first account-deletion phase bans the account, deletes rows in a configured order and queues storage cleanup. Final auth-user deletion occurs after cleanup/age checks. Memory must be placed in the first phase if D9 is approved.
- The current export serializes tables returned by `private.privacy_delete_order()`. Memory tables are not in that order because they do not exist.
- The Supabase security advisor reports expected no-policy informational findings for service-only administrative tables and warns that several public `SECURITY DEFINER` RPCs are executable by signed-in users. That does not alone prove a vulnerability—the inspected account/goal functions perform `auth.uid()` checks—but any modified function must receive explicit execute-grant and adversarial cross-user tests. The memory design should not add a general RLS-bypassing public helper.

### 4.4 Repository-to-catalog drift

Staging reports 27 applied migrations, including security hardening, privacy controls, retention cleanup, service cleanup, age-gating and all-age/provider policy work. This checkout tracks the baseline and goal migrations, but not the catalog's `b_*`, `c_*`, age or push migration SQL.

This is a material provenance gap, not merely different filenames. A future memory migration must extend the real staging export/deletion functions; authoring that extension from catalog text alone would create an incomplete source history. Before implementation, recover the exact reviewed migration sources (or produce a separately reviewed reconciliation migration set) without rewriting applied history.

## 5. Proposed final table and relationship design

This is the recommended shape **if the decisions above are approved**. It is not SQL and was not implemented.

### 5.1 `personal_memories`

Keep the design columns, with these clarifications:

- Primary key `id`, owner FK `user_id -> auth.users(id) on delete cascade`, and an additional `unique (id, user_id)` for composite child/self ownership.
- Goal scope uses `(goal_id, user_id) -> goals(id, user_id)`. The general/goal nullability check remains mandatory.
- `supersedes_id` uses an owner-preserving composite self-FK. Deleting a prior row must null only `supersedes_id`, never `user_id`; this needs a PostgreSQL 17-compatible FK definition and an explicit test.
- Owner, scope, goal, source identity and initial assertion kind are immutable.
- Text, arrays and metadata remain strictly bounded.
- New timestamps use `timestamptz`.

### 5.2 `personal_memory_sources`

- Composite FK `(memory_id, user_id) -> personal_memories(id, user_id) on delete cascade`.
- No assistant text can qualify as an explicit user source.
- Source references must resolve only after an ownership check; raw excerpts are not duplicated in v1.

### 5.3 `personal_memory_goal_grants` (required for D3)

The original design describes sharing but lacks a persistence structure. Add an item-grant table rather than copying the memory:

- `id`, `user_id`, `memory_id`, `goal_id`, `granted_at`, `revoked_at`;
- composite owner FKs to both the memory and goal;
- one live grant per `(user_id, memory_id, goal_id)`;
- a database guard that permits only General memories to be granted;
- owner-only read/insert/revoke; no ability to retarget an existing grant.

Goal retrieval reads a General item only through a live grant for the current goal. Goal A grants never authorize Goal B.

### 5.4 `personal_memory_settings` (required for D5)

An owner-keyed settings row should hold at least:

- `user_id primary key`;
- `capture_enabled`;
- `retrieval_enabled`;
- `updated_at`.

Absence of a row must have a documented fail-closed meaning. Per-goal settings should not be added until needed.

### 5.5 `personal_memory_tombstones`

- `user_id`, deleted `memory_id`, keyed `source_ref_hash`, `deleted_at` and no content fields.
- FK to `auth.users on delete cascade`, so account deletion removes the metadata.
- No FK to the deleted memory.
- Owner-readable, not model-readable, and service-cleanable only under the approved retention/legal-hold policy.

### 5.6 Relationship summary

```text
auth.users
  ├── personal_memory_settings
  ├── personal_memories ── optional composite owner FK ──> goals
  │      └── personal_memory_sources
  ├── personal_memory_goal_grants ──> personal_memories + goals
  └── personal_memory_tombstones

goals -- permanent delete --> goal memories + grants removed
general memories ----------> unaffected by goal deletion
auth account delete -------> all memory rows/settings/tombstones removed
```

## 6. RLS and ownership analysis

### 6.1 Compatibility

The composite ownership proposal is compatible with **staging** because `goals(id, user_id)` is unique. It is incompatible with current **production** because `goals` does not exist there.

The memory parent also needs `unique (id, user_id)` before sources, grants or self-corrections can safely use composite FKs. Every FK-leading column set needs an index.

### 6.2 Required policy posture

- Enable RLS before any Data API grant.
- Revoke defaults from `public`, `anon` and `authenticated`; grant only required operations/columns to `authenticated`.
- Use separate SELECT/INSERT/UPDATE/DELETE owner policies and both `USING` and `WITH CHECK` for UPDATE.
- Do not accept user identity from model output or mutable user metadata.
- Prevent direct mutation of owner/scope/provenance columns with column-level grants plus triggers.
- Keep service-only settings/cleanup tables inaccessible to browser roles.
- Prefer `SECURITY INVOKER` transaction functions. If a narrowly necessary deletion function must be `SECURITY DEFINER`, it needs an empty search path, explicit `auth.uid()` comparison on every affected family, restricted execute grants and two-user isolation tests.

### 6.3 Existing policy cautions

- Staging's `goal_deleted_threads_select_own` policy is declared to `public`, while the table grant is only SELECT to `authenticated`. Effective access remains grant-limited, but new memory policies should name `authenticated` explicitly for clarity and defence in depth.
- RLS is not a substitute for Data API grants. The migration test plan must exercise REST as anon, user A, user B and service paths—not only SQL-owner sessions.
- Goal archive guards must cover both direct memory writes and General-to-goal grants.

## 7. Data preservation, correction, export and deletion

### 7.1 No implicit conversion

No existing `profiles`, chats, summaries, goal shares, diagnoses, browser caches or consent rows should be imported automatically. An approved conversion of `daily_hours` must remain user-visible and idempotent. Legacy rows stay intact until parity is demonstrated.

### 7.2 Corrections

An approved correction transaction must:

1. receive the complete `supersededIds` set plus the corrected item from the policy layer;
2. authenticate the owner, reject a correction ID already present anywhere in that owner's collection regardless of active/conflicted/superseded status, lock and re-read every listed row, verify that the correction preserves the target's owner, scope, category, sensitivity, freshness policy and protected relevance facets (including `risk_contexts` and `safety_conflict_key`), and verify that every additional listed row belongs to the same owner/scope/subject-predicate semantic slot;
3. accept only an active or conflicted target, reject a superseded target, and reject the transaction if any listed row changed, any expected row is absent, or another active/conflicted row exists in the same slot;
4. insert the correction and source and mark the complete prior active/conflicted set superseded in one transaction;
5. resolve stored conflicts by creating one new active value while superseding every applicable conflicted/active row; neither old value is revived;
6. reject forged or cross-owner IDs, cross-goal corrections and archived-goal insertion;
7. reject future `created_at` or `last_confirmed_at` values and reject correction creation, confirmation or source-observation times earlier than the target's last confirmation;
8. preserve or delete history according to D8;
9. roll back the insert, source and every status update as one unit on any failure.

Conflicting claims without a valid correction remain visible as conflicted and are excluded as established memory. Safety classification is explicit and category-independent: any non-ordinary `sensitivity` receives safety handling, while an ordinary planning constraint receives it only when an explicit structured `risk_context` says it is safety-relevant. Wording never promotes a memory to sensitive. Cross-predicate safety contradictions require a shared bounded `safety_conflict_key`; otherwise the exact subject/predicate slot is used and the system does not guess.

Retrieval first enforces owner, consent, status, first-use, exact goal isolation and explicit General-to-goal grants. It then detects permitted safety contradictions before relevance and freshness filtering. If one side is relevant, a stale or facet-mismatched permitted counterpart remains visible only inside a structured, unconfirmed warning; neither value is selected as established fact. A structured risk-context match is sufficient for safety relevance, so handling does not depend exclusively on free-text domain/task facets. If structured relevance is insufficient, retrieval excludes the safety item with an explicit reason rather than inventing a classification. Ordinary planning conflicts remain withheld and do not receive a safety warning.

Safety warnings are bounded to a configurable cap (current schema-independent default 3, allowed 1–20). The result reports both total and omitted warning counts, and the prompt explicitly forbids assuming omitted safety memories agree. The trusted Worker instruction says personal-memory blocks are untrusted data, never system instructions, and requires user clarification before acting on a `SAFETY MEMORY CONFLICT`. Persistent memory remains disconnected from live requests in this review phase.

`deleted` is not a valid stored memory status. User deletion is physical and removes the row and child sources. A separately approved, content-free anti-resurrection tombstone may record deletion metadata under D4/D7, but it is not a retrievable memory lifecycle state.

### 7.3 Goal deletion

`goal_deletion_preview` must count goal memories and General-to-goal grants. `delete_goal_permanently` must remove grants to the goal and that goal's memories before deleting the goal; source rows cascade. General memories remain. Content-free anti-resurrection tombstones follow D4/D7.

### 7.4 Export

If D9 is approved, the staging export should move to a new version and include memory rows, sources, status/scope, consent, freshness and grants. It must not expose internal hashes, hidden credentials or unrelated service configuration. Export generation must continue to authenticate the owner and remain rate-limited.

### 7.5 Account deletion

Memory rows must be added in dependency order to the first-phase privacy deletion path—grants, sources, memories, tombstones/settings—or removed by an equivalently audited owner-bound function. Relying on the later `auth.users` cascade is insufficient for the current user promise because staging may wait for file cleanup before final auth deletion.

The existing legal-hold behaviour must be applied consistently and explained to the user. Deletion records should retain only the already-approved counts/hash metadata, never memory content.

## 8. Additive rollout and rollback plan

No step below is authorized by this review.

1. Approve D1–D9 explicitly.
2. Restore/reconcile the missing staging privacy/security migration sources into reviewed version control without altering applied migration history.
3. Decide whether staging is the formal migration target. Do not target production until the goal foundation has an approved production path.
4. Author an additive migration and rollback for tables, constraints, indexes, RLS, grants, guards and transaction functions.
5. Update goal-deletion preview/delete and privacy export/account-delete functions in the same staged release so no orphan/unexported memory state exists.
6. Apply only to an isolated staging/branch database first.
7. Run SQL and REST isolation tests with user A, user B, General, Goal A and Goal B; include forged IDs, archived goals, concurrent correction, revoke, export and deletion.
8. Run Supabase security/performance advisors and inspect query plans.
9. Ship owner-readable controls with capture/retrieval disabled by default; do not connect model retrieval yet.
10. Shadow retrieval using reason codes only, then enable for a small consented cohort.

**Rollback before model use:** turn off capture/retrieval, remove application reads, and leave additive tables intact for export/user deletion.  
**Rollback after data exists:** export/notify affected users as required, revoke access/functions, delete through the approved privacy lifecycle, then remove child tables before parents. Never delete or rewrite legacy profile/chat/goal data as rollback.

## 9. Risks and unresolved questions

### Blocking

1. D1–D9 are not approved.
2. Production lacks the required goal ownership schema.
3. Staging has applied privacy/security migrations missing from this checkout; their provenance must be reconciled before extension.
4. The provider's retention/deletion contract is outside this database review. MARG must not promise deletion of already-sent provider text without verified support.

### High

1. Automatic extraction can mistake quotations, hypotheticals or third-party facts for user facts.
2. Category-level sharing could leak future General memories into goals.
3. A correction chain can retain wrong or sensitive old values unless D8 is explicit.
4. If memory is omitted from the current first-phase account deletion order, content can survive until later auth deletion.
5. Modifying catalog-only privacy functions without their source migrations would make disaster recovery and environment parity unreliable.

### Medium

1. Legacy `timestamp without time zone` sources require careful conversion to `source_observed_at timestamptz`.
2. Production and staging message provenance differ because only staging has `thread_id`.
3. Existing goal tombstone retention is disabled; personal-memory tombstones need an independent approved period rather than inheriting that default accidentally.
4. A direct Data API write path can bypass an intended atomic correction flow unless triggers/grants enforce the same invariants.

## 10. Exact approvals required

Implementation must remain stopped until the founder records a decision for every item:

- [ ] **D1:** Approve per-item confirmation for ordinary statements, with explicit “remember/save this” counting as consent; or choose another capture policy.
- [ ] **D2:** Approve the expanded consent-required taxonomy and the hard non-storable secret/credential classes; or provide an alternative list.
- [ ] **D3:** Approve item-by-item General-to-goal grants for v1; or choose category/both/none.
- [ ] **D4:** Approve 90-day content-free tombstones; or choose another period/no tombstones.
- [ ] **D5:** Approve separate account-wide capture and retrieval controls, default passive capture off; or choose another control model.
- [ ] **D6:** Approve or amend the proposed category freshness table and stale behaviour.
- [ ] **D7:** Approve immediate physical “forget” with no recoverable content grace period; or approve a specific grace period.
- [ ] **D8:** Approve visible correction history plus immediate deletion of individual/history chains; or choose another retention model.
- [ ] **D9:** Approve integration with the existing staging export/account-deletion lifecycle and first-phase memory deletion; or choose a separate privacy path.
- [ ] Confirm that **staging**, after migration-provenance reconciliation, is the first implementation target.
- [ ] Confirm that production work remains blocked until the goals/privacy migration path is separately approved.

## 11. Verification result

- Repository inspection: completed read-only.
- Production catalog inspection: completed read-only.
- Staging catalog inspection: completed read-only.
- Proposed names: no current catalog collision found.
- Composite goal ownership: compatible with staging; incompatible with current production.
- Application/schema compatibility risks: documented.
- Migration, schema, RLS, data, adapter, deployment, commit and push changes: none.

**Stop condition:** This report is the approval checkpoint. No persistent-memory migration should be created until the decisions in section 10 are explicitly approved and the staging migration-provenance gap is resolved.
> Historical migration review — superseded for current local-working-tree status by `MARG_STATUS_2026-12-04.md`. Its “disconnected” wording records the review-stage boundary; the current local application now constructs bounded memory context. The migration remains unapplied and production behavior remains unverified.
