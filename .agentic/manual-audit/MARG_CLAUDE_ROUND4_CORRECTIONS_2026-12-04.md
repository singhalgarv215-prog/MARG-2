# MARG Claude Round 4 Corrections — 4 December 2026

## Scope and verdict

This pass was performed only in `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main` on `marg-local-integration`, with baseline HEAD `e872e7296784b883a7608d388281c596d9e579ea`. No SQL was executed, no database or provider was contacted, no real conversation was used, and no training, deployment, commit, push, merge or reset occurred.

All nine requested local correction areas are implemented and locally verified. This is **not** evidence of production readiness or suitability for real data. Database behavior, the delivery worker contract, genuine organizational authority, real browser/proxy clock behavior and independent security/privacy review remain external and unverified.

Evidence labels used below:

- **Behavioral:** executable local code path was exercised with synthetic inputs.
- **Mocked:** application behavior was exercised against a local mock/simulation rather than external infrastructure.
- **Static:** source or artifact structure was inspected/tested without executing the external system.
- **Unverified:** requires authorized external infrastructure, authority or independent review.

## Item 1 — F1 credential detection generalisation

**Reproduced:** The new Round 4 phrases failed before the detector was changed; the first fresh natural-language credential case failed in `/tmp/marg-round4-finetuning-before.log`. The prior detector was dominated by phrase-specific expressions. **Evidence: behavioral.**

**Changed:** `scripts/build-marg-finetuning-dataset.cjs:245-301` now applies a bounded cue/connector/value rule, direct terse form, value-before-cue form and `use <cue> <value>` form. It recognizes normalized credential cues, PIN/OTP numeric values, bearer values and credentials in database/web/FTP/SSH-style URLs while retaining abstract-policy and educational controls. Secret rejection remains reason-code only and does not echo the candidate value. **Evidence: behavioral and static.**

**Tests:** `marg-finetuning.test.mjs` covers every required Round 3 and Round 4 positive and negative, connection URLs, obfuscated/fragmented variants, privacy of rejection output and a frozen 30-positive/30-negative generalisation fixture. The first measurement was 29/30 positives detected (96.67% recall) and 0/30 false positives. The detector was not changed after viewing this fixture result; later aggregate reruns reproduced the same numbers. The manifest records the exact measurement and requires human review at `scripts/build-marg-finetuning-dataset.cjs:859-863`. **Evidence: behavioral, synthetic.**

**Limit:** This is a small synthetic wording set, not a production estimate. Pattern-based screening can miss novel encoding and wording. Human review remains mandatory. **Evidence: unverified for real data.**

## Item 2 — Full-length PII screening and performance

**Reproduced:** Clean input above the old 8,000-character scan limit was rejected. An initial 20,000-character hostile `a.` input also exposed a 2,277.6 ms email-regex path before optimization. **Evidence: behavioral.**

**Changed:** `MAX_SCREENING_SCAN` now equals the 20,000-character record boundary at `scripts/build-marg-finetuning-dataset.cjs:31`. `screenPersonalData` rejects only beyond that boundary, scans the complete accepted input, and gates expensive email patterns on cheap lexical preconditions at `scripts/build-marg-finetuning-dataset.cjs:340-347`. **Evidence: behavioral.**

**Tests:** clean 7,900, 8,100, 12,000 and 19,900-character passages remain clear; phone, email and Aadhaar after character 10,000 are detected; each required 20,000-character hostile family finishes below 100 ms; a batch of 1,000 hostile records finishes below 30 seconds. These are machine-local performance measurements, not capacity guarantees. **Evidence: behavioral, synthetic.**

## Item 3 — DOB, landline and worded-phone handling

**Reproduced:** Personal birth wording beyond an explicit `DOB:` label could escape screening after the historical-biography false-positive fix. **Evidence: behavioral.**

**Changed:** `scripts/build-marg-finetuning-dataset.cjs:366-390` now distinguishes first-person/possessive or labelled birth data from named historical-biography controls; anonymous `born on ... in Place` is reviewed rather than asserted safe. Landline formats and ten worded digits with a phone cue are reviewed. **Evidence: behavioral.**

**Tests:** all requested personal DOB variants, historical controls, landlines, worded phone and arithmetic controls are covered in `marg-finetuning.test.mjs`. **Evidence: behavioral, synthetic.**

**Limit:** Attribution is heuristic. It cannot prove whether an arbitrary named person is a public figure. This is documented in `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md:34`. **Evidence: unverified for arbitrary real text.**

## Item 4 — F5 leakage grouping and performance

**Reproduced:** the algebra rewrite and six of the forty templated pairs were not reliably co-grouped by the prior informative-token logic. **Evidence: behavioral.**

**Changed:** semantic normalization now includes the requested word/term and ask/asks families; grouping uses containment plus shared distinctive numeric evidence at `scripts/build-marg-finetuning-dataset.cjs:721-723` without treating common template boilerplate as sufficient evidence. Existing connected-component and stable split behavior remains in place. A redundant protected-evaluation scan over already validated accepted records was removed; validation still rejects protected matches before acceptance. **Evidence: behavioral and static.**

**Tests:**

- algebra rewrite: same leakage group and split;
- `3x + 7`/`3x + 8`: grouped;
- France/Germany and photosynthesis/car-engine controls: separate;
- templated corpus: 40/40 copied pairs co-grouped;
- development: 115/650, or 17.69%, within the required 10–40%;
- append stability: 0/200 flips after adding 50 records.

End-to-end `prepare()` measurements after optimization:

| Records | Elapsed | Accepted | Candidate pairs | Status |
|---:|---:|---:|---:|---|
| 650 | 2,146.4 ms | 650 | 4,899 | completed |
| 3,000 | 10,269.9 ms | 3,000 | 60,626 | completed |
| 10,000 | 35,623.1 ms | 10,000 | 99,605 | completed |

The initial 10,000-record run was 66,075.9 ms, so the hotspot was profiled and removed. Measurements are local synthetic runs and do not establish production scalability. **Evidence: behavioral, synthetic.**

## Item 5 — F4 protected-evaluation honesty

**Reproduced:** the former synonym assertion could pass whether or not a paraphrase was caught. **Evidence: behavioral.**

**Changed:** tests now separately require typo/wrapper/reordering/rewording variants to be rejected and require a distant synonym either to be rejected or to produce the exact non-empty limitation `distant paraphrase not detected`. The manifest exposes that limitation at `scripts/build-marg-finetuning-dataset.cjs:851`. **Evidence: behavioral and static.**

**Result:** exact, typo, wrapped, reordered and supported reworded variants are caught. The tested distant-synonym case is not caught and is honestly named in the manifest. The photosynthesis control remains accepted. **Evidence: behavioral, synthetic.**

**Limit:** No heuristic matcher proves semantic equivalence for distant paraphrases. A genuinely independent protected corpus remains external. **Evidence: unverified.**

## Item 6 — N4 correlated stale clock samples

**Reproduced:** two cached responses with the same two-hour-old `Date` could corroborate a false offset. The failing pre-fix A31b result is recorded in `/tmp/marg-round4-atomic-before.log`. **Evidence: mocked.**

**Changed:** `marg-app.js:2215-2230` retains provisional server and local midpoint times. Corroboration requires at least five seconds of local advance, positive server advance and agreement within five seconds. Identical and non-advancing dates are discarded. **Evidence: mocked and static.**

**Tests:** `atomic-follow-through.test.mjs:370` verifies stale/stale/good recovery and verifies that two properly advancing samples still learn a genuine ten-minute device skew. Existing out-of-order, high-`Age`, good-then-bad and bad-then-good cases remain in the aggregate suite. **Evidence: mocked.**

**Limit:** Real browser and reverse-proxy `Date`/`Age` behavior was not exercised. **Evidence: unverified.**

## Item 7 — N2 database-owned reminder claim lease

**Reproduced:** static inspection showed the lease used `updated_at` although no repository-owned trigger guaranteed a worker claim would refresh it. The initial A32 static test failed before the migration text was corrected. **Evidence: static.**

**Changed:** the unexecuted migration adds nullable `claimed_at`, a `BEFORE UPDATE OF status` trigger, database-owned `updated_at`, `claimed_at` stamping on transition to `sending`, and lease evaluation via `coalesce(claimed_at, updated_at)` at `supabase/migrations/20261130000200_atomic_follow_through.sql:87-107,313-325`. Rollback removes the trigger, function and column at `supabase/migrations/20261130000200_atomic_follow_through.rollback.sql:32-34`. **Evidence: static.**

**Tests:** `atomic-follow-through.test.mjs:390` checks the migration, trigger, lease and rollback text. `supabase/tests/atomic_follow_through_post_audit.sql:231-264` adds executable SQL cases for fresh claim, stale claim, null claim after status flip, and text-only edit behavior. **The SQL was not executed.** **Evidence: static; database behavior unverified.**

**Worker contract:** a worker must claim its queue row by changing status to `sending` in the same claim transaction; the trigger owns the timestamps. `.agentic/manual-audit/MARG_PRODUCTION_READINESS_AUDIT.md:206` states that this remains unverified until the migration, rollback and concurrency cases run on an authorized disposable PostgreSQL database and the real delivery worker is rehearsed.

## Item 8 — Aggregate runner and frontend artifact parity

The aggregate was executed twice:

| Run | Application harness suites | Standalone files | Reported assertions | Skipped | Result |
|---|---:|---:|---:|---:|---|
| Working tree with `dist/` | 73 | 41 | 3,157 | 0 | pass |
| Scratch working-tree copy without `dist/` | 73 | 41 | 3,157 | 0 | pass |

There is no total difference. The structured result treats child exit status and timeout as pass authority; 3,157 is the legacy reported assertion sum and is not claimed as authoritative assertion introspection. The scratch path was `/tmp/marg-round4-nodist.JKcBjb/repo`. **Evidence: behavioral, local.**

Because `marg-app.js` changed, `dist/` was regenerated locally with `node scripts/build-frontend.cjs`. `frontend-artifact.test.mjs:39` now byte-compares every generated file with its allowlisted source, and `frontend-artifact.test.mjs:119-128` verifies `marg-env.js` loads before executable scripts/production addresses in every guarded generated HTML page. Focused result: 11/11. A final independent comparison reports `DIST_PARITY_OK files=83`. **Evidence: behavioral artifact/package test, not a real browser.**

`git diff --check` is clean. `node --check` passed for every Round 4 changed JavaScript file: `marg-app.js`, `scripts/build-marg-finetuning-dataset.cjs`, `marg-finetuning.test.mjs`, `atomic-follow-through.test.mjs` and `frontend-artifact.test.mjs`. **Evidence: static/tooling.**

## Item 9 — Documentation and manifest honesty

`.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md:26-40,53-57` now states plainly that:

- credential and PII screening is pattern based, has measured synthetic recall of 29/30 with 0/30 false positives, and always requires human review;
- trust store, time, registry and key custody are operator supplied; registry completeness is not externally verified; signatures do not establish organizational consent/reviewer authority;
- distant paraphrases can be missed;
- leakage grouping is heuristic and the measured fixtures are not capacity guarantees;
- real-user export and training remain disabled.

The generated manifest carries the measured screening fixture and human-review flag at `scripts/build-marg-finetuning-dataset.cjs:859-863`, plus protected-evaluation and grouping limitations. **Evidence: static.**

## Changed files in this Round 4 pass

- `scripts/build-marg-finetuning-dataset.cjs`
- `marg-finetuning.test.mjs`
- `marg-app.js`
- `atomic-follow-through.test.mjs`
- `supabase/migrations/20261130000200_atomic_follow_through.sql`
- `supabase/migrations/20261130000200_atomic_follow_through.rollback.sql`
- `supabase/tests/atomic_follow_through_post_audit.sql`
- `frontend-artifact.test.mjs`
- allowlisted generated `dist/` copies updated by `scripts/build-frontend.cjs`
- `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md`
- `.agentic/manual-audit/MARG_PRODUCTION_READINESS_AUDIT.md`
- this report

The working tree already contains many unrelated, preserved changes from earlier milestones; this list is the Round 4 scope, not the complete `git status`.

## Local verification summary

- Focused fine-tuning/security suite in aggregate: 368 assertions passed.
- Focused atomic follow-through suite: 52/52 passed.
- Focused frontend artifact suite: 11/11 passed.
- Aggregate with `dist/`: 114 suites, 3,157 reported assertions passed, 0 skipped.
- Aggregate without `dist/`: 114 suites, 3,157 reported assertions passed, 0 skipped.
- Frontend parity: 83/83 files byte-identical to allowlisted sources.
- Repository diff whitespace check: clean.
- Round 4 JavaScript syntax checks: pass.

These local tests use synthetic inputs, Node/VM simulations, mocks and static SQL assertions. They are not proof of deployed behavior.

## Still unverified and external

1. Real PostgreSQL migration, rollback, trigger and concurrent-claim runs on an explicitly authorized disposable database.
2. Rehearsal against the real delivery worker, including crash recovery and duplicate-delivery suppression.
3. Real browser and proxy behavior for `Date` and `Age` headers.
4. Genuine consent and reviewer authority, trusted time, registry completeness and signing-key custody.
5. A genuinely independent protected evaluation corpus and answer key outside this development repository.
6. Independent security and privacy review, including real-world credential/PII recall and false-positive measurement.
7. Production/staging integration and operational behavior; neither environment was accessed.

Accordingly, this pass closes the requested local Round 4 corrections but does **not** classify MARG, the dataset pipeline or the unexecuted migration as production-ready or safe for real data.
