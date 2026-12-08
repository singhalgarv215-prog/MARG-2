# MARG Blueprint v1.1 — Round 2 completion report

Date: 5 December 2026  
Workspace: `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
Branch: `marg-local-integration`  
Baseline HEAD: `e872e7296784b883a7608d388281c596d9e579ea`

## Round 3 accuracy addendum

The three pre-existing tests changed in Round 2 are listed below with a one-line reason. All three (`marg-finetuning.test.mjs`, `blueprint-v11-completion.test.mjs`, `worker-environment.test.mjs`) are untracked in this worktree, so a Git diff against baseline `e872e729...` does not exist. The available comparison is the preserved local Round 1 scratch snapshot at `/private/tmp/marg-blueprint-scratch.5AK0OA` against the preserved Round 2 scratch snapshot at `/private/tmp/marg-round2-scratch.V3rIEj`:

- `marg-finetuning.test.mjs`: +26/−0 lines — eleven exact ordinary-code negatives and four real credential positives.
- `blueprint-v11-completion.test.mjs`: +2/−14 lines — strengthened hostile-knowledge and General/CAT assertions, and removed the non-executing fake mutation block.
- `worker-environment.test.mjs`: +2/−1 lines — added the then-required adult-gate header so environment tests continued to reach auth, rate-limit and ledger boundaries.

The original Round 2 mutation runner treated a timeout, child crash or any non-zero exit as `KILLED`. That was too permissive. Round 3 now reports timeout/crash/non-assertion exits as `ERRORED`, fails the run when any occur, and counts only a detected assertion failure as `KILLED`. The current result is 16 killed, 0 survivors, 0 errored. The current Round 3 report supersedes the adult-token, telemetry-call-site and mutation-accounting details below where noted.

## Verdict

The requested Round 2 **local implementation and local test gates** are complete, except for one internally contradictory canary wording explained under Item 2. This is not a production-readiness finding. No browser, database, provider, staging or production system was exercised.

## Item 1 — WP9 educational `code` contexts

- **Change:** `scripts/build-marg-finetuning-dataset.cjs:284-333` applies the required preceding-context exclusion to bare `code` cues without adding a new credential-positive phrase pattern.
- **Proving test:** `marg-finetuning.test.mjs` includes all eleven supplied negatives and four supplied positives verbatim.
- **Before:** the new test failed first on `Question code 120045 refers to the VARC set.`
- **After:** 442/442 checks pass; reviewer Round 4 is 40/40 and 0/30 false positives; author fixture is 30/30 and 0/30; contaminated Round 5 remains 28/40 and 0/30.
- **Evidence:** behavioral, deterministic local detector.

## Item 2 — bounded observability

- **Change:** `marg-observability.js:18-39` defines schema-only `model_call`, `context_selected` and `follow_through_completed` events; unknown strings are dropped and numbers are clamped.
- **Call sites:** context selection, client model outcome, follow-through completion and Worker model result are now exercised at their actual application/Worker paths; current line evidence is in the Round 3 report.
- **Summary:** `scripts/summarize-marg-observability.cjs:11` reports per-day calls, outcome/error rate, latency, tokens, estimated cost and completion outcomes.
- **Proving tests:** `round2-observability-verifier.test.mjs` checks event-schema sanitisation, every canary value and the summary fixture. The unused `trackModelCall` helper and its misleading test were removed in Round 3; `runRound3TelemetryCallSiteTests` now drives the real `marg-app.js` send, timeout, blocked-send, context-selection and follow-through-completion paths.
- **After Round 3:** 31/31 focused schema/verifier checks and 6/6 real application-path VM checks pass.
- **Evidence:** behavioral for local storage sanitisation; mocked for model execution; static/local for Worker log construction; production observability unverified.
- **Specification collision:** a literal “no 5+ character substring anywhere in the serialized log” assertion is impossible while the required schema names include `inputTokens`/`outputTokens` and the supplied URL canary contains `token`. The permanent test therefore checks every stored **value** and summary value. No canary value or 5+ character substring enters a stored value. The required field names remain intact.

## Item 3 — response verifier

- **Change:** `marg-response-verifier.js:9-48` covers the exact unsupported-action, research, professional-impersonation, guarantee and arithmetic phrase families.
- **Proving test:** all six new blocked phrases, four retained blocked phrases, eleven false-positive controls, three wrong arithmetic statements and three correct forms are permanent in `round2-observability-verifier.test.mjs`.
- **After:** all exact cases pass unchanged or block as required.
- **Documentation:** `MARG_RESPONSE_AND_KNOWLEDGE_LIMITATIONS.md` states this is a phrase-family guard, not a factual verifier, and names the arithmetic and paraphrase gaps.
- **Evidence:** deterministic behavioral.

## Item 4 — real mutation testing

- **Change:** removed the string-replacement-only block from `blueprint-v11-completion.test.mjs`; added `scripts/run-mutation-checks.cjs` and aggregate-discovered `scripts/mutation-checks.test.cjs`.
- **Method:** every mutation copies the repository to a new temporary directory, changes only the copy, runs the focused behavior test, then deletes the copy. The working source is never mutated.
- **Initial mutation run:** 10 killed / 3 survived. The surviving server-exclusion, untrusted-knowledge and General/CAT-loader mutations exposed weak tests; those tests were strengthened.
- **Round 2 result:** 13 killed / 0 survivors across WP2–WP8:
  - memory global off, conversation exclusion, capture off and server conversation exclusion;
  - completion-report and stalled-reason controls;
  - research-claim and percent-arithmetic guards;
  - untrusted knowledge;
  - observability enum enforcement;
  - client and Worker adult gates;
  - General-scope CAT loader.
- **Evidence:** behavioral mutation testing in isolated local copies.
- **Round 3 result:** three application call-site mutations were added. Current result: 16 killed / 0 survivors / 0 errored. Timeout, crash and non-assertion exits fail as `ERRORED`; they are not accepted as kills.

## Item 5 — isolation, hostile cases and lifecycle

`round2-isolation-lifecycle.test.mjs` passes 9 scenario groups.

Memory hostile cases (mocked):

1. Replayed memory ID → idempotent existing item.
2. Stale correction target → not found.
3. Foreign ID deletion → not found; foreign row preserved.
4. Memory off capture → excluded.
5. Memory off retrieval → empty context.
6. Invalid/double consent → rejected.
7. Malformed ID → not found.
8. Oversize value → invalid/excluded.
9. Conversation exclusion → configured and enforced.
10. Concurrent delete/correct → one safe terminal outcome, no cross-owner effect.

Follow-through hostile cases (mocked):

1. Replayed approval → one task and duplicate result.
2. Stale-tab version → conflict.
3. Cross-user task ID → forbidden.
4. Deleted-goal dependent task → cancelled and not due.
5. Memory-off dependent reminder → cancelled and not due.
6. Double approval → one in-flight approval result.
7. Withdraw/cancel then send → not due.
8. Oversize action → bounded to the contract maximum.
9. Malformed approval ID → sanitised client reference.
10. Concurrent change/review → one succeeds and one conflicts.

Additional evidence:

- Account A/B memory list, export, retrieval and deletion; goal/General separation; knowledge and follow-through owner/scope checks are mocked behavioral tests.
- Exclusion after extraction blocks capture, retrieval and prompt injection; global off blocks all three.
- Delete-one/delete-all removes mocked sources, grants, knowledge chunks and dependent reminders.
- Fake-clock reminder simulation covers create, postpone, cancel, claim, send, acknowledgement state, crash/reclaim and duplicate suppression.
- Exact stalled phrases map as specified; the UI offers fixed choices at `marg-app.js:10963-10966`.
- **Limit:** these are mock/storage-contract tests, not proof of real PostgreSQL cascade, locking, queue or Worker behavior.

## Item 6 — authoritative boundaries

- **Memory:** `20261205000100_blueprint_v11_completion.sql:39-62` replaces `remember_personal_memory` so capture fails for global off/use-disabled, excluded user-message conversations and excluded goals. The rollback restores the preceding RPC before dropping the columns.
- **Evidence:** static migration test and static pair validator only. Migration and rollback were not executed.
- **Adult access:** the former literal `X-Marg-Adult-Confirmed: 1` check was replaced in Round 3 by a short-lived Worker-signed assertion bound to the authenticated user or signed guest session. Bare, forged, expired and cross-user values fail before provider access.
- **Accuracy:** this remains self-declaration, not legal age verification. A person can declare falsely; the cryptographic binding prevents header forgery and cross-session/user reuse, not dishonesty.

## Item 7 — browser gap and CAT globals

- Added `MARG_BROWSER_CHECKLIST.md` with 390 px memory controls, adult gate, General/Home/Profile network checks, CAT objective loading, stalled actions and CSP/artifact steps.
- `round2-cat-global-guard.test.mjs` statically inspected 115 CAT-global references plus two loader invariants; 117 checks pass.
- **Evidence:** static only. No real browser was launched and no real network request was observed.

## Item 8 — final gates

### Historical Round 2 working tree

- `scripts/run-all-local-tests.cjs`: **120 suites / 3,426 reported assertions passed**.
- Application harness: 73 suites / 1,630 assertions.
- Standalone discovery: 47/47 executed, 0 skipped by the runner.
- Mutation result: 13 / 13 killed, 0 survivors.

### Historical Round 2 scratch copy

- Created under `/private/tmp` with `dist/` omitted and the worktree `.git` file preserved.
- Frontend packaging rebuilt `dist/` through the allowlisted build test.
- Same result: **120 suites / 3,426 reported assertions**, 47/47 standalone files, 0 skipped by the runner.

### Existing tests changed in Round 2

The instruction expected none, but three existing test files had to change to satisfy other explicit Round 2 requirements without weakening coverage:

- `marg-finetuning.test.mjs`: added the 11 exact required negatives and four exact positive controls; required by Item 1.
- `blueprint-v11-completion.test.mjs`: removed the fake mutation block and strengthened untrusted-knowledge and General-scope CAT-loader assertions; required by Item 4 and the initial three mutation survivors.
- `worker-environment.test.mjs`: added one `X-Marg-Adult-Confirmed: 1` request header so its staging-auth and spend-ledger cases reach the original boundaries after the new earlier gate; no expectation was relaxed.

These files are untracked, so `git diff e872e729... -- <file>` cannot show their Round 1→Round 2 change. The exact preserved-snapshot comparison and line counts are recorded in the Round 3 accuracy addendum above.

## Changed implementation and test files in Round 2

- `scripts/build-marg-finetuning-dataset.cjs`
- `marg-finetuning.test.mjs`
- `marg-observability.js`
- `scripts/summarize-marg-observability.cjs`
- `marg-response-verifier.js`
- `marg-memory-client.js`
- `marg-follow-through.js`
- `marg-app.js`
- `cloudflare-worker.js`
- `supabase/migrations/20261205000100_blueprint_v11_completion.sql`
- `supabase/migrations/20261205000100_blueprint_v11_completion.rollback.sql`
- `blueprint-v11-completion.test.mjs`
- `worker-environment.test.mjs`
- `round2-observability-verifier.test.mjs`
- `round2-worker-adult-gate.test.mjs`
- `round2-isolation-lifecycle.test.mjs`
- `round2-cat-global-guard.test.mjs`
- `scripts/run-mutation-checks.cjs`
- `scripts/mutation-checks.test.cjs`

## What this does not prove

- Real PostgreSQL migration, rollback, trigger, transaction, RLS, cascade or queue behavior.
- Real browser rendering at 390 px, event interaction, CSP behavior or CAT network/lazy-loading behavior.
- Real provider calls, response quality, usage metadata or costs.
- Legal age compliance; the gate is self-declared and can be lied to by a client.
- Production observability retention, delivery, aggregation or privacy.
- Deployed Cloudflare, Supabase, Vercel or frontend parity.
- Pilot retention or outcome evidence.
- General factual correctness; the response verifier is a bounded phrase-family and arithmetic-shape guard.

No database, provider, staging or production service was accessed. No migration was applied. No training, pilot enrolment, deployment, commit, push, merge, reset or clean occurred. The original dirty checkout was not targeted.
