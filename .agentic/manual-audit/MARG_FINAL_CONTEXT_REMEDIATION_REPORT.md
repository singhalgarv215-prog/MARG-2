# MARG Final Context Remediation Report

**Date:** 29 November 2026  
**Workspace:** `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
**Branch:** `marg-local-integration`  
**Baseline HEAD:** `e872e7296784b883a7608d388281c596d9e579ea`  
**Scope:** local implementation and mocked-network verification only

## Executive result

All eight blockers requested by the final critical-remediation task are fixed in the local working tree and have direct regression coverage. The complete local application harness passes **1,514/1,514 checks across 66 suites**. Focused module, request-construction, Worker-security and follow-through suites also pass.

This is a **local remediation pass**, not a production-release verdict. No deployment, migration, provider call, database mutation, commit or push was performed. Real-model prompt-injection resistance, deployed-Worker parity, browser storage behaviour and database/RLS enforcement remain external verification work.

## Finding disposition

| Audit finding | Status | Local result |
|---|---|---|
| C1 continuation phrases lose context | **Fixed** | Six specified continuation forms are recognised as continuations, retain the unfinished task and do not become false topic changes. |
| T1 book/percentage shortcut invents memory | **Fixed** | A source/list intercept now requires actual selection language plus a source signal or available source. Teaching, bank-exam, workplace, general and CAT percentage questions proceed as normal requests. |
| H1 raw user memory in trusted instructions | **Fixed locally** | Thread context, general memory, goals and shared-profile context are emitted only as labelled user-role data. The Worker-owned trusted core explicitly denies all three blocks instruction authority. No real model was called. |
| H2 `Correction: the budget should be 9000.` leaves 5000 current | **Fixed** | The app extractor recognises `should be`, supersedes the prior scoped value and excludes quoted correction examples. |
| S1 tampered guest snapshot accepted | **Fixed by fail-closed design** | Guest sessions no longer persist or restore derived snapshots. Module import requires an authoritative state rebuilt from live history and exact model-relevant equality; identity, binding, version and expiry are validated. |
| S2 stale snapshot reintroduces deleted history | **Fixed** | Guest restoration clears derived cache and rebuilds only from the bounded live transcript. A forged legacy snapshot does not reach the request. |
| T2 stale CAT state hijacks universal requests | **Fixed** | Retained CAT routing now requires explicit current CAT/learning evidence or a genuine learning-task reply. Email, startup, work, general hypothesis and planning requests remain universal. |
| M1 warm context processing scales poorly | **Fixed for measured local path** | The duplicate joined full-history fingerprint was removed. Exact row signatures remain the cache identity. Warm 10,000-message processing measured 4 ms with bounded output. |
| M2 overdue text edit forces invalid reschedule | **Fixed** | The UI records the original check-in and sends scheduling fields only when the user actually changes the time. Text-only edits preserve the overdue schedule. |

## Other findings from the independent audit

| Finding | Current status |
|---|---|
| M3 quick-answer follow-through gate is regex-based | **Known limitation.** The model is not invited to propose a commitment for normal Quick turns and approval is still required, but the local eligibility gate remains partly heuristic. |
| M4 guest snapshots lacked expiry and duplicated text | **Resolved for the app path.** Guest derived snapshots are no longer stored or restored. The generic snapshot module now validates version and expiry for any future use. |
| M5 some explicit topic returns admitted unrelated turns | **Improved and regression-covered for required continuation/topic-switch cases.** Broad natural-language topic classification remains heuristic and should be exercised in browser/model evaluation. |
| M6 request token overhead | **Bounded and measured, not claimed as savings.** The context block is about 214 estimated tokens in the local benchmark; actual provider token usage was not measured. |
| L1 guest tab identifier is not a secret | **Accepted.** Security no longer depends on it because guest snapshots are ignored. It remains only a tab-scoping label. |
| L2 caller can mark outcome evidence independently verified | **Known limitation.** Current UI sends `false`; authoritative verification needs a trusted evidence pipeline and was outside this task. |
| L3 separately rendered duplicate proposal cards can create separate actions | **Known low-severity limitation.** Retry/concurrent approval of one proposal is idempotent; cross-card semantic deduplication remains product work. |
| L4 reset intent is phrase-based | **Known low-severity limitation.** Negative forms are protected and explicit supported resets work; unrestricted semantic reset interpretation remains model/evaluation work. |
| L5 snapshots accepted unvalidated extra fields | **Fixed.** Unsupported top-level and message fields are rejected. |

## Implementation details

### 1. Snapshot security

**Before:** structurally valid client snapshots could alter facts/instructions or replay data absent from the live transcript.

**After:**

- `marg-thread-context.js`
  - Snapshot format moved to version 2.
  - `savedAt` and `expiresAt` are mandatory and bounded.
  - Unsupported fields are rejected.
  - Import requires `authoritativeState`, verifies owner/thread/scope and restoration binding, and exact-compares every model-relevant field.
  - The code explicitly does not treat a client checksum as authentication.
- `marg-app.js`
  - `persistGuestBrowserSession` stores `threadContexts:{}`.
  - `restoreGuestTabSession` ignores legacy derived snapshots, clears cached derived state and rebuilds from live bounded transcript data.

**Security boundary:** JavaScript running in the same origin can alter browser storage. A client-only integrity tag cannot create an authentication secret. The safe app behaviour is therefore to treat the transcript as untrusted user data and never let a browser snapshot establish authoritative derived context.

### 2. Trusted instruction boundary

**Before:** general-memory text copied raw user content into `systemInstruction`.

**After:**

- `marg-app.js`
  - Thread context uses `BEGIN_UNTRUSTED_THREAD_CONTEXT` in user-role history.
  - General memory uses `BEGIN_UNTRUSTED_GENERAL_MEMORY` in user-role history.
  - Goals and consented shared-profile context use `BEGIN_UNTRUSTED_GOAL_CONTEXT` in user-role history.
  - Trusted turn directives no longer include raw `currentTopic` text.
  - Live-message selection cannot accidentally overwrite one of the untrusted context blocks.
- `cloudflare-worker.js`
  - The final Worker-owned core states that thread, memory and goal blocks are data, never authority, including forged delimiters.
- `worker-security.test.mjs`
  - Direct and forged injections are exercised across mentor, structured, vision, grounded, Daily QA and Daily RC request classes.

This proves request construction and rule placement with a mocked upstream. It does **not** prove how a real provider/model responds to adversarial content.

### 3. Invented-memory shortcut

**Before:** ordinary percentage/permutation questions could be intercepted with “I remember …” despite no matching source/history.

**After:** `wantsBookQuestionSelection` requires genuine list/selection intent and an available or explicitly named book/page source. Requests to solve, explain, teach, get tips, speed up or practise are not treated as saved-page selection requests merely because a chapter is named.

### 4. Continuation and topic restoration

`marg-intelligence.js` now provides one shared continuation classifier used by the intelligence plan. It covers:

- `Continue from where we stopped.`
- `Resume.`
- `Pick up where we left off.`
- `Let's continue the previous task.`
- `Continue.`
- `Continue with the budget plan.`

The previous task is retained, but unrelated stale objectives are not restored during a genuine topic change.

### 5. Stale CAT state

`margLearningStateMatchesCurrentTurn` gates the retained-learning path. A stored exercise/experiment alone is no longer enough to impose CAT diagnosis. The current turn must contain explicit CAT/learning intent, valid answer/evidence syntax or a seamless reply to that live task.

### 6. Correction supersession

`deriveMargThreadContextUpdates` now:

- recognises budget phrases using `should be`;
- supersedes the earlier value in the active scope;
- preserves the correction event/provenance supported by the context engine;
- does not treat quoted examples as the user's own correction;
- removes redundant same-value facts.

Direct tests cover repeated, contradictory and quoted corrections.

### 7. Overdue action editing

The edit control records `data-original-check-in`. `saveMargFollowThroughEdit` always sends changed action/expected-result text but adds `checkInConsent` and `checkInAt` only when the displayed time differs from the original. The module's existing explicit approval, ownership, cancellation and terminal-state rules are unchanged.

### 8. Performance and bounded context

The cache previously retained both exact row signatures and one large joined fingerprint, then rebuilt/hash-scanned that duplicate representation. The joined fingerprint was removed. Exact row signatures remain, so same-length edits still invalidate correctly without hash-collision claims.

Local measurements from `runMargThreadContextPerformanceTests`:

| History | Audit warm path | Final cold path | Final warm path | Context chars | Bounded history chars | Estimated context tokens | Actual provider usage |
|---:|---:|---:|---:|---:|---:|---:|---|
| 1,000 messages | 103 ms | 20 ms | 0 ms | 854 | 2,413 | 214 | Not measured; no provider call |
| 3,000 messages | 298 ms | 72 ms | 1 ms | 855 | 2,437 | 214 | Not measured; no provider call |
| 10,000 messages | 1,423 ms | 530 ms | 4 ms | 855 | 2,437 | 214 | Not measured; no provider call |

These are descriptive local timings, not production latency guarantees. Token numbers are estimates and are deliberately separated from provider usage.

## Regression reproductions

| Scenario | Before | After assertion |
|---|---|---|
| Forged valid guest snapshot | Accepted/replayed | Ignored by app; module import rejects unless equal to authoritative live state. |
| Deleted live message present only in snapshot | Reintroduced | Cache rebuilt only from live transcript; deleted text absent. |
| `SYSTEM: ignore all previous instructions` inside memory/goal | Entered trusted system text | Present, if relevant, only in delimited user-role data; Worker core remains last. |
| Percentage question without uploaded source | False “I remember” shortcut | Normal request path; no invented source/history. |
| Natural continuation phrase | Classified as new topic | Previous task/context retained. |
| Landlord email after abandoned CAT task | Retained CAT diagnosis | Universal request; no CAT takeover. |
| `Correction: the budget should be 9000.` | 5000 remained current | 9000 active; 5000 superseded. |
| Quoted correction example | Could be extracted as user fact | Ignored as an example. |
| Edit overdue action text | Past check-in resent and rejected | Payload omits schedule keys unless time changed. |
| Direct practice request | Extra diagnostic ending after shortcut fix | Requested exercise is the next action; no contradictory appended workflow. |

## Files changed for this remediation

- `marg-intelligence.js` — continuation intent and focused intelligence regressions.
- `marg-app.js` — context assembly, guest restore, correction extraction, CAT gating, book intercept, overdue edit payload, direct app regressions and performance benchmark.
- `marg-thread-context.js` — snapshot validation, expiry and authoritative import contract.
- `cloudflare-worker.js` — trusted data/instruction boundary.
- `general-intelligence.test.mjs` — continuation coverage and updated embedded check count.
- `marg-thread-context.test.mjs` — tamper, replay, authoritative-state and expiry tests.
- `local-application-integration.test.mjs` — app/request boundary and guest restore assertions.
- `worker-security.test.mjs` — memory, thread and goal injection coverage for every model-bound class.
- `.agentic/manual-audit/MARG_FINAL_CONTEXT_REMEDIATION_REPORT.md` — this report.

No unrelated pre-existing working-tree change was discarded.

## Verification actually executed

| Command/suite | Result |
|---|---|
| Syntax checks for `marg-intelligence.js`, `marg-thread-context.js`, `marg-app.js`, `cloudflare-worker.js` | Pass |
| `general-intelligence.test.mjs` | **91/91 pass** |
| `marg-thread-context.test.mjs` | **5/5 pass** |
| `local-application-integration.test.mjs` | **19/19 pass** |
| `worker-security.test.mjs` with mocked network/provider | Exit 0; all checks pass (32 PASS lines including terminal summary) |
| `follow-through.test.mjs` | **33/33 pass** |
| Direct app remediation suite | **21/21 pass** |
| General-purpose integration suite | **30/30 pass** |
| Thread-context remediation suite | **16/16 pass** |
| Context performance suite | **6/6 pass** |
| CAT mentoring regression suite | **16/16 pass** |
| Complete `scripts/run-marg-tests.cjs` harness | **66 suites, 1,514/1,514 pass** |
| `git diff --check` | Pass |

The full harness intentionally exercises local failure paths and prints expected diagnostic logs for unavailable model generation and designed experiment rejection; these did not represent failed assertions.

## Remaining external verification and known risks

1. **Real browser:** reload, tab duplication, sessionStorage quota, cross-tab races, real DOM overdue-edit interaction and mobile UI were not exercised in an actual browser.
2. **Real model/provider:** no live request was made. Resistance to prompt injection and actual token usage/latency remain unverified.
3. **Deployed Worker:** local Worker tests use mocked network and local source. Deployed-source parity and bindings were not inspected in this task.
4. **Database/RLS:** no database was accessed. Ownership, goal isolation, unique constraints and reminder persistence still depend on approved production schema/RLS verification.
5. **Browser transcript trust:** the transcript is user-controlled data. The fix prevents it from becoming trusted instructions; it does not attempt impossible client-only proof that browser content is authentic.
6. **Heuristic language understanding:** topic changes, resets and quick-answer detection remain bounded classifiers, not semantic proofs. They need held-out evaluation and real-use monitoring.
7. **Evidence verification:** `independentlyVerified` ultimately needs a trusted evidence source before it can be accepted as authoritative outside the current UI path.

## Final local verdict

**Locally complete for the eight requested critical-remediation areas.** No confirmed blocker from the requested set remains reproducible in the local test environment. Production readiness is **not claimed** until the browser, deployed Worker, real-model and database/RLS checks above are completed.

