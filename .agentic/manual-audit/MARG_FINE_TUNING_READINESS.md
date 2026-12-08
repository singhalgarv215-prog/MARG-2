# MARG Fine-Tuning Readiness

Status: **offline synthetic preparation only; real-data export and training blocked**.

Fine-tuning is dormant and disconnected from MARG chat, providers and production. It is not a substitute for memory, retrieval, current facts, tools, safety policy or authorization.

## Offline builder contract

`scripts/build-marg-finetuning-dataset.cjs` requires synthetic/provider-neutral JSONL records; fresh Ed25519-signed version-3 consent/reviewer, protected-evaluation and dataset-registry manifests; a versioned trust store with distinct consent, protected-evaluation and registry signing roles; a build cutoff exactly equal to all signed snapshots; and a new or empty owner-only output directory. Active keys must be within their validity window and not revoked.

Synthetic-only example:

```text
node scripts/build-marg-finetuning-dataset.cjs \
  --input synthetic-records.jsonl \
  --consent-manifest synthetic-consent-v3.json \
  --protected-manifest synthetic-protected-v3.json \
  --dataset-registry synthetic-dataset-registry-v3.json \
  --trusted-manifest-keys /secure/operator/trusted-manifest-keys.json \
  --build-cutoff 2026-12-02T10:00:00.000Z \
  --output-dir /private/tmp/marg-synthetic-dataset
```

The trusted-key file must not be part of the dataset or repository. Its lifetime may not exceed seven days, and a build also requires a fresh observation within 24 hours. The repository has no genuine issuer keys. Synthetic tests use ephemeral keys and do not establish real consent.

The trust store, current time, dataset registry and key custody are all supplied by the operator. Signatures therefore demonstrate software integrity only. They do not prove that the signer has organizational consent/reviewer authority or that the registry contains every previously generated dataset. Registry completeness, trusted time and key custody remain external, unverified controls. The output manifest states these limits explicitly.

## Provenance and screening

Each record needs owned/training-licensed rights, `contains_personal_data:false`, a source from the explicit synthetic allowlist (`synthetic_*` or `internal_curated`), a stable curated `group_id`, and consent/review provenance bound to `source_record_id` and exact canonical `content_hash`. A source such as `production_chat_export` is rejected regardless of labels or signatures. Missing, expired, revoked, withdrawn, mismatched, stale or unauthenticated evidence fails closed. If any authority entry revokes a content hash, a duplicate with another reference cannot preserve it. The signed registry tracks active/withdrawn prior dataset memberships; a newly revoked record in an active prior dataset blocks a rebuild until that dataset is withdrawn.

The builder rejects whole records and emits only hashed references plus reason codes. Human review of every record is required for any non-synthetic data, and the pipeline still refuses real-user export and training activation. `marg-finetuning.test.mjs` enforces all three conditions against the generated manifest. Unicode/confusable/zero-width obfuscation, structured fields, natural-language password/passphrase/code/PIN/OTP disclosures, credentials in connection URLs, fragmented common token families, selected percent/hex/base64 encodings and established secret families are checked.

Credential and PII screening is pattern based and measured at roughly 60–70% recall on phrasings its authors had not seen. It is a first filter only.

The manifest names four fixture or external measurements without presenting them as general accuracy estimates:

- `credentialAuthorFixture` is author-written development material the detector was fixed against: 30/30 positive cases detected and 0/30 false positives. This is a regression result, not general accuracy.
- `reviewerRound4` contains reviewer examples that were incorporated and fixed against as permanent regression tests: 40/40 positives and 0/30 false positives. They pass by construction and are not held out.
- `authorFixtureRound5Contaminated` keeps the SHA-256-frozen fixture (`5f35eddc9590ebd89dbbf93ef88794e88095ee4421357d3aec35fab36c4effb2`) and its 28/40 detections (70%) with 0/30 false positives. However, the detector contained cue words matching fixture lines. The result is contaminated and is only an upper bound, not a clean single run or independent estimate.
- `unseenReviewerMeasurement` records the reviewer-measured 24/40 credential recall (60%) and 0/30 false positives on 40 positives and 30 negatives the authors had not seen. It is one reviewer-written measurement; those sentences are not stored in this repository.

These small measurements are not production estimates or proof of general detection. Unseen PII variants also remain missable by the bounded patterns; known examples include differently worded panic-attack, age-and-city, and named-address disclosures. This is a known limitation, not a phrase-by-phrase tuning target. Human review remains required.

PII screening runs across the complete accepted 20,000-character input boundary. Indian mobile and landline formats, spaced/worded phone candidates, Aadhaar VID, banking/UPI/passport identifiers and other PII families are covered, while unlabelled ambiguous identifiers fail to review. First-person health/medication disclosures are rejected; named/related third-party health, named-person addresses and age-plus-city quasi-identifiers are routed to review. Birth dates are treated as personal when first-person/possessive wording or an explicit DOB/date-of-birth label is present; an anonymous lower-case `born on ... in Place` form is sent to review. Named historical/public-figure biography forms and explicitly educational health passages are left clear. These attribution rules are heuristic and cannot establish whether an arbitrary named person is public or whether every health mention is personal. Legitimate security education, historical biography dates, math operators, scores, measurements and short A/B answers are preserved. These controls are defense in depth, not proof that every obfuscation, secret or personal datum can be detected.

## Protected evaluation and splitting

The signed protected manifest must include record identifiers, exact input/content hashes, prompt-only approximate signatures, matcher version, record count and a signed corpus digest; ID-only or internally inconsistent inventories are invalid. Mathematical operators remain meaningful. The protected test set stays external: no test content or answer key is written into train/development output or used for optimization.

Train/development assignment is a stable hash of a connected relationship component. Grouping is heuristic: same-prompt, same-source and indexed lexical/SimHash near-duplicate relations are checked, but unmeasured distant paraphrases can still be missed. Common boilerplate is excluded from union decisions so it cannot transitively merge unrelated templated records; distinctive shared numbers and normalized terms recover measured near-duplicate pairs. Number words, selected units and a bounded verb/noun synonym table are normalized. The detector grouped 20/20 pairs on the author-written Round 5 corpus it was fixed against, with 0/20 author-written unrelated controls falsely merged. A reviewer-written set measured 10/12 unseen pairs grouped (83%). The retained 40/40 Round 4 templated result is also a fixed-against regression fixture. One-word or one-number template variants are grouped by design. These measurements are not independent semantic-retrieval guarantees. Newly discovered cross-group relationships are merged and assigned as one component rather than discarded; the component cannot cross splits. Contradictory answers to the same canonical prompt are still quarantined. Candidate generation is capped and recorded. For meaningful datasets (20+ examples), an empty development set or a leakage group above 75% blocks output and is recorded in the manifest. The dated remediation report records current 650/3,000/10,000-record timings; those synthetic figures are not capacity guarantees.

Protected-prompt matching includes typo-oriented lexical and bounded deterministic semantic signatures. The Round 5 phrase `Give a shielded standalone question.` is now caught against `Protected independent prompt.`, while the unrelated photosynthesis control remains clear. This does not make the matcher a general semantic-equivalence proof: unmeasured distant paraphrases may still evade the bounded synonym table and signatures. That heuristic limitation is explicit in the manifest. An independently held corpus and independent custodian remain mandatory before any optimization claim.

Outputs are atomically staged, directory mode `0700`, file mode `0600`, and include train/development JSONL, reason-only rejections and an auditable manifest. No local `test.jsonl` is produced because the independent test set remains outside this repository.

## Verification and blockers

```text
node marg-finetuning.test.mjs
node scripts/run-all-local-tests.cjs
```

Test counts in older reports are historical snapshots and must not be treated as current. See the latest dated remediation report for executed counts. No live provider, network, user data, upload or training is used by these local tests.

External blockers: a genuine consent/reviewer signing authority and revocation provider; an independent protected-set custodian; approved provider/retention/age/contract terms; DLP/privacy/security and human adjudication; withdrawal/rebuild and incident-response operations; and evidence that fine-tuning beats prompting/orchestration on protected evaluation.

Until independently approved and verified, real-data eligibility is **NO** and training eligibility is **NO**.
