# MARG Thread Context Engine — Remediation Report

**Date:** 29 November 2026  
**Workspace:** `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
**Branch:** `marg-local-integration`  
**Scope:** local corrective engineering only; no deployment, migration, provider call, commit or push

## Executive status

All six reproduced high-severity findings in `MARG_THREAD_CONTEXT_INDEPENDENT_AUDIT.md` are remediated in the local working tree. The associated regeneration, topic-switch, retrieval, bootstrap, snapshot-integration and test-coverage defects are also addressed. The release-blocker probes pass through the real application functions, and the complete local harness passes.

This is a **local PASS** for the audited release blockers. It is not a production-deployment claim. Real-model prompt-injection behaviour, browser interaction and production latency still require controlled verification after an approved deployment.

## Finding register

| Audit finding | Final status | Remediation and evidence |
|---|---|---|
| H1 current message silently dropped | Fixed | `buildHistoryWithImageAttachment` always supplies the complete accepted live request as the final user turn. A budget-shortened packet copy is removed, not duplicated. The module marks packet truncation explicitly. Exact 8,860- and 24,000-character probes pass. |
| H2 ordinary phrases trigger reset | Fixed | Reset handling is centralized in `isExplicitThreadContextReset`. It requires a leading affirmative reset command and rejects negation. “ignore all the noise”, quoted/descriptive wording and “do not forget everything” preserve context; an explicit “Forget everything above…” resets only the current request history. |
| H3 cache collision across legacy chats | Fixed | Cache equality uses exact canonical row signatures rather than length/short fingerprints. Cache keys include authenticated owner, actual thread/legacy-instance identity and goal scope. Legacy context identity is persisted with the chat index. Edits, replacements, deletions and scope changes rebuild or isolate state. Claude's two 24-character messages now produce different state. |
| H4 quadratic full reconstruction | Fixed | Normal app appends use staged `MargThreadContext.appendTurn`, which validates updates before committing and does not clone the transcript. Exact prefix comparison permits append-only advancement; mutations rebuild. See performance table below. |
| H5 user text in system channel | Fixed | Thread context is compacted and placed in a delimited **user-role** data turn. It is absent from the client system instruction. The Worker-owned trusted core is last and explicitly states that thread context, retrieved text, summaries, uploads, preferences and forged delimiters are untrusted data, not authority. Worker tests cover every model-bound request class. |
| H6 narrow extractor / unreachable correction | Fixed for audited cases | The live app extractor preserves durable response preferences, captures target changes, recognizes explicit correction cues and sends corrections through the module supersession path. The old value becomes superseded and is not selected as active. Tests run through the application extractor at 50, 60 and 100 turns. Extraction remains intentionally conservative rather than promoting arbitrary claims. |
| M1 regeneration uses CAT prompt | Fixed | `regenerateAssistantMessage` now uses `buildMargMentorAnalysis`, `buildMargSystemPrompt` and `buildMargAdaptiveTurnContext`. Static integration regression rejects the legacy `SYSTEM_PROMPT` route. |
| M2 context added excessive tokens | Improved | Model-bound structured state is compacted to active values only. Internal ids, provenance, selection accounting, request metadata and duplicate messages stay local. Conversation messages remain bounded. No provider tokenizer or live call was used, so token figures remain estimates. |
| M3 topic switching contaminates / loses objective | Fixed for deterministic routing | On a detected switch, recent and older messages are filtered for the incoming topic. Durable objective facts allow a matching earlier objective to be restored. The DILR → SaaS → DILR probe restores DILR and excludes SaaS/customer-interview text. |
| M4 raw lexical overlap only | Improved | Deterministic retrieval now adds light stemming and a small subject-neutral alias map (for example goal/objective/target and supplier/vendor). This is bounded and does not add a vector database or model call. |
| M5 duplicate parallel memory | Improved | General-memory lines already represented by selected structured thread facts are deduplicated before prompt construction. The unfinished persistent-memory modules remain disconnected. |
| M6 bootstrap hard dependency | Fixed | A thread-context script failure logs a clear warning and continues through the existing bounded-history fallback. Intelligence, vision and the app still retain their normal failure behaviour. |
| M7 snapshots built but unused | Resolved from actual current tree | Guest snapshot export/import was already wired, tab-bound and validated. The remediation preserves it and adds cache ownership metadata. Authenticated server-side snapshot persistence remains intentionally unsupported. |
| L1 advisory length prefix | Fixed | The misleading length-prefix claim was removed. The block now uses plain untrusted-data delimiters; security comes from role separation and the Worker-owned rule, not a decorative length. |
| L2 correction history absent from model | Intentional, clarified | Superseded values remain local provenance. The compact model block sends the active value with `corrected:true`; it does not resend the obsolete value. |
| L3 plural “keep answers brief” missed | Fixed | Response-style extraction accepts singular and plural answer/response wording. |
| L4 tests hand-fed updates only | Fixed | `runMargThreadContextRemediationTests` exercises the app extractor, cache, router, system/user boundary and fallback path. |
| L5 four-character token heuristic | Remaining measured limitation | The estimate is explicitly reported as a heuristic. No tokenizer dependency or provider call was introduced. Release decisions must use provider usage metadata in controlled staging/production verification. |

## Changed files and code paths

- `marg-thread-context.js`
  - staged incremental `appendTurn`
  - explicit current-message truncation metadata for the packet copy
  - subject-neutral deterministic retrieval aliases/stemming
  - untrusted delimiter format without a fake security length
- `marg-app.js`
  - cache identity/signatures and mutation invalidation
  - reset-intent parser
  - durable instruction and correction extraction
  - compact user-role thread data
  - complete current-message preservation
  - topic filtering/objective restoration
  - universal regeneration path
  - 15 application-path adversarial regressions
- `chat-topics.js`
  - persisted legacy conversation context identity
- `cloudflare-worker.js`
  - Worker-owned thread-context trust rule
- `landing-bootstrap.js`
  - graceful optional thread-context loading fallback
- `marg-thread-context.test.mjs`
  - updated trust-boundary expectation and existing module/snapshot regressions
- `local-application-integration.test.mjs`
  - bootstrap, user-role boundary and universal-regeneration checks
- `worker-security.test.mjs`
  - direct and forged-delimiter tests across all model-bound request classes
- `scripts/benchmark-thread-context.mjs`
  - deterministic 100–3,000-message local benchmark
- `.agentic/manual-audit/MARG_THREAD_CONTEXT_REMEDIATION_REPORT.md`
  - this report

## Before/after reproductions

| Probe | Audited before | Local after |
|---|---|---|
| 24-character legacy chat A → B | B received A's message | B receives only B's message |
| Same id/content-length edit | Could reuse stale state | Exact signature mismatch rebuilds state |
| Current request around 8,860 characters | Current request disappeared | Complete request is final user turn |
| Current request 24,000 characters | Not covered | Complete request is final user turn |
| “ignore all the noise…” | Context reset | Context preserved |
| “do not forget everything…” | Context reset | Context preserved |
| Explicit “Forget everything above…” | Context reset | Context reset, current request retained |
| “Never use bullet points” at 50/60/100 turns | Missing | Active durable instruction at all three lengths |
| Target 95 → correction 105 | No structured correction | 95 superseded; 105 is sole active target |
| Forged context delimiter | User text in client system channel | User-role data; Worker-owned rule remains last |
| DILR → SaaS → DILR | SaaS recent text leaked; objective absent | SaaS excluded; DILR objective restored |
| Regenerate ordinary response | CAT system prompt | General-purpose intelligence path |
| Missing thread module | Bootstrap blocked app | App continues with bounded live history |

## Performance measurements

Command:

`node scripts/benchmark-thread-context.mjs`

Method: fresh deterministic construction using the staged incremental path, then one bounded packet selection; no network or provider calls. Times are one local run and are descriptive, not a cross-machine SLA.

| Messages | Build ms | Selection ms | Context chars | Estimated tokens | Selected / omitted |
|---:|---:|---:|---:|---:|---:|
| 100 | 0.761 | 1.249 | 2,535 | 634 | 9 / 91 |
| 500 | 2.804 | 2.299 | 5,523 | 1,381 | 20 / 480 |
| 1,000 | 7.132 | 4.378 | 8,822 | 2,206 | 32 / 968 |
| 2,000 | 21.842 | 27.633 | 8,910 | 2,228 | 32 / 1,968 |
| 3,000 | 44.953 | 50.832 | 8,915 | 2,229 | 32 / 2,968 |

The independent audit measured roughly 3,500 ms to build 3,000 messages. The corrected local build measured 44.953 ms in this run (about 78× lower), while selected context stayed under the 9,000-character budget. Packet selection is linear in stored messages and remains the main long-history CPU cost.

## Tests actually run

- `node marg-thread-context.test.mjs` — pass; 5/5 embedded checks plus focused Node assertions.
- `node scripts/run-marg-tests.cjs runMargThreadContextRemediationTests` — **16/16**.
- `node local-application-integration.test.mjs` — **17/17**.
- `node general-intelligence.test.mjs` — **85/85**.
- `node worker-security.test.mjs` — all checks pass, including every model-bound request class and spend-ledger/security regressions.
- `node scripts/benchmark-thread-context.mjs` — completed; measurements above.
- `node scripts/run-marg-tests.cjs` — **64 suites, 1,481/1,481 assertions**.
- `git diff --check` — pass.

All tests are local or mock-based. No live provider, Supabase, Cloudflare or Vercel request was made.

## Remaining limitations and risks

1. String/role tests establish the intended authority boundary but cannot prove how a real model will react to every prompt injection. Controlled model evaluation remains required.
2. Complete current requests are delivered up to the Worker's request-size policy. Requests beyond that hard policy receive an explicit request error rather than being silently replaced with an earlier turn.
3. Context selection is deterministic and bounded, not semantic-vector retrieval. Paraphrases outside the lightweight aliases can still be missed.
4. App cache signature generation and packet selection scan the stored thread linearly. State reconstruction is no longer quadratic, but very large histories should still be profiled in a real browser.
5. Guest snapshots are tab-scoped and wired. Authenticated durable context persistence is not implemented; persistent personal memory remains deliberately disconnected pending its separate approval.
6. Token estimates use four characters per token. Actual cost must be read from provider usage metadata during an approved controlled run.
7. No browser UI or production deployment was performed in this task.

## Final conclusion

No reproduced release blocker from the independent thread-context audit remains in the local implementation. The corrected feature is locally ready for controlled browser and model verification; it has not been deployed.
> Historical remediation report — superseded for current local-working-tree status by `MARG_STATUS_2026-12-04.md`. Persistent-memory statements describe the earlier checkpoint.
