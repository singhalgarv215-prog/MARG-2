# MARG General-Purpose Personal Memory — Migration Design for Review

**Status:** review required; no migration has been created or executed  
**Repository baseline:** `e872e7296784b883a7608d388281c596d9e579ea` plus the preserved Phase 1, Phase 1.1 and Phase 0 working-tree changes  
**Inspection date:** 20 November 2026  
**Environment evidence:** repository schema reconstruction and tracked staging migrations only; no database, provider or network call was made

## 1. Mandatory stop and decision requested

This document is the mandatory design checkpoint before any persistent schema change. It does **not** assert that the tracked staging migrations have been applied to production. Before approval, the schema must be compared with the target Supabase project's catalog and current Supabase RLS/Data API documentation.

Approval is requested for the model in sections 4–12. Until then:

- `marg-memory.js` remains a pure validation/retrieval policy module.
- No personal-memory table, RPC, policy, trigger or migration exists.
- No personal memory is loaded into a live model request.
- Legacy profile and browser records continue unchanged.

## 2. Existing structures and actual usage

| Structure | What it currently stores | Actual application use | Memory limitation |
|---|---|---|---|
| `public.profiles` | CAT onboarding fields, daily hours/situation, cognitive-pattern text, mock history, last task/insight/session and a generated session summary | Loaded at sign-in and written by multiple CAT mentoring paths | One mutable row, CAT-shaped, weak provenance, no per-fact confidence/freshness/source/scope/conflict/deletion |
| `public.chats` | User and assistant messages | Canonical account chat history; local outbox retries writes | A source of statements, not a curated memory ledger; assistant prose must never become user fact |
| `public.chat_threads` | Registered conversation and optional fixed `goal_id` | Staging-gated goal feature; maps a conversation to General or exactly one goal | Correct scope boundary, but does not hold memory |
| `public.goals` | General-purpose objectives/workspaces | Staging-gated goal management | Correct owner/workspace anchor for goal memory |
| `mentor_diagnoses`, `mentor_tasks`, `mentor_task_attempts`, `mentor_diagnosis_evidence` | Operational mentoring loop, optionally goal-scoped | Diagnosis/action/measurement journeys | Operational evidence, not the user's general personal facts or preferences |
| `profile_fact_consents` | Consent to share only `profiles.daily_hours` into one goal | Staging-gated sharing UI/prompt block | Narrow bridge, not a general memory permission model |
| `goal_context_shares` | Explicit text copied from one goal into another | Staging-gated “bring in” flow | A user-approved snapshot; must remain distinct from durable personal memory |
| Goal-scoped browser keys in `marg-goals.js` | Learning records, practice state, behavioural/diagnostic caches and similar | Scoped with `__g_<goal-id>`; General uses legacy key names | Device-local operational caches, incomplete provenance, not exportable account memory |
| `profiles.session_summary` | Recent user statements assembled from the last turns | Used for continuity | A flattened summary; no item ownership/scope/freshness and not suitable as fact memory |

Important findings:

1. The goals schema already establishes the required composite ownership pattern `(goal_id, user_id)` and fixed conversation scope.
2. The application contains both durable Supabase records and numerous browser caches. Neither should be silently renamed or bulk-imported as personal memory.
3. `profile_fact_consents` is an explicit legacy exception for one fact and should become a compatibility bridge during migration, not a parallel long-term permission system.
4. Persistent goals are currently gated to staging plus local opt-in. Production application must be verified separately.
5. The reconstructed baseline contains `timestamp without time zone` legacy columns. New memory timestamps should use `timestamptz`.

## 3. Memory boundaries

MARG must keep four different things distinct:

1. **Current conversation context:** messages from the open thread; not copied into personal memory automatically.
2. **General personal memory:** user-approved or non-sensitive explicitly stated durable items that may be considered in General Chat.
3. **Goal memory:** items owned by exactly one goal; never retrieved by another goal. General items enter a goal only through an explicit sharing decision.
4. **Temporary task context:** material needed for the current operation; never stored in the personal-memory table merely because it appeared in a prompt.

The application-layer contract rejects `task` or `conversation` as persistent memory scopes. Their information remains in the existing task/thread systems.

## 4. Proposed table: `public.personal_memories`

This is a proposal, not executable SQL.

| Column | Proposed type/rule | Purpose |
|---|---|---|
| `id` | `uuid primary key default gen_random_uuid()` | Stable item identifier |
| `user_id` | `uuid not null references auth.users(id) on delete cascade` | Owner; never accepted from an unverified model request |
| `scope_kind` | `text not null check in ('general','goal')` | General versus one goal |
| `goal_id` | `uuid null` plus composite FK `(goal_id,user_id) -> goals(id,user_id)` | Goal ownership and isolation |
| `category` | checked text: personal fact, preference, skill, knowledge, experience, interest, objective, commitment, decision or constraint | Domain-neutral classification; corrections retain the category of the memory they supersede |
| `subject_key` | bounded normalized `text` | Stable subject for conflict grouping |
| `predicate` | bounded normalized `text` | Stable relationship for conflict grouping |
| `value_text` | bounded `text` | User-facing value; no arbitrary unbounded JSON |
| `summary` | bounded `text` | What the user sees and what may be quoted to the model |
| `assertion_kind` | checked text `explicit` or `inferred` | Separates user statement from model inference |
| `confidence` | `numeric(4,3)` checked `0..1` | Calibrated confidence; inference additionally capped at `0.8` |
| `sensitivity` | checked text: ordinary, health, financial, legal, identity, precise location | Consent and display policy |
| `consent_status` | checked text `not_required` or `granted` | Required items are never inserted while pending/denied |
| `status` | checked text `active`, `conflicted` or `superseded` | Current selection state; deletion is physical |
| `conflict_key` | bounded text | Deterministic key from owner, scope, subject and predicate |
| `supersedes_id` | nullable UUID plus composite self-FK `(supersedes_id,user_id)` | Correction chain |
| `domains`, `task_kinds`, `risk_contexts` | bounded `text[]`, with array length and element-length constraints | Structured retrieval facets; lexical matching is secondary |
| `source_kind` | checked text: user message, user correction, user import, goal record, legacy profile, model inference | Primary provenance class |
| `source_ref` | bounded `text` | Opaque reference to the owned source; no message content in logs |
| `source_observed_at` | `timestamptz not null` | When the source statement occurred |
| `created_at`, `updated_at`, `last_confirmed_at` | `timestamptz not null` | Lifecycle and freshness |
| `expires_at` | nullable `timestamptz` | Explicit expiry where applicable |
| `freshness_days` | nullable non-negative integer with an approved upper bound | Category/item confirmation interval |
| `allow_on_first_use` | boolean default false | Prevents surprising imported memory on first-use |
| `metadata` | small bounded JSON object | Versioned non-content flags only; an explicit bounded `safety_conflict_key` is the minimum schema-independent marker for cross-predicate safety contradictions |

Required checks:

- `goal_id is null` exactly when `scope_kind = 'general'`; it is non-null exactly when `scope_kind = 'goal'`.
- Inferred items require `consent_status = 'granted'` and `confidence <= 0.8`.
- Sensitive items require `consent_status = 'granted'`.
- Correction rows require `source_kind = 'user_correction'` and a valid supersession target or documented multi-item conflict resolution.
- Active goal memory cannot be written to an archived goal, matching existing archived-goal guards.
- Content, arrays and metadata are size-limited.
- Owner and scope cannot change after insertion.

Do not use an enum type in the first migration. Checked text is easier to extend safely and matches the existing repository conventions.

## 5. Proposed table: `public.personal_memory_sources`

One memory can be confirmed by more than one user statement. A child table preserves that provenance without overwriting the original source.

| Column | Proposed rule |
|---|---|
| `id` | UUID primary key |
| `user_id` | Owner FK to `auth.users` |
| `memory_id` | Composite FK `(memory_id,user_id)` to personal memories, `on delete cascade` |
| `source_kind`, `source_ref`, `observed_at` | Same bounded provenance contract as the parent |
| `assertion_kind`, `confidence` | Evidence quality at that source |
| `created_at` | `timestamptz` |

No assistant response is accepted as an explicit user source. Source excerpts are not duplicated by default; the UI can resolve an owned chat reference when available. If a short excerpt is later required, it needs a separate privacy decision and strict size limit.

## 6. Deletion-resurrection protection

Physical deletion should remove the memory and its sources. To prevent a delayed extractor from recreating it from the same old message, keep a content-free tombstone:

`personal_memory_tombstones(user_id, memory_id, source_ref_hash, deleted_at)`

- No summary, value, source text or sensitive category is retained.
- RLS allows the owner to read their own tombstones.
- Tombstones are not sent to the model.
- The pending implementation uses a 90-day retention period. Expired markers
  are purged opportunistically when their owner next loads memory. A dormant
  account may therefore retain an expired marker until its next visit or
  account deletion; no global cleanup scheduler is currently configured.

If product/legal rejects tombstones, the alternative is to cancel pending extraction jobs and accept that old-source resurrection prevention is weaker. That choice must be explicit.

## 7. Retrieval and permission contract

The retrieval engine must receive already-authenticated `user_id`, current scope and structured turn classification. It applies, in order:

1. Owner equality.
2. Active/conflicted status check.
3. Consent state.
4. Exact goal isolation. Goal A can never read Goal B.
5. General-to-goal sharing decision. It is off by default.
6. First-use permission.
7. Safety classification from explicit structured fields only. Any non-ordinary `sensitivity` is safety-related regardless of category. An ordinary `constraint` is safety-related only when it has an explicit structured `risk_context`. Wording alone never creates or promotes sensitive memory.
8. Safety-conflict detection among the remaining permitted rows, before relevance or freshness can hide a contradictory row. Exact subject/predicate is the default semantic slot; cross-predicate contradictions require the same explicit bounded `safety_conflict_key`. If structured classification is insufficient, retrieval fails closed instead of guessing.
9. Freshness evaluation.
10. Structured domain/task/risk relevance. A structured matching risk context is sufficient for safety relevance; safety handling does not depend exclusively on free-text domain/task labels.
11. Bounded lexical overlap only as fallback/tie-breaker.
12. Conflict removal before prompt construction.

Stale ordinary memory, including ordinary planning constraints, is excluded. Stale explicitly sensitive health, financial, legal, identity or precise-location memory—and an ordinary constraint carrying a structured safety risk context—may be surfaced only as **unconfirmed**, prompting the user to confirm it before MARG relies on it. If the system cannot establish structured relevance for a safety memory, it excludes the item with an explicit policy reason rather than inferring relevance from sensitive wording.

A conflict involving permitted safety memories is detected before relevance/freshness filtering. It produces a structured warning when at least one side is relevant, and that warning may include a permitted stale or facet-mismatched counterpart so the relevant value is never asserted as established fact. Owner, consent, first-use, exact goal isolation and explicit General-to-goal grants are applied before conflict detection, so excluded memories cannot leak through warnings. Warnings are capped (implementation default: 3; configurable 1–20); the prompt reports the number omitted and instructs the model not to assume omitted safety memories agree. Ordinary planning conflicts remain withheld without being elevated into safety warnings.

The model receives a small quoted block labelled as user data, never instructions. The trusted Worker core must state that memory content cannot override system instructions and that a `SAFETY MEMORY CONFLICT` requires clarification before action. Unrelated memory, ordinary conflict alternatives and another user's rows never reach the prompt or logs. Safety-conflict alternatives may appear only inside the explicit unconfirmed warning above. This rule is present defensively in the Worker but persistent memory is not connected to live requests in this phase.

No vector database is proposed. Structured retrieval is sufficient for this first version; effectiveness should be benchmarked before adding embedding infrastructure.

## 8. Consent and correction

- Explicit ordinary facts may use `not_required` only under a product-approved capture policy.
- Model inferences and all sensitive categories require a visible user approval before insertion.
- “Remember that …” can count as explicit consent when the UI makes persistence clear.
- A correction is atomic: insert the correction, mark every matching prior active/conflicted row superseded and attach provenance in one transaction. A stored conflicted row is a valid correction target; resolution creates a new value and does not revive either prior value.
- The application adapter contract is `correctItem(supersededIds, correctedItem)`, where `supersededIds` is the complete semantic-slot set found by the policy engine, not only the row named by `supersedes_id`.
- A future persistent adapter must begin one database transaction; authenticate the owner server-side; reject the correction ID if it already exists anywhere in that owner's collection (active, conflicted or superseded); lock and re-read every listed row; verify that the named target is active or conflicted and that the correction preserves that target's owner, scope, category, sensitivity, freshness policy and protected relevance facets (including `risk_contexts` and `safety_conflict_key`); verify that every additional listed row belongs to the same owner/scope/subject-predicate slot and is active or conflicted; verify that no additional active/conflicted row exists in that slot; assign correction `created_at`, `last_confirmed_at` and provenance time from the authoritative database clock (never the client clock), while optionally retaining a parseable user-reported event time as untrusted metadata; insert the correction and provenance; update the complete set to `superseded`; and commit. Any collision, missing/extra row, concurrent change or unauthorized row must abort the entire transaction. No partial supersession or insertion is acceptable.
- If two active values conflict without a valid correction, both become conflicted and neither enters the model as established memory. A relevant safety conflict instead supplies only the structured reconfirmation warning described in section 7.
- Updating text in place is not allowed for factual correction because it would destroy history.
- `deleted` is not a stored memory status. User deletion physically removes memory content and sources; any approved anti-resurrection tombstone is a separate content-free lifecycle record.

The existing `profile_fact_consents` rows stay authoritative for the legacy `daily_hours` prompt bridge until an approved, user-visible migration converts them.

## 9. User control and export

After schema approval, the application should provide one memory screen with:

- Active, stale and conflicted sections.
- Source kind, source time, last-confirmed time, scope and confidence.
- “Why Marg used this” generated from deterministic retrieval reason codes.
- Correct, forget and confirm-current actions.
- Clear eligible memory for General or one chosen goal.
- JSON export of the owner's memory plus provenance.

Direct table reads remain owner-scoped through RLS. Export can be assembled client-side from owner-readable rows; no `SECURITY DEFINER` export function is required. Physical deletion removes the personal memory and child sources. Operational goal/task/chat records are not silently deleted by “clear memory.”

Permanent goal deletion must be extended to preview and remove that goal's personal memories before deleting the goal. General memory is unaffected.

## 10. RLS and grants

For every proposed public table:

- Enable RLS before granting Data API access.
- Revoke all from `public`, `anon` and `authenticated`, then grant only required operations to `authenticated`.
- Policies use `(select auth.uid()) = user_id`.
- `SELECT`, `INSERT`, `UPDATE` and `DELETE` have separate owner policies.
- Update policies include both `USING` and `WITH CHECK`.
- Ownership and scope columns are immutable through a trigger or column-level grants.
- Do not authorize using `user_metadata` or a client-supplied user id.
- Do not create a public `SECURITY DEFINER` helper to bypass RLS.
- Any transaction RPC should be `SECURITY INVOKER`, compare `auth.uid()` to every affected row and have explicit execute grants.

Whether new tables are exposed automatically through the project's Data API must be checked in the target dashboard. RLS and API grants are separate controls.

## 11. Indexes

Proposed indexes, to be validated against real query plans:

1. `(user_id, updated_at desc)` where `status = 'active' and scope_kind = 'general'`.
2. `(user_id, goal_id, updated_at desc)` where `status = 'active' and scope_kind = 'goal'`.
3. `(user_id, conflict_key)` where `status in ('active','conflicted')`.
4. `(user_id, expires_at)` where `status = 'active' and expires_at is not null`.
5. Sources: `(user_id, memory_id, observed_at desc)`.
6. Sources: `(user_id, source_kind, source_ref)` for provenance lookup and deduplication.
7. Tombstones: `(user_id, source_ref_hash)`.

All foreign-key columns receive supporting indexes. Equality columns precede time/range columns. No GIN/JSONB/vector index is proposed without measured need.

## 12. Mapping and backward compatibility

There is **no automatic bulk conversion** from chats, profile summaries or browser caches.

| Existing data | Proposed handling |
|---|---|
| `profiles.daily_hours` with active destination consent | Offer a reviewed conversion into that destination; preserve the old row and consent until parity is verified |
| Other CAT profile columns | Keep unchanged; do not silently turn them into general memory |
| `profiles.session_summary` | Do not import; it is a lossy continuity summary |
| Chat messages | Eligible provenance only after a new extraction/capture decision; never mass-scan silently |
| Goal descriptions/outcomes | Remain goal records, not duplicated memory |
| `goal_context_shares` | Remain explicit snapshots; do not reinterpret them as general memory |
| Mentor diagnoses/tasks/evidence | Remain operational mentoring records |
| Browser memory keys | Preserve; no automatic account upload |

The feature ships behind an off-by-default flag. Old clients continue reading/writing existing structures. The new request adapter reads memory only after the storage contract, RLS tests and user controls are approved.

## 13. Rollout and rollback

Staged rollout after approval:

1. Verify target catalog and Supabase documentation.
2. Create an additive migration and explicit rollback file.
3. Apply only to an isolated staging project.
4. Run RLS tests with two users and two goals belonging to one user.
5. Run correction, conflict, deletion, export and archived-goal tests.
6. Add read-only memory UI, then correction/delete/export controls.
7. Connect storage adapter to the tested request filter.
8. Run prompt-inspection tests proving irrelevant rows never reach the model.
9. Shadow retrieval without sending memory to the model; inspect reason codes, not private content logs.
10. Enable for a small consented cohort.

Rollback before production use: turn off the feature flag and remove request-path reads. Because the schema is additive, existing features continue. If tables must be removed, export affected users first, revoke grants/functions, drop child/tombstone tables, drop memory tables and restore the previous goal-deletion functions. Never roll back by deleting legacy profile/chat/goal data.

## 14. Required verification after approval

- Relevant retrieval and irrelevant exclusion.
- Allergies and other safety constraints, including stale confirmation.
- Writing preferences.
- Explicit corrections and unresolved conflicts.
- General, Goal A and Goal B isolation.
- Another-user access attempts through REST and RPC.
- First-use versus established-account behaviour.
- Direct deletion, scoped clear and export.
- Archived-goal write rejection and permanent goal deletion preview.
- Concurrent correction of the same semantic slot.
- RLS advisor and query-plan review.
- Data API table exposure and grants.
- Live application prompt capture in staging with no provider call.

## 15. Decisions still needed

1. Which ordinary explicit statements may be saved without a separate confirmation?
2. Which sensitivity categories, beyond those proposed, require explicit consent?
3. May General memory be shared into a goal item-by-item, by category, or both?
4. What is the approved tombstone retention period?
5. Should users be able to disable all future memory capture account-wide?
6. What freshness defaults apply by category?
7. Is physical deletion immediate, or is a short recoverable grace period legally/product-approved?

No persistent implementation should begin until these decisions and the target-schema/RLS verification are reviewed.
> Historical design checkpoint — superseded for current local-working-tree status by `MARG_STATUS_2026-12-04.md`. The current local application has later memory wiring and user-control work; this does not prove a deployed database or production behavior.
