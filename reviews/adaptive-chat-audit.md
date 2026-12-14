# MARG adaptive chat audit

Date: 2026-12-10
Branch: `codex/adaptive-chat`
Scope: local chat routing, response endings, short inputs and prompt-length contracts. No provider or production execution was used.

## Outcome

MARG's ordinary reply is now model-written. Application code still enforces evidence, privacy, safety, arithmetic, scope and explicit product-state boundaries, but it no longer replaces a valid model-written ending with a canned menu. A fixed ending remains only as a last-resort fallback when the model omits one on a turn whose existing state requires it.

Unknown one-word messages are no longer all treated as mistakes. A plausible word, name, place, acronym or topic is sent to the model with a narrow interpretation instruction. Only strong typo/gibberish signals are intercepted locally.

## Pre-model handler audit

| Runtime boundary, in order | Decision | Reason |
|---|---|---|
| Image preparation and question-source validation | Keep local | Prevents the model from pretending an unavailable or unreadable image was received. |
| Active-exercise cancellation/replay | Keep local | Explicit state transition requested by the user; avoids grading the wrong exercise. |
| Privacy and deletion requests | Keep local | The response describes the product's actual retention/deletion path and must not be improvised. |
| Current-chat score recall | Keep local | Reads scoped recorded values; a model must not reconstruct or invent them. |
| Explicit `stop + one-point summary` | Keep local | This is an explicit control command. The handler uses the immediately preceding scoped answer and does not start a new workflow. |
| Exact score, percentage and train-speed arithmetic | Keep local | Deterministic calculation is safer and cheaper than model arithmetic. The arithmetic guards still recheck model output elsewhere. |
| Unverified exact cutoff request | Keep local | The handler refuses to invent a number and points to the official source. It does not diagnose or personalise. |
| CAT duration/date-format question | Route to model with grounding | The former local response contained year-specific text. The send path now reaches the model and sets the existing web-grounding flag for current duration/pattern questions. |
| Ambiguous short input | Narrow local guard | Only known typo forms, consonant-only gibberish and repeated-key runs are clarified locally. Plausible topics go to the model. |
| Pending external-question reply and fresh-source gate | Keep local | Explicit question-source state prevents an answer from being attached to the wrong source. |
| Section-choice controls | Keep local | A direct request to choose between named sections maps to visible UI controls; it is not a general conversational answer. |
| Hypothesis check, verified answer review and saved diagnostic review | Keep local | These paths operate on recorded exercise/evidence state and must not fabricate a result. |
| Book-page selection | Keep structured path | It uses supplied images and checked question numbers. General model chat must not invent unseen book content. |
| Explicit practice launch and product availability | Keep structured path | These are explicit UI/product commands and checked-content boundaries, not normal conversation. |
| CAT timetable intake | Keep narrowly scoped | It runs only for an explicit CAT timetable request with no saved routine and asks once for the minimum fields needed. Universal planning remains normal chat. |
| Guided experience entry | Keep scoped product state | It starts only from explicit, supported product intent and preserves existing consent/evidence gates. |
| Local agency replies after analysis | Keep for acknowledgements, stop and explicit controls | `ok`, `thanks`, `stop`, answer-only and similar control turns should not incur a model-generated lesson or engagement hook. |

## Ending contract

- The model may finish with a specific next step, one focused question, or no follow-up.
- A valid model `[[MARG_NEXT]]` block is retained and rendered.
- The model receives a schema and hard constraints, never the fallback's exact wording.
- The application rejects malformed, generic, multi-question or nested-control payloads.
- A stop, acknowledgement or explicit response-format limit removes next-step controls.
- The application fallback is used only if the model emitted no valid ending and the existing turn decision calls for one.
- Existing evidence and question-budget guards still run.

## One-word classification and trade-off

MARG does not ship a large English dictionary. The local guard therefore uses only high-confidence surface signals:

- known, bounded typo variants such as `bosy` get a focused correction;
- a non-acronym with no vowel (for example `Zqxvpl`) or a repeated-key run is treated as likely gibberish;
- a normal alphabetic word or uppercase acronym is sent to the model.

This intentionally prefers a possibly unnecessary model clarification over falsely rejecting a real name, place, technology or concept. Some pronounceable invented words can reach the model; the model is told to state its likely interpretation and ask at most one focused question, not invent a diagnosis.

## Length contract

The legacy one-to-three-sentence and normal 40–90-word defaults were removed from the active turn contract. `MargIntelligence.buildTurnDirective` remains authoritative:

- Quick: answer directly and proportionately.
- Helpful: complete the requested work.
- Mentor: provide the evidence-bounded reasoning and next action that the task requires.
- Explicit user depth/format instructions take precedence unless safety requires otherwise.

A short acknowledgement can be one line; a 400-word mock story, roadmap or worked explanation may receive the complete structured response it needs.

## Verification boundary

The application harness verifies request construction, local interception, scope filtering, ending parsing/fallback and control behavior with a stubbed model response. It does not prove that a live model will always choose an ideal ending or interpret every rare word correctly. No live provider call was made.
