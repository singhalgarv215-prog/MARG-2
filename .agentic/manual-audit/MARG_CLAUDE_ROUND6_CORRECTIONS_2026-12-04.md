# MARG Claude Round 6 Corrections — 4 December 2026

## Scope

This was a local honesty and cleanup pass in `marg-local-integration` at baseline HEAD `e872e7296784b883a7608d388281c596d9e579ea`. It did not add credential, PII, health, age or address phrase-specific patterns. No SQL, database runner, real conversation, provider, staging, production, training, deployment, commit, push, merge or reset was used.

Evidence labels:

- **Behavioural:** executed local code with synthetic fixtures.
- **Mocked:** exercised application paths without live infrastructure.
- **Static:** inspected source, manifest fields or artifacts.
- **Unverified:** externally reported evidence unavailable as repository fixtures, or excluded live infrastructure.

## Files changed

- `scripts/build-marg-finetuning-dataset.cjs`
- `marg-finetuning.test.mjs`
- `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md`
- `.agentic/manual-audit/MARG_CLAUDE_ROUND5_CORRECTIONS_2026-12-04.md`
- `.agentic/manual-audit/MARG_CLAUDE_ROUND6_CORRECTIONS_2026-12-04.md`

The frozen fixture bytes were not changed. SQL migrations, `marg-app.js` and `dist/` were not changed.

## Item 1 — Fixture-shaped cue words

### Changed

- `scripts/build-marg-finetuning-dataset.cjs:280-290` removes the object-noun code alternation and introduces `NUMERIC_CODE_CUE`, containing only `code`, `passcode`, `access code` and `unlock code` forms.
- `scripts/build-marg-finetuning-dataset.cjs:312-320` detects a generic code cue, up to three ordinary intervening words, a disclosure connector and a 4–12 digit value. Postal-PIN context remains excluded.
- `marg-finetuning.test.mjs:31-45` statically rejects `tablet`, `gate`, `phone`, `locker`, `door`, `router` and `wifi` inside inspected cue constants. The existing Wi-Fi key/password credential type is explicitly allowed and removed before that check.

### Proving test

- **Static:** the new guard failed before implementation because `NUMERIC_CODE_CUE` was absent and fixture-shaped object nouns remained.
- **Behavioural:** after implementation, `reviewerRound4` remained 40/40 with 0/30 false positives, and the author development fixture remained 30/30 with 0/30 false positives.
- **Behavioural:** the contaminated Round 5 fixture remained 28/40 with 0/30 false positives. No post-result tuning was performed to change this number.

## Item 2 — Corrected contaminated-fixture claim

### Changed

- `scripts/build-marg-finetuning-dataset.cjs:929-941` renames the manifest field to `authorFixtureRound5Contaminated`, preserves SHA-256 `5f35eddc9590ebd89dbbf93ef88794e88095ee4421357d3aec35fab36c4effb2`, marks the result `contaminated:true` and `upperBound:true`, and records 28/40 as a 70% upper bound.
- The same manifest block records `unseenReviewerMeasurement`: reviewer-measured 24/40 credential detections (60%) and 0/30 false positives on 40 positives and 30 negatives the authors had not seen. Those 70 reviewer sentences were not supplied as repository fixtures.
- `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md:34-43` and `.agentic/manual-audit/MARG_CLAUDE_ROUND5_CORRECTIONS_2026-12-04.md:41-47` correct the earlier clean-single-run wording.
- `marg-finetuning.test.mjs:344-377` binds the contaminated fixture SHA/result, external measurement metadata, required warning and authority limits.

### Proving test

- **Behavioural:** generated manifests contain the renamed contaminated field, exact SHA, 28/40 upper-bound result, and 24/40 external reviewer metadata.
- **Static:** both documents now state that cue-word overlap contaminated the author fixture.
- **Unverified:** the 24/40 and 0/30 figures are an external reviewer measurement; their sentences are not present, so this repository cannot independently rerun it.

## Item 3 — Relabelled recall and grouping evidence

### Changed

- `scripts/build-marg-finetuning-dataset.cjs:927` labels 20/20 and 40/40 as author-written fixed-against fixtures, records the external reviewer measurement of 10/12 unseen pairs grouped (83%), and states that one-word or one-number template variants are grouped by design.
- `scripts/build-marg-finetuning-dataset.cjs:930-935` includes the exact warning: “Credential and PII screening is pattern based and measured at roughly 60–70% recall on phrasings its authors had not seen. It is a first filter only.”
- `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md:34-51` and the corrected Round 5 report distinguish fixed-against regressions from unseen reviewer measurements and document known unseen PII misses without adding phrase patterns.
- `marg-finetuning.test.mjs:378-382` checks grouping provenance fields; `marg-finetuning.test.mjs:829-831` labels the executed 20-pair corpus as author-written and fixed against.

### Proving test

- **Behavioural:** the local author-written regression remains 20/20 grouped with 0/20 author-written control merges.
- **Static:** the manifest records 10/12 reviewer-written unseen grouping and template-variant design.
- **Unverified:** the reviewer’s 12 pairs are not stored here, so 10/12 is not independently rerunnable in this repository.

## Item 4 — Explicit human and authority gates

### Changed

- `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md:26-34` explicitly states that trust store, registry, clock and key custody are operator supplied; signatures do not establish organizational consent/reviewer authority; registry completeness is unverified; every non-synthetic record requires human review; real-user export and training remain disabled.
- `scripts/build-marg-finetuning-dataset.cjs:928-941` exposes those boundaries as manifest fields.
- `marg-finetuning.test.mjs:373-377` enforces every required gate.

### Proving test

- **Behavioural:** generated manifests require review of every non-synthetic record, keep `realUserExportEnabled:false` and `trainingEnabled:false`, mark all four operator-supplied controls, and keep organizational authority and registry completeness false.
- **Unverified:** real consent authority, trusted time, registry completeness and key custody remain operational controls external to this software.

## Item 5 — Final verification

### Focused result

- **Behavioural:** `marg-finetuning.test.mjs` passed 427/427 checks.

### Full aggregate with working-tree `dist/`

- **Behavioural + mocked:** 114 suites passed; 3,216 legacy-reported assertions; 41/41 standalone test files executed; 0 skipped.

### Full aggregate in scratch copy with `dist/` omitted and `.git` retained

- **Behavioural + mocked:** 114 suites passed; 3,216 legacy-reported assertions; 41/41 standalone test files executed; 0 skipped.

The aggregate runner explicitly marks child exit/timeout as its pass authority and its legacy assertion count as non-authoritative. Database-backed SQL and a real browser were not executed.

### Integrity checks

- **Static:** `git diff --check` passed.
- **Static parser check:** `node --check` passed for changed `.cjs` and `.mjs` files.
- **Static:** `git status --short -- dist` was empty. `dist/` was not regenerated.
- **Static:** no SQL migration was edited.
- **Unverified:** no production, staging, provider, real dataset, real authority or live browser behavior was tested.

This does not make the pipeline safe for real data.
