# Marg yes/no button audit

Date: 14 December 2026  
Branch inspected: `codex/yes-no-buttons` from `de425047266efb7d97a745f39573e6832e8f4c80`

This audit records the reply paths before the fallback was added. `VERIFIED` means an offline VM/stub exercise reached the named application path. `READ-ONLY` means the conclusion comes from source tracing only; it is not a claim about a rendered browser.

## Existing option contract

- `prepareConversationOptionDisplay` and `checkAndRenderMargOptions` in `marg-app.js` parse explicit `[OPTIONS: ...][CONTEXT: ...]` controls and pass accepted labels to `showConversationalOptions`.
- `showConversationalOptions` renders the existing `.conv-option` controls. A tap disables the group, removes it, and passes the exact label through `dispatchConversationalQuickReply` and `handleConversationalResponse`.
- `isGenericConversationalOptionSet` and `stripGenericConversationalOptionTags` continue to remove the old generic menus. The renderer also rejects generic or non-executable choices.
- Before this change, an untagged final question such as “Want me to build the plan?” produced text only. No code derived controls from visible prose.

## Reply-path inventory

| Reply path | Source | Calls `checkAndRenderMargOptions`? | Existing unfinished/study guard | Untagged “…want me to…?” before this change | Evidence |
|---|---|---:|---|---|---|
| Established chat, `sendMessage` | `marg-app.js` around 32985–33317 | Yes, after the assistant turn is displayed and saved | Study replies skip the call; cut-short replies allow only their explicit Continue control | Text question only | READ-ONLY: source trace |
| First-use/conversational chat, `sendConversationalMessage` | `marg-app.js` around 29393–29536 | Yes, after display and persistence | Unfinished replies are skipped except an explicit cut-short context; study/practice is routed before this path | Text question only | VERIFIED: VM exercised the actual quick-reply dispatcher and conversational response handler with a fake model sender; the exact label followed the preceding question into request history |
| Ask Marg deep-link, `deliverAskMargQuestion` | `marg-app.js` around 23146–23188 | Only when `replyUnfinished` was true | The condition is inverted for ordinary completed replies; no study-specific branch here | Completed reply showed text only | READ-ONLY: source trace |
| Regenerate latest assistant reply | `marg-app.js` around 22411–22485 | No | Regeneration rejects a token-ceiling result instead of presenting it | Existing options could remain stale; an untagged regenerated question had no buttons | READ-ONLY: source trace |
| Model-grounded live stream final event | `marg-live-feed.js` `request`; `marg-app.js` `fetchMargModelJson` and `sendMessage` | No independent renderer; final JSON rejoins `sendMessage` | Same `sendMessage` study/unfinished gates | Same text-only outcome as non-streaming | READ-ONLY: source trace |
| Goal-associated chat | `chat-topics.js` thread state plus `marg-app.js` `sendMessage` | Uses the same `sendMessage` renderer | Same guards as established chat; thread state scopes pending options | Text question only | READ-ONLY: source trace |
| Greeting branch inside conversational chat | `marg-app.js` around 29433 | No | Deterministic greeting bypasses model work | “What would you like help with?” is an open question and should remain text-only | READ-ONLY: source trace |
| Legacy onboarding cards | `marg-app.js` around 23060–23121 and 36590–36625 | No | Cards provide their own controlled inputs/buttons | Card controls remain authoritative; prose does not get fallback buttons | READ-ONLY: source trace |
| Chat-first/prediction onboarding | `marg-app.js` around 23750–24115 | Uses explicit `showConversationalOptions` calls | Each prompt owns a named state transition | Existing explicit buttons appear; no fallback is needed | READ-ONLY: source trace |
| Student-agency local reply | `sendConversationalMessage` around 29423 | Yes | Acknowledgement/stop/finished agency is rejected by option preparation | Terminal replies remain button-free | READ-ONLY: source trace |
| Local fallback after model failure | `sendConversationalMessage` around 29529; `sendMessage` around 33310 | No | Not a study-card renderer; service failures have their own Retry action | Any question in fallback prose had no derived buttons | READ-ONLY: source trace |
| Pattern/failure follow-up generators | `marg-app.js` around 29550–29635 | No | These are focused open diagnostic questions | Text-only, correctly: open questions must not become yes/no buttons | READ-ONLY: source trace |
| Book question list/refill | `marg-app.js` around 30937–31900 and `sendMessage` | `checkAndRenderMargOptions` explicitly returns before rendering | `bookQuestionList` and list-shape checks own the surface | No conversation fallback | READ-ONLY: source trace |
| Study cards, generated practice and quiz/question cards | `study-context.js`; `marg-app.js` card paths around 31700–32570 and 34100–35120 | Their own inline choice/test renderers; normal option call is skipped for `studyReply` | Inline choices, study ownership and response shape prevent conversation controls | The question remains part of the exercise, never a conversational fallback | READ-ONLY: source trace |
| Restored conversation | `restoreConversation` around 30390–30510 | Restores only recorded pending/tagged options | A trailing user message clears stale options; inline choices win | An old untagged yes/no question has no reconstructed buttons | READ-ONLY: source trace |

## Root cause and bounded change point

The gap is inside `checkAndRenderMargOptions`: it returns when no explicit `[OPTIONS]` block can be prepared. The safe change point is therefore a single deterministic fallback immediately after the existing parser rejects/does not find a model control. This preserves all existing filters and one-tap behavior, avoids a new UI component, and lets streaming and non-streaming share the same final-response path.

The fallback must receive the turn diagnosis from callers. Without it, the renderer cannot reliably distinguish an ordinary mentor question from a stop turn, unfinished output, book list, study card or practice question.

## Browser status

No real browser or 390px rendering was performed during the audit. Layout observations are READ-ONLY until the existing `.conv-option` group is opened on a physical or browser-emulated 390px viewport.
