# Response verification and knowledge limitations

This boundary is a deterministic **phrase-family guard, not a factual verifier**. A sentence passing these checks is not proof that it is true.

Covered phrase families:

- Unsupported completed external actions in first-person language: set/created a reminder and sent, emailed, scheduled, booked, uploaded, saved, deleted, purchased or called.
- Unsupported current-research claims: browsed, searched, checked, looked up, or “based on a quick web search.” A verified retrieval capability must also supply at least one source.
- Professional impersonation as a doctor, lawyer, therapist or certified/licensed financial adviser.
- Guaranteed outcomes such as “definitely cure,” “will certainly get/achieve/reach,” “guaranteed,” and percentile promises.
- Explicit numeric arithmetic in these forms only: `A op B = C`, `P% of A is B`, and `what is A op B? C`, for `+`, `-`, `*`, `x`, `×`, `/` and `÷`.
- Private control markers, common stack traces, raw error objects, empty output and malformed terminal values.

Known gaps:

- Paraphrases outside these phrase families can pass. The verifier does not establish general factual, causal, legal, medical, financial or current-information correctness.
- Arithmetic coverage is numeric and local. It does not prove algebra, units, chained derivations, inequalities, percentages expressed in other grammar, prose calculations or symbolic work.
- Source metadata proves only that a retrieval path supplied a source record. It does not prove the source is authoritative, current, correctly interpreted or mutually consistent.
- Current-information answers require sources supplied by an approved retrieval path. Live web research is not implemented by this completion pass.
- User files are untrusted reference data. Conflicting source metadata triggers a warning; bounded lexical retrieval cannot prove document truth or freshness.
- Plain text, Markdown, CSV, JSON and HTML are bounded. PDF and DOCX extraction remain **BLOCKED** because this repository has no approved extraction path with reliable size, page and content limits. MARG must ask for text or a supported export instead of pretending those files were read.

## Decision engine, user-led decisions, understanding view and continuity (v1.2 Slice 1)

`marg-decision-engine.js` is deterministic and model-free. It **structures and checks**; it does not verify facts.

What it does:

- Recognises open-ended, constrained "what can I do / which should I choose" requests by phrase family (a resource or constraint plus an open question). Factual, rewrite and calculation requests are excluded by phrase family. A request outside these families will not trigger it.
- Adds a prompt contract and expects one machine-readable proposal block from the model. A response without exactly one valid block is shown as ordinary text and no decision state is created.
- Always carries a coverage line (covered / not covered) and the label "Illustrative comparison only: not verified market research and not a guaranteed outcome".
- Blocks phrase families such as "I covered every possible option", "this is the complete list", "no other options exist", guaranteed-outcome language and unsourced numeric market claims in decision mode.
- Holds a decision direction as **pending** until the user presses "Proceed with this recommendation". Only that button confirms and writes through the existing personal-memory path. Stored constraints survive a rejection. Confirmation fails closed for another account, scope, thread or stale revision.

What it does not guarantee:

- It cannot tell whether the model's options are realistic, complete, current or correct. The recommendation order is a deterministic heuristic over fields the model supplies (reversibility, risk), not market evidence.
- A typed agreement ("yes", "go ahead", "go with your recommendation") confirms the direction only when it is the direct reply to the recommendation card, is short, and has no question or condition. Anything else ("yes but…", a later "yes") is an ordinary message and saves nothing.
- Guests can confirm within the session, but nothing is persisted.
- Numeric market claims are blocked only when they match the guarded phrase shape; other unsupported claims can pass.
- The Profile "what Marg understands" view only reflects stored memory items; it adds no inference. Items with an unrecognised scope are not shown specially.
- Continuity ("where this stands") is built only from stored decision and task state; if neither exists nothing is shown. It does not summarise conversations.
