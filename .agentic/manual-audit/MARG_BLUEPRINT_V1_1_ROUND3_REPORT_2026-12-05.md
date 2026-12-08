# MARG Blueprint v1.1 — Round 3 report

Date: 5 December 2026  
Workspace: `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
Branch: `marg-local-integration`  
Baseline HEAD: `e872e7296784b883a7608d388281c596d9e579ea`

## Verdict

The four specified Round 2 gaps are closed in the local working tree. This is a local behavioural/security-test result, not a production-readiness claim. No SQL, migration, provider, staging, production or real conversation was used.

## Item 1 — real telemetry call sites

### Implementation and evidence

- `marg-app.js:8317-8419` retains the actual `fetchWithTimeout` recorder and its single-record guard.
- `marg-app.js:2439` records the actual `context_selected` call after memory and knowledge selection.
- `marg-app.js:11072` records the actual `follow_through_completed` call only after outcome persistence/review succeeds.
- `marg-app.js:8426-8495` adds `runRound3TelemetryCallSiteTests`, executed by the existing Node VM application harness. It drives a successful Worker send, mocked timeout, adult-gate block, selected memory/knowledge, and completed follow-through action. It also proves the client obtains, attaches and refreshes its signed adult assertion.
- `marg-observability.js:1-37` no longer exports the unused `trackModelCall` helper. Its helper-only test was removed from `round2-observability-verifier.test.mjs`; the real app call-site suite replaces it.

### Test-first proof

The existing source already contained the three call sites, so an honest pre-fix product failure did not exist to reproduce. Instead, each new permanent test was run against a scratch mutation that removed its real call site. All three mutations produced an application-harness assertion failure. Restored source passes 6/6 application-path checks.

### Mutation result

- `R3-client-model-call-recorder`: killed.
- `R3-context-selected-call-site`: killed.
- `R3-follow-through-completed-call-site`: killed.

Evidence label: **behavioural, mocked Node VM application path**. No real provider or production telemetry sink was used.

Blocked: nothing locally. Production event delivery/retention remains unverified.

## Item 2 — adult assertion bound to caller

### Implementation and evidence

- `cloudflare-worker.js:248-273` mints and verifies a purpose-separated HMAC-SHA-256 proof containing a 128-bit hash of the resolved caller subject plus an expiry. Default lifetime is 15 minutes, bounded to 1–60 minutes.
- `cloudflare-worker.js:2495-2504` exposes `POST /adult-confirmation` only after origin, session/guest identity and distributed rate-limit checks. It does not call the model.
- `cloudflare-worker.js:2568-2575` rejects missing, bare `1`, malformed, forged, expired, too-far-future and other-subject proofs before provider access.
- `marg-app.js:2397-2415` obtains and caches the proof in memory, binds the cache to the current user or signed guest token, and refreshes it within 30 seconds of expiry.
- `marg-app.js:2421-2422`, `marg-app.js:2453` and session clearing remove the proof on withdrawal, account/scope reset and sign-out.
- `marg-app.js:8368-8370` sends the signed proof on model-bound requests; it no longer sends literal `1`.
- `wrangler.jsonc:11-17,39-45` names the existing `MARG_GUEST_SIGNING_KEY` binding as required for production and staging. No secret value was added.

### Test-first proof

The new Worker-harness test initially failed at the issuance step with HTTP 400 instead of 200 because no endpoint existed. After the fix, 7/7 pass:

1. issue proof without provider access;
2. missing proof → 403;
3. bare `1` → 403;
4. forged signature → 403;
5. expired proof → 403;
6. proof for another user → 403;
7. valid bound proof → 200 and exactly one mocked provider call.

`runRound3TelemetryCallSiteTests` separately proves the real client obtains, attaches and refreshes the proof.

Evidence label: **behavioural, mocked Worker and Node VM client paths**.

Blocked: production deployment is intentionally blocked until an operator verifies that the existing `MARG_GUEST_SIGNING_KEY` secret is present in the deployed Worker environment. This implementation does not create, reveal or deploy a real secret.

Honesty boundary: this remains adult **self-declaration**. The proof prevents header forgery and cross-user/signed-guest reuse; it cannot stop a person from declaring falsely and is not legal age verification.

## Item 3 — stall-classifier negation

- `marg-follow-through.js:274-290` checks the three preceding lexical tokens for `not`, `no`, `never` and `n't` forms before accepting a matched reason.
- `no time` is evaluated as an explicit positive busy phrase before general negation handling.
- `round2-isolation-lifecycle.test.mjs:93-99` contains all nine required verbatim cases.

Test-first proof: before the change, `The task was not too big, I just forgot` returned `too_big`, causing an assertion failure. After the change, the complete focused file passes 9/9 scenario groups and every required mapping matches.

Evidence label: **deterministic behavioural**.

Mutation result: the `WP3-stalled-reason` mutation is killed.

Blocked: none.

## Item 4 — report and mutation-runner accuracy

- `.agentic/manual-audit/MARG_BLUEPRINT_V1_1_ROUND2_REPORT_2026-12-05.md` now names the three existing tests changed in Round 2, their one-line reasons and their untracked status.
- Because no Git baseline exists for those untracked files, the report uses the preserved Round 1 scratch snapshot `/private/tmp/marg-blueprint-scratch.5AK0OA` and Round 2 scratch snapshot `/private/tmp/marg-round2-scratch.V3rIEj`:
  - `marg-finetuning.test.mjs`: +26/−0;
  - `blueprint-v11-completion.test.mjs`: +2/−14;
  - `worker-environment.test.mjs`: +2/−1.
- `scripts/run-mutation-checks.cjs:27-46` now reports `ERRORED` for timeouts, signals, missing exit status and non-assertion failures. Only a detected assertion failure is `KILLED`.
- `scripts/mutation-checks.test.cjs:1-13` rejects the former permissive classifier and requires at least 16 killed, zero survivors and zero errored.

Test-first proof: the new mutation-runner contract failed against the old `13 mutations, 0 survivors` output and the old `result.error || status !== 0` classifier. It now passes.

Evidence label: **behavioural local mutation execution plus static report/snapshot comparison**.

Mutation result: **16 killed / 0 survivors / 0 errored**.

Blocked: none.

## Existing tests changed in Round 3

- `round2-worker-adult-gate.test.mjs` — replaced the forgeable literal-header success case with issuance, missing, bare, forged, expired, cross-user and valid signed-proof cases.
- `round2-isolation-lifecycle.test.mjs` — added the nine exact negation/positive stall-classifier expectations.
- `round2-observability-verifier.test.mjs` — removed the test of unused `trackModelCall`; real application-path telemetry coverage now lives in the VM harness.
- `worker-environment.test.mjs` — creates a synthetic signed adult proof so its environment/auth/rate-limit/ledger tests continue through the strengthened earlier gate.
- `scripts/mutation-checks.test.cjs` — requires 16+ killed with zero survivors/errored and rejects permissive error accounting.

No existing expectation was weakened or skipped.

## Files changed for Round 3

- `cloudflare-worker.js`
- `marg-app.js`
- `marg-follow-through.js`
- `marg-observability.js`
- `wrangler.jsonc`
- `round2-worker-adult-gate.test.mjs`
- `round2-isolation-lifecycle.test.mjs`
- `round2-observability-verifier.test.mjs`
- `worker-environment.test.mjs`
- `scripts/run-mutation-checks.cjs`
- `scripts/mutation-checks.test.cjs`
- `.agentic/manual-audit/MARG_BLUEPRINT_V1_1_ROUND2_REPORT_2026-12-05.md`
- `.agentic/manual-audit/MARG_BROWSER_CHECKLIST.md`
- `.agentic/manual-audit/MARG_BLUEPRINT_V1_1_ROUND3_REPORT_2026-12-05.md`

## Final gates

### Working tree

- Full aggregate: **121 suites / 3,437 reported assertions passed**.
- Application harness: **74 suites / 1,636 assertions**, zero failed.
- Standalone discovery: **47/47** test files executed; zero skipped by the runner.
- Mutation: **16 killed / 0 survivors / 0 errored**.

### Scratch copy without `dist/`

- Final scratch path: `/private/tmp/marg-round3-final-scratch.CE4X0O`.
- The worktree `.git` file was copied; `dist/` and `node_modules/` were initially omitted.
- Frontend packaging rebuilt the allowlisted artifact in the scratch copy.
- Full aggregate: **121 suites / 3,437 reported assertions passed**; 47/47 standalone files; zero skipped by the runner.
- The first aggregate attempt in this final scratch copy hit the runner's 60-second per-file timeout while `marg-finetuning.test.mjs` was progressing. The same file then passed independently in 11.70 seconds (442/442), and the complete aggregate rerun passed in the same unchanged scratch copy. This is recorded as a transient host/runtime delay rather than hidden or misclassified as a killed test.

### Static gates

- `git diff --check`: passed with no output.
- `node --check`: passed for every Round 3 JavaScript/CJS/MJS implementation and test file; `wrangler.jsonc` also parsed as JSON.
- Frontend allowlist/parity: `frontend-artifact.test.mjs` passed in the working tree and scratch aggregate. The build includes `marg-app.js`, `marg-follow-through.js` and `marg-observability.js`; it excludes Worker source, Wrangler configuration, tests, SQL and audit files.

## What this does not prove

- PostgreSQL behaviour, migration execution, rollback, RLS, transactions or triggers.
- Real browser rendering, browser event behaviour or mobile layout.
- Real model-provider calls, response quality, billing or upstream usage metadata.
- Legal age compliance or identity/age verification.
- Production observability delivery, retention or dashboards.
- Deployed Cloudflare/Vercel/Supabase parity or the presence of required production secrets/bindings.

No production, staging, provider, database or real-user system was accessed. No SQL or migration ran. No deployment, commit, push, merge, reset or clean occurred. The original dirty checkout was not targeted.
