# MARG real-browser verification checklist

Status: **manual and unexecuted**. Node VM tests and static scans are not real-browser evidence.

## Setup

1. Use a local frontend build with DevTools open on Network and Console.
2. Disable cache, preserve the log and test at desktop width and at 390 px.
3. Use synthetic accounts/data only. Do not use production, staging or a live provider.

## Memory controls at 390 px

1. Open Profile & Help → Memory & context at 390 px.
2. Verify every row, provenance label, scope, reason and action is visible without horizontal clipping.
3. Exercise global use off/on, exclude current chat, exclude current goal, correction, export, delete one and delete all against a mock adapter.
4. Confirm exclusion after extraction removes the item from reply context and that off blocks capture, retrieval and injection.

## Adult self-declaration

1. With no confirmation, try normal chat and Ask MARG. Confirm the model request is not sent.
2. Read the copy: it must say this is an 18+ self-declaration, not age or identity verification.
3. Confirm, retry and verify the client first receives a short-lived proof from `POST /adult-confirmation`, then carries that signed value in `X-Marg-Adult-Confirmed`. A literal `1`, forged value, expired value or proof from another user/session must return 403 without a provider call.
4. Withdraw and verify subsequent model requests are blocked. Acknowledge that a client can lie; this is not legal age verification.

## CAT lazy loading from General, Home and Profile

1. Reload into General chat. Confirm Network shows no request for `chat-topics.js`, `study-context.js`, `question-library.js`, `marg-training.js`, `slash-tools.js`, `time-mock-blueprints.js` or `cat-bank-verification.js`.
2. Visit Home and Profile & Help. Confirm the same and confirm zero uncaught Console errors.
3. Open an ordinary non-CAT goal. Confirm the same.
4. Open an explicitly CAT-scoped goal, then Practice. Confirm the loader fetches each CAT asset once and the requested surface opens only after loading.
5. Force one CAT asset to fail. Confirm General chat remains usable and the CAT surface shows a bounded failure.

### CAT-global call-site inventory and guard

- `switchTab` is the only CAT-surface navigation seam. For Practice, Mock and Sectionals it calls `MargCatLoader.shouldLoad` and then `MargCatLoader.ensure` before retrying navigation.
- `MargTimeMockBlueprints` is referenced only by `getTimeMockPracticeBlueprintPrompt`; the call is inside an explicit existence and method check.
- `MargStudy` runtime groups are `mentorTextIsCatExercise`/structured rendering, the saved-material study functions, in-chat practice generation, RC generation and practice novelty/recording. Each group either checks `typeof MargStudy`, calls `ensureStudyConfigured` first, or is reachable only after the CAT loader seam.
- `MargCATBank` runtime groups are checked-bank validation and unseen-bank selection. Public runtime entries test existence before use; remaining direct references are in local test functions that do not run during startup.
- `round2-cat-global-guard.test.mjs` scans every occurrence of these three globals. A new occurrence outside an inline existence check, `ensureStudyConfigured`, an explicitly loader-guarded function or a local test function fails the static gate.

## Stalled action

1. Open an active follow-through action and choose “I didn’t get to it.”
2. Confirm fixed choices: too big, busy/timing, not sure.
3. Confirm too big proposes a smaller action; busy offers rescheduling; unknown asks once, then pauses without blame or another reminder.

## CSP and artifact boundary

1. Load every approved production host with Console open and confirm no CSP violation blocks required Supabase or Worker calls.
2. Confirm no unapproved origin succeeds.
3. Request `/cloudflare-worker.js`, tests, SQL and `.agentic` paths from the packaged site; each must be absent.
4. Confirm required allowlisted browser assets load with correct MIME types and no inline/eval exception was added.

## Decision shortcuts, Profile understanding and continuity (v1.2 Slice 1)

Manual and unexecuted. Use synthetic accounts and a mock or staging-free local build only.

1. Ask "I have ₹25,000. What can I do with it?" At 390 px confirm the four shortcut buttons ("Proceed with this recommendation", "Explore another direction", "Compare the options again", "I have a different idea") stack in one column, each at least 44 px tall, with no horizontal scroll and no text clipping.
2. Confirm the coverage line and the "Illustrative comparison only" label are visible in the reply and the structured block is not shown raw.
3. Press "Explore another direction": an ordinary user message is sent and nothing is saved. Open Profile → Memory & context and confirm no decision item appeared.
4. Press "Proceed with this recommendation" signed in: exactly one decision item appears with provenance; press it again and confirm no second item. Open the same chat in a second tab, change the direction there, then press Proceed in the first tab and confirm the stale-tab message appears and nothing is saved.
5. Type "yes, go with it" instead of pressing a button and confirm nothing is saved (documented limitation).
6. Profile "what Marg understands": confirm statements are labelled confirmed by you / inferred / assumption, a correction replaces the inferred text, an excluded item is absent, and memory-off shows "Memory use is turned off, so nothing is shown here."
7. Start a new chat, reload, and open a goal after deleting it elsewhere: confirm "where this stands" appears only from stored decision or plan state and never for a deleted goal or another account.
8. Confirm General, Home and Profile still make no request for any CAT script.

## Follow-up checks (6 December): typed agreement and decision summary
- [ ] At 390 px the "What Proceed will save" card sits above the four buttons, wraps long text and shows no horizontal scroll.
- [ ] The card lists only what the reply said: goal, direction, your constraints, open risks. Nothing invented.
- [ ] Type "yes, go ahead" straight after a recommendation: the choice is saved once (check Profile) and the reply continues.
- [ ] Type "yes but what if it costs more?": nothing is saved.
- [ ] Wait one more message, then type "yes": nothing is saved.
- [ ] With memory off, Proceed and a typed "yes" still continue and say the choice will not be remembered.

## Follow-up checks (8 December): new features
- [ ] Decision comparison: ask "I have 25000 rupees and two free evenings. What can I do?" Confirm a table at desktop width and stacked cards at 390 px, the "Illustrative comparison only" label, the coverage line, and that Marg's recommendation is marked.
- [ ] No percentages, market sizes or salary figures appear inside the comparison.
- [ ] Upload a small DOCX and a text-based PDF from the attachment button: both index; a scanned or password-protected PDF shows a plain message and nothing is indexed.
- [ ] Ask a question that matches an uploaded file only by word form (for example "investing" vs "invest"): the answer cites the file name.
- [ ] Stalled step: report "time nahi tha" and "no it was too big"; after several earlier steps, a personal hint with counts appears and says it is a hint, not proof.
