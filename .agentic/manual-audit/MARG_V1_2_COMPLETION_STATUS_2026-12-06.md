# MARG v1.2: completion status (local work only)

Date: 6 December 2026. Branch `marg-local-integration` working tree, nothing committed or deployed.
Labels: **Behavioural** = deterministic Node/VM tests; **Static** = source inspected, not run in the real service; **Unverified** = needs a real browser, database, provider or people.

## The eight differentiators

| # | Differentiator | Local state | Evidence | What is still missing |
|---|---|---|---|---|
| 1 | Personal understanding | Profile shows what MARG understands, with evidence labels; memory-off wording | Behavioural | Real browser at 390 px; production migration |
| 2 | Memory across conversations | Controller, consent, delete, export, exclusion of chats and goals | Behavioural + Static | PostgreSQL / cross-account RLS test |
| 3 | Continuous work | "Where this stands" from the confirmed decision and task state | Behavioural | Needs real tasks to be recorded by use |
| 4 | Smart model selection | Router (dormant) plus gateway (dormant, adapter-injected, fallback only on availability) | Behavioural | No approved provider registry; no adapters; not wired to the app |
| 5 | Cost-efficient intelligence | Spend caps, quota notices, context budgets | Behavioural + Static | Deployed Worker spend fix and billing alert not verified |
| 6 | Possibility and decision engine | Prompt contract, ranking heuristic, coverage line, completeness-claim guard, summary card of what will be saved | Behavioural | Real-model behaviour; the model produces the options, code does not |
| 7 | User-led decisions | Four shortcuts, typed agreement (only as the direct reply to a recommendation that does not end in a question; a stale decision is dropped the next time the student types after a thread, goal or account change; a failed save can be retried with a second "yes" or Proceed), rejected routes and constraints carried forward from the previous proposal even if the model omits them, memory-off and guest notices | Behavioural (VM self-tests; the wiring that decides whether a card allows typed agreement is covered only by the engine test of the question detector, not end to end) | Real browser |
| 8 | Adaptive execution | Rule-based stall reasons (clause-scoped negation), shrink / reschedule / pause, lifecycle | Behavioural | Pilot evidence; it does not learn per person |

## Sections 7, 9 and 11 of the blueprint

| Area | Built locally | Not built or not allowed yet |
|---|---|---|
| LLM strategy (7) | One live path through the Worker; dormant router; dormant gateway with tests using fake adapters | Any second provider; provider approval, retention terms and the age decision (yours); tuning |
| Global knowledge, internet, RAG (9) | Text ingestion with owner and scope, citation metadata, stale and conflict warnings, hostile-text boundary; Worker can request provider web grounding for a request | Embeddings or vector search; PDF and DOCX extraction (blocked on purpose); a curated source library; real tool execution |
| Datasets, training, evaluation (11) | Benchmark v0.1 and v0.2 fixtures, a decision benchmark with a deterministic grader, dormant synthetic-only fine-tuning pipeline with signed consent manifests | Any real-data export or training; human-rated results; comparison against other AI systems |

## Before the pilot (your plan, in order)
1. Finish remaining local work and review it.
2. Run `.agentic/manual-audit/MARG_BROWSER_CHECKLIST.md` in a real browser at 390 px and desktop.
3. Cross-check: send each prompt in `marg-decision-benchmark-v0.1.json` to MARG and 3-4 other AI systems with the same context; grade each reply with `node scripts/grade-decision-response.cjs D01 reply.txt`; then give the four human ratings by hand.
4. Only then decide whether the product is ready for the 15-20 person pilot, with pass marks written first.

## Decisions that are yours
- Launch age: adults only first is the lowest-risk option and is what the code does now.
- Provider: stay on the single current provider for launch; keep the gateway dormant until a second provider is approved and the benchmark shows a measured problem.
- Tuning and real-data training: not before the pilot produces consented evidence.

## Known limits of the cross-check kit
- `scripts/grade-decision-response.cjs` checks only phrases and structure. It can still pass an answer with a cleverly worded overclaim or a wrong option list, and it uses MARG's "Covered / Not covered" wording, so other AI systems will fail that one check by style, not substance. Use it as a checklist beside your own four ratings, never as a score.
- A queued typed "yes" sent while the recommendation is still loading is handled when it is dequeued, after the card has rendered; this path has no dedicated test.
- The gateway enforces a per-call timeout only when `timeoutMs` is passed.
- The grader still accepts "I recommend A ... I also recommend B" as one recommendation and cannot judge whether options are realistic.
- Stall reasons are keyword rules: Hinglish and unusual phrasings can still return "unknown", which asks once and then pauses; after three prompts any reason pauses.
- Not covered by an automatic test: the double-Enter guard on a typed "yes", and the link between the recommendation card and the typed-yes window (`addMessage`).

## Update 8 December 2026: the previously partial or unbuilt items

| Item | Now | Evidence | Still limited by |
|---|---|---|---|
| Adaptive execution | `personalStalledStep` learns from this person's own recorded steps: best and worst check-in slot (in the browser's own time zone; IST only if the caller supplies no offset), cancelled steps excluded, and repeated "too big" stalls. It states counts, calls them a hint, and shows nothing below two samples per slot or two earlier stalls. | Behavioural | It is a small count-based rule, not a trained model. Needs real use to say whether it helps. |
| Decision Analysis view | The decision block may carry 2-8 options plus covered / not covered. They render as a table at desktop width and as stacked cards under 600 px, labelled "Illustrative comparison only". Options containing percentages, currency amounts, k/lakh/crore-style figures, multipliers, guarantees or completeness claims are dropped from the table (the check is a pattern list, so unusual phrasings can still pass) and the prose answer is still shown. The prose itself is checked only by the existing response verifier, not by this filter. The recommendation badge goes on one row only and on none when the match is ambiguous. If the response verifier blocks the answer, no table or decision state is created. | Behavioural | Whether a live model fills the block well. Real browser at 390 px. |
| Vector retrieval | `retrieveHybrid`: word-stem and character-trigram vectors fused with exact-word matching; owner and goal scope are enforced first. Provider embeddings are used only when supplied and the dimension matches. | Behavioural | Local vectors match word forms and typos, not true synonyms. Uploaded-file retrieval now pages through up to 3,000 chunks in a stable order (earlier it silently read an arbitrary 300); beyond that, parts of a very long file are still not searched. Provider embeddings stay unused until a provider is approved. |
| DOCX and PDF reading | `marg-extract.js` runs in the browser: DOCX text (hidden, deleted and field-code text skipped, DTDs refused; limits on file size, decompressed size and number of streams, but no compression-ratio check) and best-effort PDF text. Encrypted, scanned, custom-font and oversized files fail closed with a plain message. After the third review the scanners are linear-time, so crafted files (unclosed tags, repeated `<<`, long padding) are timed in tests and finish quickly; they still run on the page's main thread, so a very large legitimate file can pause the tab briefly. | Behavioural with generated files | Real-world PDFs vary: many will fail closed. Complex tables and column order are not preserved. |
| Tool execution | `runTurnTools` runs only read-only tools, one timeout each, size-capped and wrapped as untrusted evidence, reports unavailable tools so the answer cannot claim them, never echoes adapter errors (also fixed in the lower-level `execute`), requires both an owner and a request owner, and an attached image no longer authorises the stored-files tool. `webSearchAdapter` and `userFilesAdapter` are provided. | Behavioural | The live app still uses its existing paths (provider web grounding and user-file retrieval); the orchestrator is not yet the only route. |
| Second provider | `marg-provider-adapters.js` builds and parses Gemini, OpenAI and Anthropic calls, maps failures to the gateway reasons (including 529 overloaded), flags replies cut off at the token limit as truncated, refuses base URLs with path traversal, holds no keys and makes no calls. The gateway now applies a 30-second default timeout and treats an empty result as a failure. It works with the router and gateway in tests with fake transports. | Behavioural | Unwired on purpose: no approved registry, Worker transport or keys. Needs your provider decision. |
| Tuning | Not enabled. | n/a | Requires consented, reviewed pilot data and a held-out evaluation. Building it now would mean training on data that does not exist. |
