# MARG Fine-Tuning Dataset Security Remediation — F1–F5

Date: 2026-12-02  
Scope: local, offline synthetic-data preparation only  
Verdict: all locally actionable F1–F5 findings are remediated; **real-data export and training remain blocked**.

## Remediation matrix

| Finding | Root cause | Local correction | Evidence |
|---|---|---|---|
| F1 secrets | Narrow regex-only scanning; no Unicode/structured inspection | NFKC, confusable and zero-width normalization; recursive JSON-key inspection; natural-language disclosure checks; selected percent/hex/base64 decoding; established token/key and fragmented credential patterns; bounded reason-only rejection | Synthetic adversarial cases for natural-language passwords, JSON passwords, AWS, Stripe, Slack, npm, JWT/bearer, encoded credentials, private keys and obfuscation; educational and bare-string negatives retained |
| F2 personal/sensitive data | Relied on flags and incomplete flat-text patterns | Structured inspection; Indian phone/PAN/Aadhaar, passport, UPI/bank, email, address, DOB, named-context and health gates; uncertain identifiers require review; numeric/math context reduces false positives | `+91 98765 43210`, `+91-98765-43210`, formatted/obfuscated positives and banking identifiers rejected; dates, scores, phone-shaped arithmetic, measurements and A/B answers retained |
| F3 consent/review | Keys lacked lifecycle/role separation and prior generated datasets were not tracked | Version-3 Ed25519 manifests plus a signed dataset registry; distinct signer roles; active/not-before/expiry/revocation checks against system time; exact snapshots; prior active membership blocks newly revoked content until withdrawal | Signature tamper, role reuse, key expiry/revocation, forbidden time override, stale cutoff, registry tamper, active-dataset revocation and withdrawal/rebuild tests |
| F4 protected evaluation | IDs were sufficient; inventory integrity and paraphrase resistance were incomplete | Signed corpus digest binds count, matcher version and all identifier/hash/signature arrays; exact input/content and prompt-only SimHash matching are reported separately; external test data never enters output | ID-only/inconsistent inventories rejected; answer changes cannot bypass prompt matching; normalized and lightly transformed matches rejected; operator-sensitive negatives retained |
| F5 splits | Pairwise comparison did not scale and cross-group relationships discarded otherwise valid records | Indexed candidate generation with an enforced cap; connected group components merge discovered relationships and receive one deterministic split; exact-prompt answer conflicts remain quarantined; external protected test is never optimized on | Stable expansion, shared source, lexical paraphrase merge, contradictory answer, candidate-count scale and no-crossing assertions |

## Manifest trust contract

Consent/review, protected-evaluation and dataset-registry manifests are version 3 and must carry Ed25519 signatures from three different trusted keys with separate roles. The trust store records key status, validity bounds and optional revocation. The build cutoff must exactly equal each signed `snapshot_at`; tests may inject time only behind an explicit synthetic-test switch. Dataset memberships and withdrawal state are signed so a previously generated active dataset cannot silently retain newly revoked material.

This is an interface, not a real authority. The repository has no genuine consent issuer, live revocation service or protected-set signing authority. Synthetic tests generate ephemeral keys only to test verification. Real conversation export, real-data dataset creation, upload and training therefore remain blocked; unsigned manifests are intentionally unusable.

## Protected test and split policy

Train/development assignment uses stable connected components. If a discovered source/prompt/paraphrase relationship joins curated groups, those records are merged into one component and assigned together; they are not discarded and cannot straddle train/development. Identical prompts with different reviewed answers are rejected as `contradictory_prompt_responses`.

The test set is represented only by the signed external protected manifest. Its content/answer key are not written to train/development output, and membership is not used for split optimization. Prompt-only SimHash uses an approximate 0.80 threshold (at most twelve different bits in 64), and the signed manifest declares the matcher version. It can still have false positives/negatives; exact, normalized and approximate checks remain distinguishable.

## Verification

```text
node marg-finetuning.test.mjs
node scripts/run-all-local-tests.cjs
```

The focused suite reports **180/180** synthetic assertions. The aggregate runner reports **114 suites / 2,968 assertions**, including all 41 discovered standalone test files. No provider, real data, network, training job or deployment is used.

## Residual risks

Pattern/structured screening cannot prove absence of secrets or PII. SimHash is not semantic adjudication. Human privacy/security review and maintained DLP remain necessary. A genuine trusted authority, withdrawal/rebuild service, protected answer-key custodian and approved provider contract do not exist locally. These are external release blockers, not locally faked successes.
