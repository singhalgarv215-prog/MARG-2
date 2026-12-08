# MARG Final Targeted Context Integrity Corrections

Date: 29 November 2026  
Workspace: `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
Branch: `marg-local-integration`  
Baseline HEAD: `e872e7296784b883a7608d388281c596d9e579ea`

## Outcome

The six reproduced defects in the final independent audit were corrected without changing the guest-snapshot security model, the established trusted/untrusted boundary, follow-through semantics, spend protection, Worker isolation, frontend artifact boundary, database schema or infrastructure.

## Files changed for this correction

1. `marg-app.js`
   - Fixed `Resume.` handling and scoped a bare continuation to the nearest unfinished exchange.
   - Strengthened personal-assertion rejection and semantic-slot correction extraction.
   - Rebuilt Ask-MARG requests through the general-purpose context architecture.
   - Removed the RC-to-global-profile raw-transcript assignment.
   - Corrected book-source inference and explanatory-tips routing.
   - Added targeted end-to-end regressions and the application context benchmark.
2. `scripts/run-marg-tests.cjs`
   - Uses the high-resolution local timer.
   - Added an explicit local application-context benchmark mode.
3. `scripts/benchmark-thread-context.mjs`
   - Replaced the core-only synthetic measurement with the real local application context benchmark entry point.
4. `.agentic/manual-audit/MARG_FINAL_TARGETED_CONTEXT_INTEGRITY_CORRECTIONS.md`
   - This verification report.

All other pre-existing modified and untracked files were preserved.

## Before and after reproductions

### 1. `Resume.` continuation

**Before:** `ambiguousShortInputClarification('Resume.')` intercepted the turn, so no model request was made. When continuation helpers were called directly, an older DILR objective could remain in the budget-plan packet.

**After:** `Resume.` bypasses the one-word ambiguity guard. Actual `sendMessage` tests on both first-use and established-chat paths produced a model request containing the interrupted monthly-budget exchange and the live `Resume.` turn. The older DILR objective and DILR exchange were absent from both request objects.

The continuation scope is narrow: it activates only for the existing explicit continuation grammar and does not convert arbitrary short input into a resume command.

### 2. Hypothetical and pretend promotion

**Before:** the personal-assertion gate did not reject `pretend` or a leading `if`, allowing these to become active values:

- `Pretend my budget is 5000 for this example.`
- `If the budget should be 9000, tell me what changes.`
- `Pretend I said always use bullet points.`

**After:** pretend, role-play, fictional and leading conditional statements are rejected by the shared assertion gate used by both thread-context extraction and general-memory collection. Ordinary assertions such as `My budget is 5000.` and `Always use bullet points.` remain capturable.

### 3. Deadline and multi-slot correction

**Before:** deadline correction syntax was not extracted, and a combined correction could produce a budget value such as `9000 and the deadline should be Friday` while leaving the prior deadline active.

**After:** Budget, Deadline and Target use bounded semantic-slot extraction. A combined sentence yields independent updates, and an existing value is superseded with correction provenance. Regression coverage includes:

- `Correction: the deadline should be Friday, not Monday.`
- `Actually, change the target to 120.`
- `Correction: the budget should be 9000 and the deadline should be Saturday.`
- Repeating the same correction.
- Later changing only the deadline to Sunday while budget and target remain unchanged.

### 4. Ask-MARG bypass and `profileContext` carry-over

**Before:** `deliverAskMargQuestion` used `SYSTEM_PROMPT + getDateContext() + profileContext` and raw cleaned history. Separately, `createRCPassage` assigned a recent transcript and CAT profile to the shared `profileContext` variable. The carry-over was therefore reachable.

**After:** Ask-MARG uses `buildMargMentorAnalysis`, `buildMargSystemPrompt`, `buildMargAdaptiveTurnContext` and `buildHistoryWithImageAttachment`, the same general-purpose trusted/untrusted request architecture as ordinary chat. User-derived data remains in user-role request content. RC generation no longer writes transcript content into shared `profileContext`.

Tests inspect both a directly built outbound request object and the request captured from the real `deliverAskMargQuestion` callback. A landlord-email request contains the current request, has a general-purpose system instruction and contains neither the legacy CAT persona nor the injected prior profile string in the trusted instruction.

### 5. Fabricated book-selection memory

**Before:** merely naming a known chapter could open an inferred book-material group. With no uploaded source, the missing-source path could then say `I remember Percentages from earlier in this chat`.

**After:** history inference opens a source group only for a real upload/page turn. In fresh chat state, both reproduced prompts receive an honest `No pages ...` response and do not claim earlier memory:

- `Give me questions from the Percentages chapter of my book.`
- `Pick questions from my book pages for percentages.`

A stored, verified three-question Percentages source still produces the book-selection interface. `Give me tips for percentage questions in my bank exam.` now routes to normal explanation, while `Give me 3 practice questions on percentages.` still routes to explicit question generation.

### 6. Performance reporting

The earlier approximately 4 ms observation represented a repeated cache lookup only. It is not application or response latency.

The revised benchmark adds a new user message and executes application extraction, incremental state update, context selection, packet construction and full local model-request construction. It then clears the cache, performs a full rebuild and verifies semantic equality. No provider or network request is made.

One dedicated local run produced:

| Prior messages | Full rebuild | Cache lookup only | Incremental new message | Context selection and packet | Full request construction | Semantic equality |
|---:|---:|---:|---:|---:|---:|:---:|
| 100 | 6.228 ms | 0.133 ms | 0.471 ms | 10.359 ms | 18.470 ms | Yes |
| 1,000 | 25.607 ms | 0.418 ms | 0.722 ms | 28.846 ms | 9.159 ms | Yes |
| 3,000 | 77.632 ms | 1.104 ms | 2.039 ms | 74.719 ms | 23.141 ms | Yes |
| 10,000 | 653.813 ms | 4.381 ms | 6.523 ms | 239.607 ms | 88.522 ms | Yes |

These are deterministic local timings, subject to machine and process noise. They exclude provider latency, network latency, rendering and production persistence. No speculative optimisation was performed.

## Verification

### Focused application suites

- `runMargTargetedContextIntegrityTests`: **22/22**
- `runMargFinalContextRemediationTests`: **36/36**
- `runMargThreadContextRemediationTests`: **16/16**
- `runInChatQuestionTests`: **21/21**
- Application benchmark semantic checks: **4/4**

### Focused standalone suites

- `general-intelligence.test.mjs`: **93/93**
- `marg-thread-context.test.mjs`: **5/5**
- `local-application-integration.test.mjs`: **19/19**
- `follow-through.test.mjs`: **33/33**

### Full local application harness

- **67 suites**
- **1,551/1,551 checks passed**

Syntax checks passed for the three executable files changed in this task. `git diff --check` also passed.

## Remaining limitations

1. This is local deterministic verification. No provider call, production deployment or live browser/network latency was tested.
2. Assertion classification is deliberately conservative and currently recognises English-language hypothetical/conditional forms. It does not claim complete natural-language coverage.
3. Semantic correction extraction was intentionally limited to the required Budget, Deadline and Target slots.
4. The 10,000-message benchmark shows bounded request size and semantic parity, but context selection is no longer described as a 4 ms application operation. Further optimisation should be evidence-led and is outside this targeted correction.
5. Existing unrelated working-tree changes remain dirty and were neither rewritten nor discarded.

## Boundary confirmation

No database migration, production access, provider call, deployment, commit, push, merge, reset, clean or infrastructure change was performed. The separate dirty checkout was not accessed or modified.
