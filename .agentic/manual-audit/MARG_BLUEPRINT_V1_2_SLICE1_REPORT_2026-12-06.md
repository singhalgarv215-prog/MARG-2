# MARG Blueprint v1.2, Slice 1 report

Date: 6 December 2026. Workspace `marg2-clean-main`, branch `marg-local-integration`, baseline HEAD `e872e7296784b883a7608d388281c596d9e579ea`. Nothing committed, pushed or deployed. No SQL, migration, provider, staging, production or real conversation was used.

Authorship: the first draft of `marg-decision-engine.js`, `blueprint-v12-slice1.test.mjs` and the app wiring came from Codex before its credits ran out. Claude Code reviewed it, fixed the defects below, added the missing app-level test and mutations, and ran the final gates.

## Work packages

| WP | What | Files | Proving test | Evidence |
|---|---|---|---|---|
| 1 Decision engine | trigger gate, structure contract, coverage line, illustrative label, low-risk ranking, verifier blocks | `marg-decision-engine.js`, `marg-response-verifier.js`, `marg-app.js` (prompt contract, response inspection) | `blueprint-v12-slice1.test.mjs` WP1 checks | behavioural, deterministic |
| 2 User-led decisions | pending vs confirmed direction, constraints kept on reject, owner/scope/thread/revision checks, shortcut buttons, memory draft | `marg-decision-engine.js`, `marg-app.js` (`persistMargDecisionConfirmation`, `sendMargDecisionShortcut`), `index.html` | slice1 WP2 checks + `runSlice1DecisionShortcutTests` in the application harness | behavioural; mocked memory controller |
| 3 Understanding view | confirmed/inferred/assumption labels, correction wins, excluded and memory-off honest | `marg-decision-engine.js`, `marg-user-controls.js` | slice1 WP3 checks | behavioural; real browser rendering unverified |
| 4 Continuity | "where this stands" from stored decision and plan state only; deleted goal, excluded and other-account never resume; metadata is counts/enums | `marg-decision-engine.js`, `marg-app.js`, `marg-observability.js` | slice1 WP4 checks | behavioural; fake clock |

## Defects found and fixed in this review

1. **Existing invariant broken** (`memory-persistence-integrity.test.mjs:80`): the continuity text was merged into the memory prompt before the single wrap call, so the pinned call `margWrapUntrustedPersonalMemoryPrompt(prepared.prompt)` disappeared and the full aggregate failed. Fixed in `marg-app.js` (around line 2437) by wrapping the memory prompt and the continuity text separately; both are wrapped as untrusted. The test was not touched.
2. **Untested shortcut confirmation**: a mutation that made "Proceed" skip confirmation survived. Added `runSlice1DecisionShortcutTests` (4 checks, app harness): Explore saves nothing; Proceed fails closed when the memory write fails; Proceed persists exactly one decision before sending; a second Proceed creates no second record.
3. **Memory-off wording**: the Profile view said "Nothing saved yet" when memory use was off, which could suggest nothing exists. It now says "Memory use is turned off, so nothing is shown here." (test added).
4. **Narrow exhaustive-claim guard**: only three exact phrases were blocked. Widened to "I checked/covered/considered/listed every/all (possible) options", "this is/covers the exhaustive/complete/full list" and "no other options exist"; added 4 blocked phrases and 4 pass-through controls (honest coverage lines, "I did not check every option").
5. **Mutation anchor**: the existing `R3-context-selected-call-site` mutation anchor no longer matched after the continuity fields were added to the `context_selected` call; updated the anchor to the new call text. It is still KILLED.
6. **Assertion counting**: the slice-1 test and the mutation test printed lines the aggregate runner could not count, which hid 39 assertions. They now print `RESULT N ...`.

## Mutations

28 mutations, 0 survivors, 0 errored (16 earlier plus 12 for this slice): trigger gate, coverage line, illustrative label, constraints dropped on reject, stale-revision check removed, owner check removed, excluded item shown, memory-off view, resume from deleted goal, verifier exhaustive-claim rule, verifier market-claim rule, shortcut skips confirmation.

## Final gates

- `node scripts/run-all-local-tests.cjs` in the working tree: 123 suites, 3,476 assertions, 48/48 standalone files, exit 0.
- Same in a scratch copy with `dist/` omitted and the worktree `.git` file kept: 123 suites, 3,476 assertions, exit 0.
- `git diff --check`: clean. `node --check`: passed on every changed JavaScript file.
- Baseline to beat was 121 suites / 3,437 assertions: met.

## Existing tests changed

- `scripts/mutation-checks.test.cjs`: required mutation count raised from 16 to 28 and it now prints the real count; nothing relaxed.
- `scripts/run-marg-tests.cjs`: registers `runSlice1DecisionShortcutTests`.
No expectation in any other existing test was altered.

## Known limits (see also the limitations document)

- Superseded by the 6 December follow-up: a short typed agreement that directly answers the recommendation card now also confirms (see MARG_V1_2_COMPLETION_STATUS_2026-12-06.md).
- The option ranking is a heuristic over fields the model supplies; it is not market evidence and the engine cannot check that the options are realistic or complete.
- The trigger is a phrase-family match; requests phrased outside it get ordinary chat.
- Guests confirm only for the session; nothing is persisted.

## What this does not prove

Real model behaviour (whether a live model emits the decision block and respects the contract), PostgreSQL behaviour of the stored decision memory, real browser rendering at 390 px, real provider calls, legal age compliance, production observability, and any pilot or outcome evidence. The browser checklist has the manual steps.
