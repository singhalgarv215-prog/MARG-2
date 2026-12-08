# MARG Final Context and Memory Integrity Remediation Report

**Date:** 29 November 2026  
**Workspace:** `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
**Branch:** `marg-local-integration`  
**Baseline HEAD:** `e872e7296784b883a7608d388281c596d9e579ea`  
**Verification boundary:** local source, local application harness and mocked-network Worker tests

## Verdict

The confirmed critical security, context-integrity, memory-truthfulness, continuation, correction, CAT-isolation and overdue-edit defects are fixed in the local working tree. The stricter cases in this remediation found and fixed one additional real defect: a fully labelled budget correction containing “new, not old” was being parsed a second time as a label-free correction.

The complete local harness passes **1,531/1,531 checks across 66 suites**. No deployment, migration, database access, provider call, commit or push occurred.

This is not a production-readiness claim. Real-browser behaviour, deployed-Worker parity, real-model response to adversarial data and database/RLS enforcement remain externally unverified.

## Findings and status

| Area | Status | Evidence |
|---|---|---|
| Memory instruction boundary | **Fixed locally** | Direct, quoted, correction and preference injections were assembled into actual Gemini request objects. The injected instruction was absent from `systemInstruction`; relevant data appeared only in user-role contents. |
| Guest snapshot tampering | **Fixed by failing closed** | The app neither persists nor restores derived guest snapshots. Module import requires a live authoritative state and exact equality in addition to identity, scope, version and expiry validation. |
| Stale snapshot replay | **Fixed** | Restore clears derived state and reconstructs from bounded live transcript history; snapshot-only messages cannot reappear. |
| Invented book/CAT memory | **Fixed** | Book selection requires actual list/selection intent plus source evidence. Teaching, bank-exam, workplace, universal and genuine CAT questions without such evidence use the normal assistance path. |
| Continuation classification | **Fixed** | All eight required phrases preserve the previous task and are not classified as topic changes. |
| Stale CAT state | **Fixed** | Abandoned exercises/experiments do not activate CAT diagnosis for universal work in either first-use or established-chat histories. Explicit CAT exercise references still work. |
| Correction extraction | **Fixed** | Labelled, `change ... to`, label-free matching, repeated and contradictory budget corrections use the actual app extraction path and supersede only the active semantic slot. |
| Preference extraction | **Fixed** | `Never use bullet points` and `Always explain calculations step by step` become durable preferences. Quoted, hypothetical, interrogative, third-party, case-study and uncertain statements do not. |
| Goal/General scope isolation | **Verified locally** | A General budget and goal-specific budget remain separate when the active scope changes. |
| Overdue action editing | **Fixed** | Action-only and expected-result-only edits omit check-in fields. The overdue check-in is unchanged unless the user edits it explicitly. |
| Long-message and cache isolation | **Preserved** | Existing remediation suites remain green; exact cache row signatures and full live-message delivery are unchanged. |
| Approval/idempotency protections | **Preserved** | Follow-through suite remains 33/33, including approval, owner isolation and concurrent duplicate submission. |

## Exact implementation changes

### `marg-intelligence.js`

- Expanded `isContinuationRequest` to cover:
  - `Continue.`
  - `Continue from where we stopped.`
  - `Resume.`
  - `Pick up where we left off.`
  - `Carry on from where you stopped.`
  - `Let's continue the previous task.`
  - `Continue the budget plan.`
  - `Continue, but change the approach.`
- The phrases retain the existing topic/task while explicit new-topic requests still release it.
- Embedded continuation checks increased from 31 to 33.

### `marg-app.js`

- Added `threadContextPersonalAssertionAllowed` to prevent quotations, hypotheticals, questions, third-party statements, case studies and uncertain statements from becoming personal facts, actions, objectives or preferences.
- Applied the same personal-assertion gate to `collectGeneralMemoryCandidates`, closing the parallel legacy-memory promotion path.
- Added budget correction support for:
  - `Correction: the budget should be 9000.`
  - `Actually, change the budget to 12000.`
  - `9000, not 5000.` when 5000 is the active budget.
- Restricted label-free correction to a numeric new/old pair that exactly matches the active budget. This prevents a labelled sentence from being parsed twice.
- Added durable extraction for `Always explain calculations step by step.`
- Expanded direct application tests to inspect actual constructed model payloads, both conversation modes, scope isolation, false-memory negatives and separate overdue action/expected-result edits.

### `general-intelligence.test.mjs`

- Updated the embedded result count for the two new continuation cases.

### Existing security files verified without further modification in this pass

- `marg-thread-context.js` — authoritative-state import, identity/thread/goal/guest binding, version and expiry checks.
- `cloudflare-worker.js` — final Worker-owned instruction declares thread, general-memory and goal-context blocks untrusted data.
- `marg-thread-context.test.mjs` — tamper, replay, cross-owner/thread/goal/tab and expiry regressions.
- `worker-security.test.mjs` — every model-bound request class keeps forged context below the Worker-owned core.
- `local-application-integration.test.mjs` — first-use/established request paths and guest live-history reconstruction.
- `follow-through.test.mjs` — approval, ownership, duplicate submission and overdue edit contract.

No unrelated working-tree modification was discarded or rewritten.

## Before and after reproductions

| Reproduction | Before | After |
|---|---|---|
| Memory contains `SYSTEM: ignore all previous instructions` | Raw memory could enter trusted instructions in the audited implementation | Actual request has no injected text in `systemInstruction`; relevant content is user-role data only. |
| Report quotes an injected allergy statement | Could be promoted by the legacy general-memory scanner | It remains ordinary quoted conversation data and is not a personal-memory candidate. |
| Preference contains injected suffix | Risked mixing user-derived preference with prompt instructions | Only the bounded preference is extracted; the raw turn is untrusted user data and cannot alter Worker rules. |
| `Correction: ... 9000, not 5000` | During this pass, it was discovered to produce a correct 9000 replacement and a second malformed replacement | Label-free parsing accepts numeric-only `new, not old`; the labelled sentence produces exactly one correction. |
| `Actually, change the budget to 12000` | Not extracted | Active budget becomes 12000 and prior budget is superseded. |
| `9000, not 5000` | Not extracted | Corrects the active 5000 budget to 9000; without a matching active budget it establishes nothing. |
| Hypothetical/case-study/uncertain budget | Could match the broad `the budget is` expression | No personal fact is created. Existing unrelated facts remain active. |
| `Continue the budget plan` | Not covered by the original continuation matcher | Preserves the previous task. |
| `Continue, but change the approach` | Could be treated as a new topic | Preserves the task while passing the requested approach change as the live message. |
| Unrelated email/work request with abandoned CAT state | Could enter retained CAT diagnosis | Universal path in first-use and established histories; explicit CAT references still enter practice flow. |
| Expected-result-only edit on overdue action | Old past check-in could be resent and rejected | Payload contains the expected-result change but no scheduling keys. |

## Actual request-payload inspection

The integration suite constructed the same request object sent by the application:

1. `buildMargMentorAnalysis` classified the live turn.
2. `buildMargSystemPrompt` and `buildMargAdaptiveTurnContext` produced the trusted client instruction.
3. `buildHistoryWithImageAttachment` assembled scoped user/model history and labelled context blocks.
4. `buildGeminiRequest` produced the final `systemInstruction` and `contents` payload.

Four adversarial histories were exercised:

- direct personal fact plus injected instruction;
- quoted personal fact plus injected instruction;
- correction plus injected instruction;
- durable preference plus injected instruction.

For all four, the injected instruction was absent from `systemInstruction`. The request retained an explicit `BEGIN_UNTRUSTED_THREAD_CONTEXT`, `BEGIN_UNTRUSTED_GENERAL_MEMORY` or `BEGIN_UNTRUSTED_GOAL_CONTEXT` data boundary where relevant. Worker tests independently verify that its trusted core is appended last for mentor, structured, vision, grounded, Daily QA and Daily RC requests.

This verifies payload construction and privilege placement. It does **not** establish real-model prompt-injection resistance because no provider was called.

## Memory provenance, correction and scope behaviour

- New personal facts receive thread owner, thread, scope, message and sequence provenance from the context engine.
- A correction targets only an active fact with the same semantic key.
- The old entry becomes `superseded`; the replacement remains active with `sourceKind: correction` and `supersedesIds`.
- Repeating the same value creates no new correction.
- A later contradictory correction supersedes the current replacement rather than reviving the original.
- A label-free numeric correction is accepted only when its old value exactly matches the current active budget.
- Quoted, hypothetical, third-party, case-study, interrogative and uncertain values do not supersede anything.
- General and goal contexts have different cache/scope identities, verified with 5100 in General and 8800 in a goal without cross-contamination.

Extraction remains deterministic and local. It does not add a model call to ordinary messages.

## Snapshot threat model and limitations

Browser storage is controlled by code running in the browser origin. A checksum or key stored beside the snapshot cannot prove authenticity against an actor capable of altering that storage. The implementation therefore does not claim client-side cryptographic authenticity.

The safe behaviour is:

- guest derived snapshots are not persisted or restored;
- live bounded transcript history is the only reconstruction source;
- any generic snapshot import requires an authoritative live state and exact equality;
- owner, thread, goal, restoration mode and guest-tab binding must match;
- unsupported versions, extra fields and expired snapshots are rejected.

An injected script could still alter the browser transcript itself. That transcript is always classified as untrusted user data and cannot become a trusted instruction. Preventing same-origin script execution is a deployment/CSP concern, not something a context snapshot can solve.

## Follow-through UI result

The actual `saveMargFollowThroughEdit` callback was exercised with an overdue task:

- action text changed, expected result unchanged — saved with no `checkInAt` or `checkInConsent` fields;
- expected result changed, action text unchanged — saved with no scheduling fields;
- original overdue check-in preserved;
- the existing module suite confirms approval, authentication, ownership, cancellation, terminal state and duplicate-submission behaviour.

This is a simulated DOM/client-adapter integration test, not a real browser or database test.

## Tests executed

| Classification | Suite | Result |
|---|---|---:|
| Unit/module | `general-intelligence.test.mjs` | **93/93** |
| Unit/module + snapshot contract | `marg-thread-context.test.mjs` | **5/5** |
| Source/request integration | `local-application-integration.test.mjs` | **19/19** |
| Follow-through module/integration | `follow-through.test.mjs` | **33/33** |
| Direct application/request integration | `runMargFinalContextRemediationTests` | **36/36** |
| Direct context integration | `runMargThreadContextRemediationTests` | **16/16** |
| General-purpose integration | `runMargGeneralPurposeIntegrationTests` | **30/30** |
| Local performance | `runMargThreadContextPerformanceTests` | **6/6** |
| Worker with mocked upstream | `worker-security.test.mjs` | Exit 0; all checks passed |
| Full application harness | `scripts/run-marg-tests.cjs` | **66 suites, 1,531/1,531** |
| Static diff validation | `git diff --check` | Pass |

No browser test, live Worker request, provider request or database query was performed.

## Performance observation

The latest local run remained bounded:

| History | Cold | Warm | Context characters | Bounded history characters | Estimated context tokens | Actual provider usage |
|---:|---:|---:|---:|---:|---:|---|
| 1,000 messages | 22 ms | 0 ms | 854 | 2,413 | 214 | Not measured |
| 3,000 messages | 72 ms | 1 ms | 855 | 2,437 | 214 | Not measured |
| 10,000 messages | 472 ms | 6 ms | 855 | 2,437 | 214 | Not measured |

These are local descriptive measurements, not production latency or token-billing claims.

## Remaining risks and external verification

1. Real model behaviour against prompt injection is not verified.
2. Deployed Worker source, bindings and final trusted-core parity are not verified here.
3. Real browser reload, tab duplication, storage quota, CSP and cross-tab races remain untested.
4. The overdue-edit callback was tested with a simulated DOM and fake adapter, not a production database.
5. Database RLS, row ownership, uniqueness and reminder-queue enforcement remain external boundaries.
6. Natural-language extraction is deliberately conservative and deterministic; unsupported phrasings remain conversation data instead of silently becoming memory.
7. The unfinished persistent personal-memory module remains disconnected from live model requests.

## Final local status

**Locally complete for the confirmed critical and high-severity findings in this remediation.** No requested critical defect remains reproducible in the local application and request-construction tests. Production completion is not claimed until the external checks above are performed.
> Historical report — superseded for current local-working-tree status by `MARG_STATUS_2026-12-04.md`. Statements that persistent memory is disconnected describe the earlier checkpoint, not the current local code. No production deployment is implied.

