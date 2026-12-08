# MARG Claude Post-Remediation Corrections — 3 December 2026

## Scope and evidence boundary

This report covers the local `marg-local-integration` working tree at baseline HEAD `e872e7296784b883a7608d388281c596d9e579ea`. No database, provider, production, staging, browser deployment, migration, training job, commit or push was used. Passing synthetic/static/VM tests are not production-readiness evidence.

## Corrections

### N1 — migration runner safety

- Added a pre-connection Node safety gate. It parses and normalizes PostgreSQL URLs before the first `psql` invocation.
- Rejects Supabase-hosted suffixes, known project references in host/user, percent-encoded or invalid targets, libpq target-override query parameters, database-name mismatches and unapproved remote hosts.
- Local targets are limited to loopback. A remote disposable database requires explicit opt-in, an exact normalized hostname and an exact post-connection server-address check.
- Existing database-name, low-user-count, schema, trigger-mode, lock-timeout, rollback, apply and reapply checks remain.

Limitation: the real two-session PostgreSQL runner was not executed because no explicitly authorised disposable database was supplied.

### N2 — reminder consistency

- Text-only edits now locate an existing pending reminder by owned task path and exact scheduled instant, so revision-suffixed keys created by postponement remain editable.
- Sent, failed, cancelled and sending rows remain immutable history.
- A schedule change fails the entire transaction with a retryable conflict while an old reminder is `sending`; it cannot claim that a new schedule is safe while an external delivery may already be in progress.
- Once that claim settles to `sent` or `failed`, a retry can atomically preserve history and create the replacement reminder.
- Disposable SQL cases cover revision-bound edits, duplicate prevention, claimed-delivery rejection and post-settlement retry.

Limitation: behavior is statically and synthetically verified; the database-backed cases remain unexecuted.

### N3 — cache reliability

- Refresh contexts now snapshot scoped task identities and state signatures in addition to the monotonic write sequence.
- New or changed direct/legacy writes that do not stamp the cache survive an older in-flight refresh.
- A malformed task response is rejected as invalid instead of being converted to an authoritative empty list.
- A legitimate empty array still removes rows that existed unchanged when the scoped refresh began.
- Goal, user and generation checks remain in force.

### N4 — timestamp correctness

- Equivalent timestamp representations are compared by parsed instant, not raw string, for repair detection and schedule-change decisions.
- Server clock observations reject cached responses (`Age > 5`), out-of-order response observations, extreme skew, fresh outliers and materially less-accurate replacements of a recent good sample.
- Trusted observations still expire after 30 minutes; local time is used thereafter.
- Existing due-check-in and quiet-period paths continue to use the trusted clock.

Limitation: browser-specific clock/header behavior was not exercised in a real browser.

### F1/F2 — bounded secret and personal-data screening

- Added database connection URL credential detection, quoted natural-language passphrases, value-before-label forms, fragmented labels and more confusable normalization.
- Added unlabelled and formatted Indian mobile candidates, personal-cue promotion, additional name/address/DOB formats and educational-context exclusions.
- Hard input/output limits are applied before normalization, decoding and regex scanning. Oversized records remain rejected, but unbounded tails are not scanned.
- Educational narratives, arithmetic and generic security explanations have explicit negative regressions.

Limitation: pattern screening is a release gate, not a proof that all secrets or personal information can be detected. Human privacy/security review remains required.

### F3 — consent and provenance

- Trust stores now have a bounded freshness window, explicit expiry, `software_verification_only` authority scope and `synthetic_only` data mode.
- Reviewer evidence has its own Ed25519 attestation and distinct reviewer key; consent, reviewer, protected-evaluation and registry keys must be four distinct authorities.
- Dataset registries must be complete, sequenced snapshots and carry an independent revoked-content set. Active prior datasets and new records are checked against revocations.
- Output explicitly states that signatures are software-verifiable, not organizational consent authority. Real-user export and training activation remain disabled.

External requirement: genuine organizational consent/reviewer authority, trusted operational time, key custody, revocation service and independent governance are not supplied by this code and remain prerequisites for real data.

### F4/F5 — protected evaluation and split integrity

- Protected manifests now include prompt lengths and both lexical and semantic signatures.
- Matching checks bounded prompt windows, catching protected prompts wrapped in benign instructions, and canonical semantic variants.
- Split grouping uses shared semantic normalization, bounded common-token candidate graphs and deterministic SimHash LSH candidates.
- Semantic grouping requires overlap as well as signature proximity, reducing unrelated over-grouping.
- A 650-record common-token synthetic test verifies that candidate generation remains below the safety cap and records its strategy in the manifest.

Limitations: semantic matching is deterministic heuristic protection, not an embedding/model-based semantic proof. The external protected corpus must still be governed independently, and much larger-scale performance requires dedicated profiling.

## Aggregate runner and the 2,956 / 2,968 discrepancy — corrected 4 December

Pass/fail now comes from each discovered child process's exit status and timeout. The application harness emits a JSON result with suite/assertion counts. The aggregate runner emits a structured per-process JSON result. Printed standalone assertion totals remain legacy descriptive metadata and are explicitly non-authoritative.

The prior explanation below was incorrect: the earlier tree already had 41 atomic checks. The 12-count variation came from `env-fail-closed.test.mjs` recursively scanning generated `dist/` HTML when `dist/` existed. It reported 153 assertions with `dist/` and 141 without it while passing both runs. The suite now excludes generated `dist/` from its source scan and emits a structured result with zero skipped assertions, so its count is stable. The frontend artifact has its own dedicated tests.

The 3,003 figure below is retained only as the historical result from that run. It must not be used to infer code changes from arithmetic alone; current counts are recorded in the Round 3 report.

The 83 files in `dist/` had a common 3 December 20:37 local modification time because the frontend packaging command rebuilt the explicit deployment artifact. That regeneration was omitted from the earlier report. Round 3 independently verifies source/artifact parity and reports any regeneration.

## Tests actually executed

- `atomic-follow-through.test.mjs`: **48/48 passed**. Static SQL contracts, pre-connection process isolation and Node VM application paths; no PostgreSQL.
- `marg-finetuning.test.mjs`: **208/208 passed**. Synthetic local records and cryptographic fixtures; no real data/provider/training.
- `scripts/run-marg-tests.cjs`: **73 suites / 1,630 assertions passed**. Node VM harness; not a real browser.
- `scripts/run-all-local-tests.cjs`: **114 suites / 3,003 legacy-reported assertions passed**; all **41/41** discovered standalone test files executed. Structured result authority is child exit/timeout.
- JavaScript syntax checks passed for `marg-app.js`, the dataset builder and aggregate runner.

## External verification still required

1. Execute the migration runner only against an explicitly authorised disposable PostgreSQL database and preserve its logs.
2. Exercise reminder claim/reschedule behavior with the real queue worker and its lease semantics.
3. Verify timestamp/header behavior in supported browsers and behind the deployed proxy/CDN.
4. Obtain independent security/privacy review of screening and organizational consent controls before any real-data dataset work.
5. Validate protected-set integrity against an independently held corpus and profile split grouping at intended production scale.
