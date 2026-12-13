# Length-cutoff audit

Audit date: 2026-12-13  
Branch audited: `codex/length-cutoffs` from `421ebf7bb7ed1ac9d9deba1a960565c6af71ac9e`

`MAX_TOKENS` and `margRequest.truncated` are both recognised by `isGeminiStructuredResponseTruncated`. The streamed final event and the ordinary JSON response therefore enter the same application resolver.

| Path | Location at audit | Format | Behaviour before remediation | Status |
|---|---|---|---|---|
| Main chat | `marg-app.js:33208-33220` | Text | Uses `resolveStudyReply`, but the resolver may make four continuation calls and ultimately displays a legacy unfinished notice. | VERIFIED |
| Conversational/onboarding chat | `marg-app.js:29432-29445` | Text | Same shared resolver and legacy unfinished presentation. | VERIFIED |
| Ask MARG deep link | `marg-app.js:23159-23180` | Text | Uses the resolver, but does not retain its unfinished state or render a continuation action. | VERIFIED |
| Regenerate answer | `marg-app.js:22452-22464` | Text | Uses the resolver and rejects an unfinished rewrite rather than replacing the saved answer with a fragment. | VERIFIED |
| Pattern guess | `marg-app.js:29533-29548` | Text | `selectMentorModelText` returns `null` on truncation; a bounded local fallback is used. No partial model reply is shown. | VERIFIED |
| Pattern fallback question | `marg-app.js:29590-29603` | Text | Uses the shared resolver. | VERIFIED |
| Book-image extraction | `marg-app.js:31765-31775` | Text | Uses the shared resolver; output is intermediate extraction context, not directly presented as a completed answer. | VERIFIED |
| Practice-arrival analysis | `marg-app.js:23226-23240` | Text | Uses the shared resolver; an incomplete result can be displayed with the legacy notice. | VERIFIED |
| Greeting, score diagnosis, mock analysis and opening chat | `marg-app.js:35895`, `36034`, `36115`, `41930` | Text | Each uses the shared resolver; incomplete output can be displayed with the legacy notice. | VERIFIED |
| Daily-article source brief | `marg-app.js:34114-34126` | Intermediate text | Reads model text directly. A truncated brief may pass the length check and become generation input. It is not displayed as a completed assistant reply. | READ-ONLY: fail-closed guard required |
| Generated questions, articles, practice, audits and repairs | `marg-app.js:12406`, `32153`, `32882`, `34287`, `34338`, `38762`, `38854`, `39418`, `39687`, `40425` | JSON | All pass `{json:true}` to `resolveStudyReply`; unresolved or invalid JSON throws and is not rendered. | VERIFIED |
| Daily-article catalogue | `marg-app.js:33595` | Service JSON | Not a model completion. It validates HTTP status and article shape. | VERIFIED / not applicable |

## Shared defects found before the fix

- `resolveStudyReply` permits as many as four continuation requests for normal text, rather than one.
- `unfinishedMentorReply` can quote the dangling fragment and does not provide an executable UI action.
- `preservedMentorPieces` is sentence-oriented and does not explicitly remove open code fences, incomplete list items, incomplete tables, or partial citation/source control markers.
- the two primary chat paths skip their usual response preparation when a reply remains unfinished; only a deliberately safe preserved prefix should bypass those normal completion guards.
- Ask MARG does not call `rememberResolvedReply`, so its UI cannot distinguish the final cutoff state.
- the intermediate grounded article brief reads `getGeminiText` directly and needs an explicit truncation rejection.

## Budget decision

No output-token budget or Worker clamp change is justified. Existing request caps remain unchanged. The remediation changes control flow only: ordinary visible text may make at most one continuation call, while structured JSON retains its existing fail-closed recovery policy. Therefore the maximum configured tokens per individual request do not increase; a truncated visible reply can incur one additional request at the existing continuation cap.

## Post-remediation verification

- Main chat, conversational chat, Ask MARG, regeneration, book extraction, practice-arrival analysis, greeting, score diagnosis, mock analysis and opening chat now opt into exactly one text continuation.
- The shared resolver removes partial citation/source markers before stitching, preserves only complete prose/table/code structures, and stores an internal cutoff point that the renderer removes from the visible reply.
- If the single continuation still stops, the saved reply contains an honest cutoff notice plus `[OPTIONS: Continue][CONTEXT: cut_short_reply]`. The ordinary option dispatcher sends that selection as a real next turn, and restored chats reconstruct this one-option control.
- Grounding metadata is appended only after resolution, so the normal source/citation encoder remains the single source of saved citation markers.
- Streamed final JSON is not a separate answer path: its `margRequest.truncated` flag is covered by the shared resolver regression.
- Generated JSON still uses the existing structured recovery loop and throws when it remains invalid or truncated. No fragment reaches a JSON consumer.
- The grounded article brief and book-list refill now reject truncated intermediate text instead of treating it as complete input.
- `scripts/run-marg-tests.cjs`: 75 suites, 1,665 assertions passed.
- `scripts/run-all-local-tests.cjs`: 141 suites, 3,787 assertions passed; all 66 discovered standalone test files executed.
- `scripts/run-mutation-checks.cjs`: 136 mutations, 0 survivors, 0 errored.

All model and browser behavior in this audit was verified locally with deterministic fakes/VM execution. No provider, browser, Worker deployment or production call was made.
