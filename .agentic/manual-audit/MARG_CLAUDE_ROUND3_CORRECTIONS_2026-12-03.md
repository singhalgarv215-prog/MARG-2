# MARG Claude Round 3 Corrections — 3 December 2026

## Scope and evidence rules

This report covers the local `marg-local-integration` working tree at baseline HEAD `e872e7296784b883a7608d388281c596d9e579ea`. The work used no production, staging, provider, real conversation, training job, database, migration execution, deployment, commit, push, merge or reset. The preserved `marg2` checkout was not modified.

Evidence labels used below:

- **Behavioural**: the local implementation was executed with synthetic inputs.
- **Mocked**: the real local code path was executed against controlled substitutes, such as VM response objects or a fake `psql`.
- **Static**: source or SQL contracts were inspected/tested without the corresponding runtime.
- **Unverified**: evidence requires infrastructure or independent authority that was not used in this task.

These corrections are not evidence that the system is production-ready or safe for real data.

## 1. N4 server-clock lock-in

**Reproduced — mocked.** A new regression test first supplied a response whose `Date` was two hours old and then a correct response. Before the change, the bad first sample became trusted and rejected the good replacement.

**Changed.** `marg-app.js:2199-2226` now treats a first sample whose absolute offset exceeds two minutes as provisional. It becomes trusted only after a second sample corroborates it within 30 seconds and two minutes. A near-local sample can replace an uncorroborated large sample immediately. This was chosen because it prevents one response from establishing a long-lived large correction while still allowing a genuinely skewed clock to be learned from two observations.

**Proof — mocked.** `atomic-follow-through.test.mjs:354` verifies bad-first/good-second convergence, good-first/bad-second preservation, `Age > 5` rejection and existing out-of-order protection. Focused result: **51/51 passed**.

**External limit — unverified.** No real browser or proxy was used to observe actual `Date` and `Age` headers.

## 2. F5 degenerate split

**Reproduced — behavioural.** The supplied 650-record templated corpus was exercised against the offline builder. Common boilerplate previously formed transitive candidate relationships and could collapse the corpus into one component.

**Changed.** `scripts/build-marg-finetuning-dataset.cjs:648-724` computes document frequency, excludes common boilerplate from union decisions, and retains bounded inverted-index plus SimHash-LSH candidate generation. The manifest still records `mergedComponents`, `candidatePairs` and `candidateStrategy`. At `:803-836`, a dataset with at least 20 accepted examples is blocked when development is empty or one leakage group exceeds 75% of the corpus. `writePrepared` refuses a blocked result, so CLI execution exits non-zero rather than publishing it.

**Proof — behavioural.** `marg-finetuning.test.mjs:488-509` verifies the exact 650-record template retains development examples, a varied 650-record corpus remains non-degenerate, and a deliberately one-family 20-record corpus is marked `blocked_degenerate_split` and cannot be written. Existing paraphrase grouping tests continue to pass. Focused result: **259/259 passed**.

## 3. F1 credential detection

**Reproduced — behavioural.** The quoted passphrase, value-before-label, fragmented label, connection URL, spaced GitHub-token, reversed-password-label, PIN and OTP probes initially produced no detection; the new test failed on the first quoted passphrase before the implementation changed.

**Changed.** `scripts/build-marg-finetuning-dataset.cjs:243-308` adds bounded detection for all supplied credential forms, including database URL userinfo and password-only Redis URLs, without treating the listed educational controls as credentials. Rejection output continues to contain hashes/reason codes rather than the secret value.

**Proof — behavioural.** `marg-finetuning.test.mjs:192-207` tests every supplied positive and negative example. All are covered by the **259/259** focused result.

**Limit — static/unverified.** The manifest and readiness document state that pattern screening is defense in depth and human review is still required; it is not claimed to detect every possible credential.

## 4. F1/F2 bounded scan time

**Reproduced — behavioural.** Hostile repeated punctuation/digit forms exercised expensive personal-data patterns.

**Changed.** `scripts/build-marg-finetuning-dataset.cjs:31,334-377` applies an 8,000-normalized-character fail-closed screening boundary before expensive matching and uses bounded patterns for the remaining scan.

**Proof — behavioural.** `marg-finetuning.test.mjs:213-225` requires each supplied 20,000-character family to complete under 100 ms and 1,000 hostile records in under 30 seconds. The focused suite passed. This is a local regression budget, not a cross-hardware guarantee.

## 5. F2 PII gaps and historical-date false positive

**Reproduced — behavioural.** A partial named address, spaced phone digits and worded phone digits were previously clear; a Gandhi biography date was treated as the user's date of birth.

**Changed.** `scripts/build-marg-finetuning-dataset.cjs:334-377` sends partial named-address and ambiguous spaced/worded phone candidates to review, preserves clear historical biography syntax, and retains rejection for explicit `DOB:` values.

**Proof — behavioural.** `marg-finetuning.test.mjs:210-225` covers all supplied cases, including `DOB: 12 March 2001`. They are part of **259/259 passed**.

**Limit — unverified.** Independent privacy review against representative, lawfully governed data has not occurred.

## 6. F3 authority claims

**Reproduced — behavioural.** Synthetic probes showed that a long-lived operator trust store and `source: production_chat_export` could pass, while registry completeness was only operator assertion.

**Changed.** `scripts/build-marg-finetuning-dataset.cjs:25,384-393` limits trust-store lifetime to seven days while preserving the existing 24-hour observation freshness requirement. `:626` accepts only `synthetic_*` and `internal_curated` sources. `:835-836` records that trust, registry, time and key custody are operator supplied, organizational consent authority is not verified, registry completeness is not externally verified, and real export/training remain disabled. `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md:24-32` documents the same boundary.

**Proof — behavioural.** `marg-finetuning.test.mjs` rejects the four-year trust store and production-chat source and validates the manifest boundary. **259/259 passed**.

**External limit — unverified.** Genuine consent/reviewer authority, registry completeness, trusted time and key custody are organizational controls outside this software test. No real-data export or training was activated.

## 7. F4 paraphrase and typo bypass

**Reproduced — behavioural.** The typo form and distant-synonym form were exercised against the protected-prompt matcher.

**Changed.** `scripts/build-marg-finetuning-dataset.cjs:156-175,521-542` uses bounded semantic signatures and short-prompt edit-distance-style comparison to block the typo form. The distant synonym remains a documented deterministic-matcher limitation rather than a falsely claimed semantic guarantee. The manifest says human/independent protection remains required. `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md:36-40` documents this precisely.

**Proof — behavioural/static.** The typo is rejected, the unrelated photosynthesis control is accepted, and the synonym case is either detected or accompanied by the explicit manifest limitation. These checks pass in **259/259**. General semantic equivalence remains **unverified**.

## 8. F5 paraphrase grouping, stability and performance

**Reproduced — behavioural.** The four supplied paraphrase pairs previously formed different groups; some could cross train/development.

**Changed.** `scripts/build-marg-finetuning-dataset.cjs:79-175,648-724` adds number-word, unit, spelling and selected verb normalization and joins only sufficiently overlapping informative tokens. Stable component hashing remains the split authority.

**Proof — behavioural.** `marg-finetuning.test.mjs:511-534` keeps all four supplied pairs plus `3x + 7`/`3x + 8` together, keeps France/Germany and photosynthesis/car-engine apart, and shows zero assignment changes among 200 existing records after appending 50. Local synthetic timing of `buildLeakageGroups` was:

| Records | Time | Candidate pairs |
|---:|---:|---:|
| 650 | 54.5 ms | 5,262 |
| 3,000 | 251.8 ms | 61,582 |
| 10,000 | 550.1 ms | 101,773 |

These are local, in-memory synthetic measurements of the grouping function, not a production capacity claim.

## 9. N2 reminder race and stuck `sending` rows

**Reproduced — static.** Inspection confirmed that schedule replacement needed serialization with delivery claiming and an explicit crashed-worker policy.

**Changed.** `supabase/migrations/20261130000200_atomic_follow_through.sql:291-311` locks matching `pending`/`sending` rows with `FOR UPDATE`. The worker contract requires claim status and `updated_at` to change atomically. A fresh `sending` lease causes a retryable transaction failure; a lease older than 15 minutes is preserved as failed history before a replacement can be created.

**Proof — static only.** `atomic-follow-through.test.mjs:370` checks the migration contract, and `supabase/tests/atomic_follow_through_post_audit.sql:247-264` contains real SQL cases for fresh and stale claims. The SQL cases were **not executed** because no explicitly authorized disposable PostgreSQL database was provided.

**External limit — unverified.** Real concurrent claim/reschedule behavior and the actual delivery worker's compliance with the lease contract require a disposable database and worker rehearsal.

## 10. N1 runner residuals

**Reproduced — mocked/static.** The refusal ordering and trigger-mode coverage were inspected.

**Changed.** `atomic-follow-through.test.mjs:376` runs each shell-level missing-confirmation refusal with a fake `psql` and asserts the fake executable was never invoked. `supabase/tests/run_atomic_follow_through_postgres.sh:162-184` exercises PostgreSQL trigger modes `O`, `R` and `A`, requiring the migration to restore the exact original mode.

**Proof — mocked/static.** The fake-`psql` refusals pass in **51/51**. The trigger-mode runner code is present but deliberately **unexecuted** without an authorized disposable database.

## 11. Aggregate runner and `dist/`

**Reproduced — behavioural.** The prior `env-fail-closed` assertion variation came from recursively treating generated `dist/` copies as source, not from 12 new atomic tests.

**Changed.** `env-fail-closed.test.mjs:237` emits structured results with `generatedDistPresent`, `generatedDistExcludedFromSourceScan` and an explicit zero skip count; generated output is not rescanned as source. `scripts/run-all-local-tests.cjs:24-28,88-108` consumes structured results, rejects failed or skipped assertions, reports every discovered standalone file, and continues to use child exit/timeout as pass authority. `.agentic/manual-audit/MARG_CLAUDE_POST_REMEDIATION_CORRECTIONS_2026-12-03.md` corrects the old 2,956/2,968 explanation.

**`dist/` regeneration — behavioural.** All 83 frontend files were intentionally regenerated on 4 December 2026 with `node scripts/build-frontend.cjs` because `marg-app.js` changed and the checked artifact must match its source. A byte comparison confirms **83/83 files match their allowlisted source**, and **9/9 frontend artifact checks pass**. No server, SQL, tests, audit files or secrets were added to the artifact.

## Final verification

### Focused checks

| Check | Result | Evidence |
|---|---:|---|
| Atomic/follow-through | 51/51 | mocked + static |
| Fine-tuning dataset security | 259/259 | behavioural |
| Environment fail-closed | 141/141, 0 skipped | behavioural |
| Frontend artifact | 9/9 | behavioural |
| `git diff --check` | clean | static |
| `dist/` source parity | 83/83 | behavioural |

### Aggregate with `dist/` present

- **114 suites, 3,045 reported assertions passed**.
- 73 application-harness suites and all 41 discovered standalone test files ran.
- Environment result: `generatedDistPresent:true`, `generatedDistExcludedFromSourceScan:true`, 141 assertions, zero failures, zero skipped.

### Aggregate starting without `dist/`

- Run in an independent temporary clone overlaid with the current working-tree files and with `dist/` omitted initially.
- **114 suites, 3,045 reported assertions passed**.
- All 41 discovered standalone files ran.
- Environment result: `generatedDistPresent:false`, `generatedDistExcludedFromSourceScan:true`, 141 assertions, zero failures, zero skipped.
- The frontend-artifact test later builds only the scratch copy as part of its own packaging verification.

There is no assertion-count difference between the two final runs. The aggregate's numeric assertion total remains labelled `legacyReportedAssertionTotal` and non-authoritative; suite completion, child exit status, timeout enforcement, and structured results are the pass authority.

## Files changed for Round 3

- `marg-app.js`
- `atomic-follow-through.test.mjs`
- `scripts/build-marg-finetuning-dataset.cjs`
- `marg-finetuning.test.mjs`
- `supabase/migrations/20261130000200_atomic_follow_through.sql`
- `supabase/tests/atomic_follow_through_post_audit.sql`
- `supabase/tests/run_atomic_follow_through_postgres.sh`
- `env-fail-closed.test.mjs`
- `scripts/run-all-local-tests.cjs`
- `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md`
- `.agentic/manual-audit/MARG_CLAUDE_POST_REMEDIATION_CORRECTIONS_2026-12-03.md`
- `.agentic/manual-audit/MARG_CLAUDE_ROUND3_CORRECTIONS_2026-12-03.md`
- `dist/` (83 allowlisted generated frontend artifacts, regenerated intentionally)

## Still unverified and external

1. A real PostgreSQL migration, rollback, trigger-mode and concurrent claim/reschedule run on an explicitly authorized disposable database.
2. Real browser/proxy handling of `Date` and `Age` headers.
3. Genuine consent authority, reviewer authority, trusted time, registry completeness and signing-key custody.
4. An independently held protected evaluation corpus and independent custodian.
5. Independent security and privacy review, including representative lawful data and adversarial screening.

No fix in this report is described as production-ready, and no passing local test count is treated as proof of safety for real data.
