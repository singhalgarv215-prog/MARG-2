# MARG Claude Round 5 Corrections — 4 December 2026

## Scope and evidence rules

This report covers the final local Round 5 corrections in `marg-local-integration` at baseline HEAD `e872e7296784b883a7608d388281c596d9e579ea`. It does not claim production readiness or safety for real data.

Evidence labels used below:

- **Behavioural:** executed local JavaScript code through the public or exported code path under test.
- **Mocked:** exercised an application path with local mocks or synthetic fixtures rather than live infrastructure.
- **Static:** source, manifest, configuration or artifact inspection only.
- **Unverified:** requires infrastructure, authority, data or execution excluded by this task.

No database, SQL runner, provider, staging or production service was accessed. No training run, real-conversation export, deployment, commit, push, merge or reset occurred.

## Files changed in Round 5

- `scripts/build-marg-finetuning-dataset.cjs`: credential recognition, PII screening, semantic normalization/grouping, protected-prompt matching and manifest evidence.
- `marg-finetuning.test.mjs`: permanent reviewer, frozen-author, PII, protected-prompt, paraphrase/control and timing regressions.
- `.agentic/manual-audit/fixtures/marg-round5-author-frozen.json`: frozen 40-positive/30-negative credential fixture.
- `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md`: corrected limitations and evidence wording.
- `.agentic/manual-audit/MARG_CLAUDE_ROUND5_CORRECTIONS_2026-12-04.md`: this report.

No SQL migration and no allowlisted frontend application source changed in Round 5. `dist/` was therefore not regenerated or modified.

## Item 1 — Credential fixture integrity and detection

### Reproduced

**Behavioural.** The newly added `reviewerRound4` fixture initially detected 28 of 40 positive examples and produced 0 false positives on 30 negatives. The independent report cited 29/40 from its own execution; the exact local regression fixture in this worktree reproduced 28/40 before the fix. The failing assertion was recorded before implementation.

### Changed

- `scripts/build-marg-finetuning-dataset.cjs:280-338` recognizes bounded credential cue families and uses a general, object-independent code rule while retaining postal-PIN and educational exclusions.
- `scripts/build-marg-finetuning-dataset.cjs:920-940` replaces the misleading held-out claim with fixture provenance, records `reviewerRound4` as passing by construction, identifies the contaminated Round 5 fixture, and keeps human review mandatory with export/training disabled.
- `marg-finetuning.test.mjs:35-77` permanently covers the reviewer’s 40 positives and 30 negatives.
- `marg-finetuning.test.mjs:329-351` binds the frozen fixture to its SHA and measured result.

### Proving tests and results

- **Behavioural:** `reviewerRound4`: 40/40 positives detected and 0/30 false positives on a fixture the detector was fixed against; this is not general accuracy.
- **Behavioural:** retained author development fixture: 30/30 positives detected and 0/30 false positives on a fixture the detector was fixed against.
- **Behavioural:** `authorFixtureRound5Contaminated`: 28/40 positives detected (70% upper bound) and 0/30 false positives. Detector cue words matched fixture lines, so this is not a clean single-run result.
- **Static + behavioural integrity:** raw-file SHA-256 is `5f35eddc9590ebd89dbbf93ef88794e88095ee4421357d3aec35fab36c4effb2`; the test checks the exact bytes and counts, but the frozen bytes do not remove detector/fixture contamination.
- **Unverified external measurement:** the independent reviewer measured 24/40 credential detections (60%) and 0/30 false positives on unseen reviewer-written phrases. Those cases are not stored in this repository.

Credential and PII screening is pattern based and measured at roughly 60–70% recall on phrasings its authors had not seen. It is a first filter only.

## Item 2 — Mentoring-conversation PII gaps

### Reproduced

**Behavioural.** Before the fix, `Priya Sharma lives at 14 Lake View Apartments, Powai` returned `clear`. The new regression stopped on that first mismatch.

### Changed

- `scripts/build-marg-finetuning-dataset.cjs:400-443` adds bounded handling for labelled/formatted Indian phone numbers, Aadhaar VID, named-person addresses, first-person health/medication disclosures, named/related third-party health disclosures, and age-plus-city quasi-identifiers.
- First-person health/medication and explicit phone/VID values are `reject` because they are definite sensitive data.
- Named-person addresses, third-party health and age-plus-city are `review_required` because attribution/sensitivity is plausible but requires human judgment.
- Educational arithmetic, historical biography, public health explanation and passage controls remain `clear`.
- `marg-finetuning.test.mjs:401-421` asserts every requested example and control with its exact expected state.

### Proving tests and results

**Behavioural.** All 4 review cases returned `review_required`, all 8 definite sensitive cases returned `reject`, and all 8 controls returned `clear`. Existing full-20,000-character scans and hostile-input timing tests also passed. This is pattern-based screening, not proof that all sensitive information or obfuscation is detectable.

## Item 3 — Unseen paraphrase grouping

### Reproduced

**Behavioural.** The first 20-pair corpus grouped 5/20 paraphrase pairs (25%) and falsely merged 0/20 unrelated pairs. An intermediate implementation grouped 16/20 with 0 false merges.

### Changed

- `scripts/build-marg-finetuning-dataset.cjs:126-193` extends bounded semantic normalization, including number-word normalization and a small synonym table.
- `scripts/build-marg-finetuning-dataset.cjs:735-784` combines lexical/semantic signals with strong distinctive-token/number containment rather than lowering the global threshold.
- `scripts/build-marg-finetuning-dataset.cjs:916` records measured fixture results and explicitly keeps grouping heuristic.
- `marg-finetuning.test.mjs:758-806` adds 20 author-written paraphrase pairs and 20 author-written unrelated controls that the detector was then fixed against, and preserves append stability.

### Proving tests and results

- **Behavioural:** 20/20 paraphrase pairs grouped on the author-written fixture the detector was fixed against; this is not general accuracy.
- **Behavioural:** 0/20 unrelated author-written controls merged on the fixture the detector was fixed against.
- **Unverified external measurement:** a reviewer-written set grouped 10/12 unseen pairs (83%); those cases are not stored in this repository.
- **Behavioural:** retained Round 4 author-written templated corpus grouped 40/40 near-duplicate pairs after being fixed against; development share was 115/650 = 17.6923%, within the 10–40% gate. One-word or one-number template variants are grouped by design.
- **Behavioural:** adding 50 records flipped 0 of 200 existing assignments.
- **Behavioural timing on this Mac:** 650 records in 2,341.9 ms; 3,000 in 12,407.6 ms; 10,000 in 38,033.5 ms. All completed under the existing 60-second test timeout.

These rates describe the named synthetic fixtures only. They do not establish general semantic duplicate-detection accuracy.

## Item 4 — Protected distant paraphrase

### Reproduced

**Behavioural.** Before the semantic correction, `Give a shielded standalone question.` was accepted against `Protected independent prompt.` and the manifest reported `distant paraphrase not detected`.

### Changed

- `scripts/build-marg-finetuning-dataset.cjs:130-142` maps the bounded `shielded/protected`, `standalone/independent` and `question/prompt` concepts used by both grouping and protected matching.
- `scripts/build-marg-finetuning-dataset.cjs:596-614` applies semantic signatures and bounded prompt windows.
- The manifest now states the honest broader limitation: semantic matching is heuristic and unmeasured distant paraphrases can still be missed.
- `marg-finetuning.test.mjs:623-635` checks the exact distant case and an unrelated photosynthesis control.

### Proving tests and results

**Behavioural.** The exact Round 5 distant paraphrase is rejected as `protected_evaluation_match`; the photosynthesis control remains accepted. This does not prove integrity against arbitrary semantic or contextual variants.

## Item 5 — Manifest and readiness honesty

### Reproduced

**Static.** The former wording treated an author-written fixture as held out and overstated what software signatures and heuristic screening establish.

### Changed

- `scripts/build-marg-finetuning-dataset.cjs:911-928` now records fixture provenance, exact measured rates, heuristic limitations, mandatory review and disabled real-user export/training.
- `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md:26-46` states that trust store, registry, time and key custody are operator supplied; organizational consent/reviewer authority and registry completeness are unverified; screening is pattern based; every non-synthetic record requires human review; grouping/protected matching remain heuristic.

### Proving tests and results

- **Behavioural:** tests inspect the produced manifest fields and exact fixture numbers.
- **Static:** documentation and source were inspected for the required limitation statements.
- **Unverified:** genuine authority, trusted time, registry completeness and key custody are operational controls outside this repository.

## Item 6 — Final verification

### Focused suite

**Behavioural:** `marg-finetuning.test.mjs` passed 405/405 checks. This includes retained Round 3/Round 4 coverage and all Round 5 regressions.

### Aggregate with the working-tree `dist/`

**Behavioural + mocked:** `scripts/run-all-local-tests.cjs` passed 114 suites and reported 3,194 legacy assertions, with 41/41 standalone test files executed and 0 skipped. The structured runner marks child exit status and timeout as the pass authority; the printed assertion total is explicitly non-authoritative legacy reporting.

### Aggregate in a scratch copy with `dist/` omitted

**Behavioural + mocked:** the same runner passed 114 suites and reported 3,194 legacy assertions, with 41/41 standalone files executed and 0 skipped. The scratch copy retained the Git metadata required by the Worker security tests while omitting only `dist/`. Results matched the ordinary worktree run.

An earlier scratch attempt also omitted Git metadata and was invalid because `worker-security.test.mjs` intentionally calls `git show`; it was discarded as a test-environment error and is not counted as an application failure or pass.

### Artifact and syntax integrity

- **Static + behavioural:** `frontend-artifact.test.mjs` passed 11 checks in both aggregates.
- **Static:** no allowlisted frontend application source changed in Round 5, so `dist/` was not regenerated; `git status --short -- dist` is empty.
- **Static:** `git diff --check` passed.
- **Static parser checks:** `node --check` passed for both changed JavaScript-family files: `scripts/build-marg-finetuning-dataset.cjs` and `marg-finetuning.test.mjs`.
- **Static + behavioural integrity:** the frozen fixture parses as JSON and its SHA/counts match the test.
- **Static:** no SQL migration was edited because no Round 5 test identified an SQL defect.
- **Unverified:** database-backed SQL was not executed, as required.
- **Unverified:** no real browser was run; the application harness uses Node VM simulations.

## Remaining limitations

- Credential and PII detection remains pattern based. The independent reviewer measured 60% credential recall on one unseen set; the contaminated author fixture's 70% is only an upper bound. Unseen credential and PII wording can still pass undetected.
- Semantic grouping and protected-prompt matching are heuristics. The measured synthetic fixtures do not establish broad semantic recall or a safe false-positive rate on real data.
- The repository cannot establish legal consent, organizational reviewer authority, independent protected-set custody, registry completeness, trusted time or signing-key custody.
- Real-user export and training remain disabled. Every non-synthetic record would require human review even after governance approval.

## What this does not prove

This local pass does not prove:

1. Real PostgreSQL migration, rollback, trigger-mode or concurrent-claim behaviour.
2. Behaviour in a rehearsal against the real delivery Worker.
3. Real-browser or proxy `Date` and `Age` behaviour.
4. Genuine consent/reviewer authority, trusted time or signing-key custody.
5. Integrity against an independently held protected corpus.
6. Independent security and privacy review on lawfully held data.
7. Production readiness or safety for real data.
