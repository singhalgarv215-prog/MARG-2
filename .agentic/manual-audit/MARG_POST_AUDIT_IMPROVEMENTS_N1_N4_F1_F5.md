# MARG Post-Audit Improvements — N1–N4 and F1–F5

Date: 2026-12-03  
Workspace: `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
Branch: `marg-local-integration`  
Baseline HEAD: `e872e7296784b883a7608d388281c596d9e579ea`

## Verdict

The requested local corrections are implemented and the complete offline aggregate passes. This is not production-readiness evidence: no disposable PostgreSQL integration run, real notification sender, real browser matrix, provider, staging or production system was used.

## Resolution matrix

| Area | Implemented correction | Local evidence | Remaining external evidence |
|---|---|---|---|
| N1 migration runner | Requires exact destructive-test confirmation and database name; blocks Supabase/known project refs; validates connected DB, local or explicitly allowlisted host, low user count and initial trigger mode; verifies timeout rollback, apply trigger restoration, rollback schema absence and reapply trigger restoration | Static runner assertions and shell syntax | Run against an authorised disposable PostgreSQL database only |
| N2 reminder rescheduling | Schedule changes receive revision-bound dedupe keys; sent/sending rows remain immutable; key collision with delivered history aborts the transaction; SQL fixtures cover postpone after sent and after claim | Actual JS payload execution plus SQL contract/fixture inspection | Real queue claimant/sender and disposable PostgreSQL RPC execution |
| N3 cache consistency | Successful scoped refresh prunes absent stale rows; local writes newer than GET start survive; owner/goal filtering and refresh generation prevent late Goal A responses entering Goal B; version monotonicity remains | Actual extracted application cache functions executed in Node VM | Real multi-tab browser plus live REST timing |
| N4 timestamps | Bounded Supabase `Date` offset supplies fresh trusted time; extreme/slow/invalid observations fail closed; writes/due selection use trusted time; invalid, mismatched or far-future check-ins receive a visible repair state | Clock helper and actual cache sanitizer execution | Safari/iOS and real server-header verification |
| F1 secrets | Added bounded confusable normalization, natural-language credential disclosures, encoded credential checks and fragmented-token coverage; removed blanket rejection of ordinary 40-character strings | Positive adversarial and educational negative fixtures | Maintained DLP and human privacy/security review |
| F2 PII | Restored common Indian phone formats; added passport, UPI/banking and structured fields; tightened named-person detection and preserved phone-shaped arithmetic | Positive identifier and false-positive regression fixtures | Human review for ambiguous real-world cases |
| F3 provenance | Versioned trust store with signer roles, status, validity and revocation; system-time enforcement; distinct signing authorities; signed prior-dataset registry and withdrawal requirement | Signature, role, expiry, revocation, trusted-time and prior-dataset tests | Real issuer/revocation authorities and operational rebuild process |
| F4 protected evaluation | Signed corpus digest binds the complete inventory and matcher version; prompt-only matching prevents answer mutation bypass; reporting describes checks actually enforced | Inventory tamper, transformed match and operator-sensitive negative tests | Independently held protected corpus and custodian |
| F5 split integrity | Indexed/capped candidate generation; lexical/SimHash relations merge into deterministic connected components; components never cross splits; exact-prompt conflicts remain quarantined | Paraphrase merge, scale-bound, stability and conflict tests | Large independently reviewed corpus validation |
| Aggregate coverage | Discovers every root `*.test.mjs` and `scripts/*.test.cjs`; per-file timeout, exit status, TAP fail count and machine-readable totals are enforced | 41 standalone files discovered and executed | Disposable DB and real browsers remain separate by design |

## Files changed for this remediation

- `marg-app.js`
- `supabase/migrations/20261130000200_atomic_follow_through.sql`
- `supabase/tests/atomic_follow_through_post_audit.sql`
- `supabase/tests/run_atomic_follow_through_postgres.sh`
- `atomic-follow-through.test.mjs`
- `scripts/build-marg-finetuning-dataset.cjs`
- `marg-finetuning.test.mjs`
- `batch2.test.mjs`
- `daily-practice.test.mjs`
- `scripts/run-all-local-tests.cjs`
- `.agentic/manual-audit/MARG_BATCH2_N1_N4_REMEDIATION.md`
- `.agentic/manual-audit/MARG_FINE_TUNING_READINESS.md`
- `.agentic/manual-audit/MARG_FINE_TUNING_SECURITY_REMEDIATION_F1_F5.md`
- `.agentic/manual-audit/MARG_POST_AUDIT_IMPROVEMENTS_N1_N4_F1_F5.md`

The two Worker-facing test fixtures were updated only to supply the now-required explicit local-development authentication environment; no Worker behavior was weakened.

## Verification

- JavaScript syntax: passed for changed application/builder/test runner files.
- Shell syntax: `supabase/tests/run_atomic_follow_through_postgres.sh` passed `bash -n`.
- `marg-finetuning.test.mjs`: **180/180**.
- `atomic-follow-through.test.mjs`: **41/41**.
- `batch2.test.mjs`: **20/20**.
- `daily-practice.test.mjs`: **103/103**.
- `scripts/run-all-local-tests.cjs`: **114 suites / 2,968 assertions**, including **41/41 discovered standalone test files**.

All tests were local, deterministic, static or mocked. Worker failure diagnostics in the aggregate are intentional mocked paths, not live Gemini calls.

## Explicit limitations

1. The PostgreSQL runner was not executed because no authorised disposable database was provided. Production, staging and Supabase-hosted databases are explicitly rejected by the runner.
2. The SQL migration and fixture changes therefore have static contract evidence, not executed PostgreSQL evidence.
3. Notification delivery after claim remains dependent on an external sender not present in this repository.
4. Browser behavior was exercised through Node/VM harnesses, not Safari/iOS or a real browser.
5. Fine-tuning remains dormant. No real conversation export, protected-set content, provider upload or training run occurred.
6. Heuristic secret/PII and paraphrase detection reduce risk but cannot establish that real data is safe without independent review and maintained controls.

## Boundaries preserved

No production/staging access, provider call, database execution, migration application, deployment, commit, push, merge, reset, clean or `dist/` regeneration occurred. The separate original checkout was not accessed or modified.
